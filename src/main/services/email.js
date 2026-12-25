// Reads recent unread mail over IMAP (Gmail + a second mailbox), sorts it into
// "important" vs "junk", and can move the junk to Trash (recoverable - never hard-deletes).
const { ImapFlow } = require('imapflow');
const { config, store } = require('../config');

const accounts = () => (config.email.accounts || []).filter((a) => a.host && a.user && a.pass);

async function withClient(acc, fn) {
  const client = new ImapFlow({ host: acc.host, port: acc.port || 993, secure: true, auth: { user: acc.user, pass: acc.pass }, logger: false });
  // the mail server sometimes drops the connection (ECONNRESET): without a listener that crashes the app
  client.on('error', (e) => console.warn(`[email] ${acc.label || acc.host}:`, e.code || e.message));
  await client.connect();
  const lock = await client.getMailboxLock('INBOX');
  try { return await fn(client); } finally { lock.release(); await client.logout().catch(() => {}); }
}

const JUNK_HINTS = /no-?reply|newsletter|marketing|promo|offers|deals|notification|mailer|news@|digest|updates@/i;
function heuristic(m) {
  return m.unsubscribe || JUNK_HINTS.test(m.fromAddr) ? 'junk' : 'important';
}

// ---- message text (for the summaries) ----
function findPart(node, type) {
  if (!node) return null;
  if (node.type === type && node.disposition !== 'attachment') return node.part || '1';
  for (const c of node.childNodes || []) { const p = findPart(c, type); if (p) return p; }
  return null;
}
const htmlToText = (h) => h.replace(/<(style|script)[\s\S]*?<\/\1>/gi, ' ').replace(/<br\s*\/?>|<\/p>|<\/div>/gi, '\n')
  .replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#\d+;/g, ' ');
