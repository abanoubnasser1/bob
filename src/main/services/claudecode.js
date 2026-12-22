// Bob hands a task to Claude Code (the `claude` CLI, signed in with the owner's Claude account) and brings
// back the answer. READ ONLY: Claude only gets tools that read and search (files on this PC, the web) -
// nothing that edits files or runs commands, no MCP servers, and anything that would need approval is
// refused automatically. One task at a time; Bob always asks before starting one.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { config, ownerName, you } = require('../config');

const TOOLS = 'Read,Glob,Grep,WebSearch,WebFetch';
const LIMIT_MS = 6 * 60e3;

// the Claude app ships its own copy (Claude-Data\claude_*\claude-code\<version>\<id>\claude.exe); the npm one
// is used only if it's a real install (a broken install leaves a tiny placeholder file)
function exe() {
  const own = config.claudeCode?.path;
  if (own && fs.existsSync(own)) return own;
  const found = [];
  const base = path.join(process.env.LOCALAPPDATA || '', 'Claude-Data');
  try {
    for (const a of fs.readdirSync(base)) {
      const cc = path.join(base, a, 'claude-code');
      if (!a.startsWith('claude_') || !fs.existsSync(cc)) continue;
      for (const v of fs.readdirSync(cc)) for (const id of fs.readdirSync(path.join(cc, v))) {
        const f = path.join(cc, v, id, 'claude.exe');
        if (fs.existsSync(f)) found.push({ f, t: fs.statSync(f).mtimeMs });
      }
    }
  } catch {}
  if (found.length) return found.sort((x, y) => y.t - x.t)[0].f;
  const npm = path.join(process.env.APPDATA || '', 'npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe');
  try { if (fs.statSync(npm).size > 1e6) return npm; } catch {}
  return null;
}

// every fixed drive (C:, D:...) so "find X on my PC" can look everywhere - reading only
function drives() {
  const out = [];
  for (let c = 67; c <= 90; c++) { const d = `${String.fromCharCode(c)}:\\`; try { fs.accessSync(d); out.push(d); } catch {} }
  return out;
}

let busy = null; // { task, started, child }
const status = () => (busy ? { task: busy.task, secs: Math.round((Date.now() - busy.started) / 1000) } : null);

function run(task) {
  const bin = exe();
  if (!bin) return Promise.reject(new Error('مش لاقي Claude Code على الجهاز'));
  if (busy) return Promise.reject(new Error(`لسه شغال على: ${busy.task.slice(0, 60)}`));
  const name = ownerName();
  const sys = `You are helping ${name || 'the user'} through Bob, a small desktop assistant that will show your answer in a speech bubble and may read it aloud. You can only READ: files on this computer and the web. You cannot change anything; if the task needs changes, say what you found and what they would need to do. Answer in Egyptian Arabic (${you('talk to him as a man', 'talk to her as a woman')}), short and clear: at most about 120 words, no tables, no markdown headings. Give full file paths when you mention files.`;
  const args = ['-p', task, '--output-format', 'json', '--tools', TOOLS, '--strict-mcp-config', '--permission-mode', 'default',
    '--permission-prompts', 'none', '--no-session-persistence', '--append-system-prompt', sys, '--model', config.claudeCode?.model || 'sonnet',
    ...drives().flatMap((d) => ['--add-dir', d])];
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { cwd: os.homedir(), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    busy = { task, started: Date.now(), child };
    let out = '', err = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    const timer = setTimeout(() => child.kill(), LIMIT_MS);
    child.on('error', (e) => { clearTimeout(timer); busy = null; reject(e); });
    child.on('close', () => {
      clearTimeout(timer); busy = null;
      let j = null; try { j = JSON.parse(out.trim().split('\n').pop()); } catch {}
      if (!j) return reject(new Error(err.trim().slice(0, 200) || 'Claude مرجعش رد (يمكن خد وقت أطول من ٦ دقايق)'));
      if (j.api_error === 'no_credential') return reject(new Error('Claude Code مش متسجل دخول - سجّل مرة واحدة من الأمر اللي بعتهولك'));
      if (j.is_error) return reject(new Error(String(j.result || j.api_error || 'حصل خطأ').slice(0, 200)));
      resolve({ text: String(j.result || '').trim(), secs: Math.round((j.duration_ms || 0) / 1000) });
    });
  });
}
function cancel() { if (!busy) return false; try { busy.child.kill(); } catch {} return true; }

module.exports = { run, cancel, status, exe };
