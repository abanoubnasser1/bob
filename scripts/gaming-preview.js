// Shows what gaming mode WOULD close right now, without closing anything.
// npm run gaming-preview
const gaming = require('../src/main/services/gaming');

gaming.preview().then(({ game, close, keptWindowed }) => {
  console.log(game ? `Game detected: ${game}` : 'No game running (preview as if one started)');
  const byName = {};
  for (const p of close) (byName[p.Name] ||= []).push(p.Path);
  console.log(`\nWould CLOSE (${Object.keys(byName).length} apps, ${close.length} processes):`);
  for (const [n, paths] of Object.entries(byName)) console.log(`  - ${n}  (${paths.length}x)  ${paths[0]}`);
  console.log(`\nLeft alone because they have an open window: ${keptWindowed.join(', ') || '-'}`);
}).catch((e) => { console.error(e); process.exit(1); });
