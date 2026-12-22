// Dry run of the free-games claimer: shows the current giveaways, whether Bob is signed in to each
// store, and what the "Get" button says on each page. Clicks nothing.
// Run (with Bob closed): npx electron scripts/claim-probe.js
const { app } = require('electron');
app.setName('Bob');

app.whenReady().then(async () => {
  const freegames = require('../src/main/services/freegames');
  const claimer = require('../src/main/services/claimer');
  console.log('signed in: epic =', await claimer.loggedIn('epic'), '| steam =', await claimer.loggedIn('steam'));
  const list = await freegames.all();
  for (const g of list) {
    const r = await claimer.probe(g);
    console.log(`- [${g.platform}] ${g.title}\n    ${r.url}\n    button: ${r.cta ?? '-'}${r.captcha ? '  (captcha!)' : ''}`);
    if (process.argv.includes('--verbose')) console.log('    page:', r.title, '\n    buttons:', JSON.stringify(r.buttons));
  }
  app.quit();
});
app.on('window-all-closed', (e) => e.preventDefault());
