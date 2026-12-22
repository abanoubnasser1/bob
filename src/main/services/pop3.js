// POP3 reader for mailboxes where the provider turned IMAP off (e.g. MailEnable: "User Account does not
// have access to this service") but POP3 still works. Read-only: it never deletes anything (POP3 has no
// Trash - DELE would be permanent). It only fetches the headers + the first lines of each mail, so big
// attachments are never downloaded. POP3 has no "unread" flag: Bob keeps track of what he already showed.
const tls = require('tls');
const libmime = require('libmime');

class Pop {
  constructor(acc) { this.acc = acc; this.buf = ''; this.wait = null; }
  open() {
    return new Promise((res, rej) => {
      const host = this.acc.popHost || this.acc.host;
      this.s = tls.connect({ host, port: this.acc.popPort || 995, servername: host }, () => {});
      this.s.setTimeout(20000, () => this.s.destroy(new Error('POP3 timeout')));
      this.s.on('data', (d) => { this.buf += d.toString('latin1'); this.pump(); });
      this.s.on('error', (e) => { if (this.wait) { const w = this.wait; this.wait = null; w.rej(e); } else rej(e); });
      this.read(false).then(res, rej);
    });
  }
  pump() {
    if (!this.wait) return;
    const { multi } = this.wait;
    const end = this.buf.indexOf('\r\n');
    if (end < 0) return;
    const first = this.buf.slice(0, end);
    if (!first.startsWith('+OK')) { const w = this.wait; this.wait = null; this.buf = this.buf.slice(end + 2); w.rej(new Error(first.replace(/^-ERR\s*/, '') || 'POP3 error')); return; }
    if (!multi) { const w = this.wait; this.wait = null; this.buf = this.buf.slice(end + 2); w.res(first); return; }
    const stop = this.buf.indexOf('\r\n.\r\n', end);
    if (stop < 0) return;
    const body = this.buf.slice(end + 2, stop).split('\r\n').map((l) => (l.startsWith('..') ? l.slice(1) : l)).join('\r\n');
    this.buf = this.buf.slice(stop + 5);
    const w = this.wait; this.wait = null; w.res(body);
  }
  read(multi) { return new Promise((res, rej) => { this.wait = { res, rej, multi }; this.pump(); }); }
  cmd(line, multi = false) { const p = this.read(multi); this.s.write(`${line}\r\n`); return p; }
  async login() { await this.cmd(`USER ${this.acc.user}`); await this.cmd(`PASS ${this.acc.pass}`); }
  quit() { try { this.s.write('QUIT\r\n'); this.s.end(); } catch {} }
}

// ---- tiny MIME reader: headers + the readable text of a (partial) message ----
function splitHead(raw) {
  const i = raw.search(/\r?\n\r?\n/);
  const head = i < 0 ? raw : raw.slice(0, i);
  const body = i < 0 ? '' : raw.slice(i).replace(/^\r?\n\r?\n/, '');
  const h = {};
  for (const line of head.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
    const m = /^([\w-]+):\s*(.*)$/.exec(line);
    if (m) h[m[1].toLowerCase()] = h[m[1].toLowerCase()] ?? m[2];
  }
  return { h, body };
}
const word = (s) => { try { return libmime.decodeWords(s || ''); } catch { return s || ''; } };
function addr(s) {
  const v = word(s);
  const m = /^\s*"?([^"<]*?)"?\s*<([^>]+)>/.exec(v);
  return m ? { name: m[1].trim(), address: m[2].trim() } : { name: '', address: v.trim() };
}
function decodePart(h, body) {
  const ct = libmime.parseHeaderValue(h['content-type'] || 'text/plain');
  const enc = (h['content-transfer-encoding'] || '').toLowerCase().trim();
  let bytes;
  if (enc === 'base64') bytes = Buffer.from(body.replace(/[^A-Za-z0-9+/=]/g, ''), 'base64');
  else if (enc === 'quoted-printable') bytes = Buffer.from(body.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/gi, (_, x) => String.fromCharCode(parseInt(x, 16))), 'latin1');
  else bytes = Buffer.from(body, 'latin1');
  try { return libmime.decode(bytes, ct.params.charset || 'utf-8'); } catch { return bytes.toString('utf8'); }
}
// first text/plain (else text/html) part, walking multiparts
function textOf(h, body, depth = 0) {
  const ct = libmime.parseHeaderValue(h['content-type'] || 'text/plain');
  const type = ct.value.toLowerCase();
  if (type.startsWith('multipart/') && ct.params.boundary && depth < 4) {
    const parts = body.split(`--${ct.params.boundary}`).slice(1).filter((p) => !p.startsWith('--'));
    let html = null;
    for (const p of parts) {
      const sub = splitHead(p.replace(/^\r?\n/, ''));
      const t = (sub.h['content-type'] || 'text/plain').toLowerCase();
      if (/attachment/i.test(sub.h['content-disposition'] || '')) continue;
      if (t.startsWith('text/plain')) return { text: decodePart(sub.h, sub.body), html: false };
      if (t.startsWith('multipart/')) { const r = textOf(sub.h, sub.body, depth + 1); if (r && !r.html) return r; html = html || r; }
      if (t.startsWith('text/html') && !html) html = { text: decodePart(sub.h, sub.body), html: true };
    }
    return html;
  }
  if (type.startsWith('text/')) return { text: decodePart(h, body), html: type.includes('html') };
  return null;
}

// mails from the last `hours`, newest last: [{ uid, from, fromAddr, subject, date, messageId, unsubscribe, text }]
async function recent(acc, hours = 24, { withText = true, max = 30, toText } = {}) {
  const p = new Pop(acc);
  try {
    await p.open(); await p.login();
    const ids = (await p.cmd('UIDL', true)).split(/\r?\n/).map((l) => l.trim().split(/\s+/)).filter((x) => x.length === 2).map(([n, uid]) => ({ n: +n, uid }));
    const since = Date.now() - hours * 3600e3;
    const out = [];
    // newest are at the end; stop going back once mails are older than the window
    for (const { n, uid } of ids.slice(-max).reverse()) {
      const raw = await p.cmd(`TOP ${n} ${withText ? 400 : 0}`, true);
      const { h, body } = splitHead(raw);
      const date = h.date ? new Date(h.date) : null;
      if (date && date.getTime() < since) continue;
      const from = addr(h.from);
      let text = '';
      if (withText) { const t = textOf(h, body); text = t ? (t.html && toText ? toText(t.text) : t.text) : ''; }
      out.push({ uid, from: from.name || from.address, fromAddr: from.address, subject: word(h.subject) || '(بدون عنوان)', date, messageId: h['message-id'] || '', unsubscribe: Boolean(h['list-unsubscribe']), text });
    }
    return out.reverse();
  } finally { p.quit(); }
}

module.exports = { recent };
