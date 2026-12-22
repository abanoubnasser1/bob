// Types into whatever app you're in: puts text on the clipboard and presses Ctrl+V (and Ctrl+C to grab
// your selection). One PowerShell process stays open so each press is instant. Before pressing, it
// lets go of the Ctrl / Alt / Shift you're still holding from Bob's hotkey (else Ctrl+V = Ctrl+Alt+V).
const { spawn } = require('child_process');
const { clipboard } = require('electron');

const PS = String.raw`
Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class BobKeys {
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int vk);
  public static void Up(byte vk) { keybd_event(vk, 0, 2, UIntPtr.Zero); }
  public static void Down(byte vk) { keybd_event(vk, 0, 0, UIntPtr.Zero); }
  public static void Release() { foreach (byte k in new byte[] { 0x12, 0x10, 0x11, 0x5B, 0x5C, 0xA0, 0xA1, 0xA2, 0xA3, 0xA4, 0xA5 }) Up(k); }
  public static void Combo(byte key) { Release(); System.Threading.Thread.Sleep(40); Down(0x11); Down(key); Up(key); Up(0x11); }
}'
while ($true) {
  $l = [Console]::In.ReadLine(); if ($l -eq $null) { break }
  # wait (max 1.5 s) until you actually let go of the hotkey keys
  for ($i = 0; $i -lt 30; $i++) { if ((([BobKeys]::GetAsyncKeyState(0x11) -band 0x8000) -eq 0) -and (([BobKeys]::GetAsyncKeyState(0x12) -band 0x8000) -eq 0)) { break }; Start-Sleep -Milliseconds 50 }
  if ($l -eq 'paste') { [BobKeys]::Combo(0x56) }
  elseif ($l -eq 'copy') { [BobKeys]::Combo(0x43) }
  [Console]::Out.WriteLine('ok')
}`;

let proc = null, waiting = [];
function helper() {
  if (proc && !proc.killed) return proc;
  proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', PS], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
  proc.stdout.on('data', (d) => { for (const _ of String(d).match(/ok/g) || []) waiting.shift()?.(); });
  proc.on('exit', () => { proc = null; for (const w of waiting.splice(0)) w(); });
  proc.stdin.on('error', () => {});
  return proc;
}
function press(cmd) {
  return new Promise((res) => {
    const t = setTimeout(res, 4000);
    waiting.push(() => { clearTimeout(t); res(); });
    helper().stdin.write(`${cmd}\n`);
  });
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// text -> into the focused app, then your clipboard is put back the way it was
async function type(text, onOwn) {
  const before = clipboard.readText();
  onOwn?.(text);
  clipboard.writeText(text);
  await press('paste');
  await wait(400);
  onOwn?.(before);
  clipboard.writeText(before);
}
// what's selected in the focused app ('' if nothing)
async function selection(onOwn) {
  const before = clipboard.readText();
  const marker = `bob-${Date.now()}`;
  onOwn?.(marker); clipboard.writeText(marker);
  await press('copy');
  let got = '';
  for (let i = 0; i < 10; i++) { await wait(60); got = clipboard.readText(); if (got !== marker) break; }
  onOwn?.(before); clipboard.writeText(before);
  return got === marker ? '' : got;
}

module.exports = { type, selection, warm: helper, stop: () => proc?.kill() };
