// quick check: does saying "thanks" end the voice call? (text turn instead of the mic)
const v = require('../src/main/services/voice');
const t0 = Date.now(); const log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1), ...a);
let bytes = 0;
v.on('state', (s) => { log('state', s); if (s === 'off') { log('CALL ENDED'); setTimeout(() => process.exit(0), 200); } });
v.on('tool', (n) => log('tool', n));
v.on('bob', (t) => process.stdout.write(t));
v.on('audio', (b) => { bytes += b.length; });
v.on('turn', () => { log('\nturn, audio b64 chars', bytes); setTimeout(() => v.playbackDone(), 500); });
v.on('error', (e) => log('error', e));
v.on('ready', () => v.send({ clientContent: { turns: [{ role: 'user', parts: [{ text: process.argv[2] || 'شكراً يا بوب' }] }], turnComplete: true } }));
v.start({});
setTimeout(() => { log('timeout, state', v.state); process.exit(0); }, 25000);