const clean = (t) => t.replace(/https?:\/\/\S+/g, '').replace(/[ \t‌‏]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
async function bodyText(client, msg) {
  const plain = findPart(msg.bodyStructure, 'text/plain');
  const part = plain || findPart(msg.bodyStructure, 'text/html');
  if (!part) return '';
  try {
    const { content } = await client.download(String(msg.uid), part, { uid: true, maxBytes: 30000 });
    let s = ''; for await (const chunk of content) s += chunk.toString('utf8');
    return clean(plain ? s : htmlToText(s)).slice(0, 2500);
  } catch { return ''; }
}

// Fetch unread messages from the last `hours` (with the start of their text for summaries).
// Mailboxes where the provider switched IMAP off but POP3 works ("protocol": "pop3" in config.json, or
// found automatically the first time IMAP answers "does not have access to this service").
const pop3 = require('./pop3');
const NO_IMAP = /does not have access to this service|IMAP (access|service) (is )?(disabled|not (allowed|enabled))/i;
const isPop = (acc) => acc.protocol === 'pop3' || (store.get('popAccounts') || []).includes(acc.label);
async function popUnread(acc, hours, withText) {
  // POP3 has no "unread" flag: everything in the time window counts, and fresh() remembers what was shown
  const list = await pop3.recent(acc, hours, { withText, toText: (h) => htmlToText(h) });
  return list.map((m) => ({ account: acc.label, ...m, text: withText ? clean(m.text).slice(0, 2500) : '' }));
}

const texts = new Map(); // mail -> its text, so a mail is downloaded once while Bob is running
const keyOf = (m) => `${m.account}:${m.uid}`;
const unread = async (hours = 24, opts = {}) => (await Promise.all(accounts().map((acc) => unreadIn(acc, hours, opts)))).flat(); // all mailboxes at once
async function unreadIn(acc, hours, { withText = true } = {}) {
  const out = [];
  {
    try {
      if (isPop(acc)) return await popUnread(acc, hours, withText);
      await withClient(acc, async (client) => {
        const since = new Date(Date.now() - hours * 3600e3);
        const uids = await client.search({ seen: false, since }, { uid: true });
        if (!uids?.length) return;
        const msgs = [];
        for await (const msg of client.fetch(uids.slice(-30), { envelope: true, bodyStructure: true, headers: ['list-unsubscribe'] }, { uid: true })) msgs.push(msg);
        for (const msg of msgs) { // download only after the fetch finished (IMAP can't do both at once)
          const from = msg.envelope.from?.[0] || {}, key = keyOf({ account: acc.label, uid: msg.uid });
          if (withText && !texts.get(key)) texts.set(key, await bodyText(client, msg));
          out.push({
            account: acc.label, uid: msg.uid, subject: msg.envelope.subject || '(بدون عنوان)',
            from: from.name || from.address, fromAddr: from.address || '', date: msg.envelope.date, messageId: msg.envelope.messageId || '',
            unsubscribe: /list-unsubscribe/i.test(msg.headers?.toString() || ''),
            text: withText ? texts.get(key) : '',
          });
        }
      });
    } catch (e) {
      const why = `${e.message} ${e.responseText || ''}`;
      if (!isPop(acc) && NO_IMAP.test(why)) { // IMAP is off for this mailbox -> use POP3 from now on
        try {
          const list = await popUnread(acc, hours, withText);
          store.set('popAccounts', [...new Set([...(store.get('popAccounts') || []), acc.label])]);
          console.warn('[email]', acc.label, 'IMAP is off on the server - using POP3');
          return list;
        } catch (e2) { e = e2; }
      }
      console.warn('[email]', acc.label, e.message);
      out.push({ account: acc.label, error: e.message });
    }
  }
  return out;
}

// Short summary when there's no Claude key: the first meaningful sentence of the mail.
function snippet(m) {
  const lines = (m.text || '').split('\n').map((l) => l.trim())
    .filter((l) => l.length > 25 && !/unsubscribe|view (this|in) (email|browser)|إلغاء الاشتراك|^(hi|hello|dear|مرحبا|أهلا)\b/i.test(l));
  const s = lines[0] || m.text || '';
  return s.length > 140 ? `${s.slice(0, 137)}...` : s;
}

// classify: optional async (list) => [{label, summary}] (Claude); falls back to heuristics + snippets.
async function triage(classify, msgs) {
  msgs = msgs || await unread();
  const ok = msgs.filter((m) => !m.error);
  let res = ok.map((m) => ({ label: heuristic(m), summary: snippet(m) }));
  if (classify && ok.length) { // the AI sees a mail once: what it said is kept, so only new mail is sent to it
    const known = store.get('mailSorted') || {}, id = (m) => `${keyOf(m)}:${m.messageId || m.subject}`;
    const neu = ok.filter((m) => !known[id(m)]);
    const ai = neu.length ? await classify(neu).catch(() => null) : null;
    if (ai) {
      neu.forEach((m, i) => { if (ai[i]?.label) known[id(m)] = { label: ai[i].label, summary: ai[i].summary || '' }; });
      store.set('mailSorted', Object.fromEntries(Object.entries(known).slice(-300)));
    }
    res = res.map((r, i) => { const k = known[id(ok[i])]; return { label: k?.label || r.label, summary: k?.summary || r.summary }; });
  }
  ok.forEach((m, i) => { m.label = res[i].label || 'important'; m.summary = res[i].summary; });
  store.set('lastJunk', ok.filter((m) => m.label === 'junk').map(({ account, uid }) => ({ account, uid })));
  rememberImportant(ok.filter((m) => m.label !== 'junk'));
  return { important: ok.filter((m) => m.label !== 'junk'), junk: ok.filter((m) => m.label === 'junk'), errors: msgs.filter((m) => m.error) };
}

// Moves the junk found by the last triage to each account's Trash folder.
async function cleanJunk(items) {
  const junk = items || store.get('lastJunk', []);
  let moved = 0;
  for (const acc of accounts()) {
    const uids = junk.filter((j) => j.account === acc.label).map((j) => j.uid);
    if (!uids.length || isPop(acc)) continue; // POP3 has no Trash: never delete for good
    try {
      await withClient(acc, async (client) => {
        // Find the server's real Trash folder ("[Gmail]/Trash", "INBOX.Trash", "Deleted Items"...)
        const boxes = await client.list();
        const trash = acc.trashFolder || boxes.find((b) => b.specialUse === '\\Trash')?.path
          || boxes.find((b) => /trash|deleted|المحذوف/i.test(b.path))?.path || 'Trash';
        await client.messageMove(uids, trash, { uid: true });
        moved += uids.length;
      });
    } catch (e) { console.warn('[email] clean', acc.label, e.message); }
  }
  if (!items) store.set('lastJunk', []);
  return moved;
}

// New-mail check for notifications: returns mails we haven't seen before (first run only remembers).
async function fresh() {
  const key = (m) => `${m.account}:${m.uid}`;
  const seen = new Set(store.get('seenMail') || []);
  const first = !store.get('seenMailInit');
  const light = (await unread(12, { withText: false })).filter((m) => !m.error);
  let neu = light.filter((m) => !seen.has(key(m)));
  if (neu.length && !first) { // only download the text when there's actually something new
    const ids = new Set(neu.map(key));
    neu = (await unread(12)).filter((m) => !m.error && ids.has(key(m)));
  }
  store.set('seenMail', [...seen, ...neu.map((m) => `${m.account}:${m.uid}`)].slice(-500));
  store.set('seenMailInit', true);
  return first ? [] : neu;
}

// ---- reply drafts: the important mails we showed you, so Bob can write a reply into Drafts ----
function rememberImportant(list) {
  const keep = (store.get('lastImportant') || []).filter((m) => Date.now() - m.seen < 3 * 864e5);
  for (const m of list) {
    const key = `${m.account}:${m.uid}`;
    if (keep.some((k) => k.key === key)) continue;
    keep.push({ key, account: m.account, from: m.from, fromAddr: m.fromAddr, subject: m.subject, summary: m.summary, messageId: m.messageId, text: (m.text || '').slice(0, 1500), seen: Date.now() });
  }
  store.set('lastImportant', keep.slice(-25));
}
const recentImportant = () => (store.get('lastImportant') || []).slice().reverse();
function findImportant(q) {
  const list = recentImportant();
  if (!q) return list[0] || null;
  const s = String(q).toLowerCase();
  return list.find((m) => m.key === q) || list.find((m) => [m.from, m.fromAddr, m.subject].some((x) => String(x || '').toLowerCase().includes(s)))
    || list.find((m) => s.split(/\s+/).filter((w) => w.length > 2).some((w) => `${m.from} ${m.subject}`.toLowerCase().includes(w))) || null;
}

const b64 = (t) => Buffer.from(t, 'utf8').toString('base64');
const hdr = (t) => (/^[\x20-\x7e]*$/.test(t) ? t : `=?UTF-8?B?${b64(t)}?=`);
// saves a reply as a draft in that account's Drafts folder (never sends anything)
async function saveDraft(mail, body) {
  const acc = accounts().find((a) => a.label === mail.account);
  if (!acc) throw new Error('الحساب مش موجود');
  // a mailbox without IMAP has no Drafts folder: the draft goes to Gmail's Drafts, still "From" that address
  // (Gmail -> Settings -> Accounts -> "Send mail as" sends it through that mailbox's own SMTP)
  const store_ = isPop(acc) ? accounts().find((a) => a !== acc && /gmail/i.test(a.host) && !isPop(a)) : acc;
  if (!store_) { const e = new Error('pop'); e.pop = true; e.webmail = acc.webmail || `https://${acc.host.toLowerCase()}/`; throw e; }
  const subject = /^re:/i.test(mail.subject) ? mail.subject : `Re: ${mail.subject}`;
  const raw = [
    `From: ${hdr(config.owner.name || '')} <${acc.user}>`, `To: ${hdr(mail.from || '')} <${mail.fromAddr}>`, `Subject: ${hdr(subject)}`,
    `Date: ${new Date().toUTCString()}`, 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64',
    ...(mail.messageId ? [`In-Reply-To: ${mail.messageId}`, `References: ${mail.messageId}`] : []),
    '', b64(body).match(/.{1,76}/g).join('\r\n'),
  ].join('\r\n');
  return withClient(store_, async (client) => {
    const boxes = await client.list();
    const drafts = store_.draftsFolder || boxes.find((b) => b.specialUse === '\\Drafts')?.path || boxes.find((b) => /draft|مسود/i.test(b.path))?.path || 'Drafts';
    await client.append(drafts, raw, ['\\Draft', '\\Seen']);
    return { folder: store_ === acc ? drafts : `${drafts} في ${store_.label} (هيتبعت من ${acc.user})`, gmail: /gmail/i.test(store_.host) };
  });
}

// can we get in with these? (before the settings save them) - a mailbox that only allows POP3 is fine too
async function test(acc) {
  let t;
  const late = new Promise((_r, no) => { t = setTimeout(() => no(new Error('timeout')), 25e3); });
  try { await Promise.race([withClient(acc, async () => true), late]); } catch (e) { if (!NO_IMAP.test(`${e.responseText || ''} ${e.message || ''}`)) throw e; } finally { clearTimeout(t); }
}

module.exports = { test, recentImportant, findImportant, saveDraft, configured: () => accounts().length > 0, unread, triage, cleanJunk, fresh };
