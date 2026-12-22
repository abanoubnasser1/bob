// Entry point: a fresh install (no config.json yet) or "--setup" opens the setup window first;
// otherwise the assistant starts right away.
const { firstRun } = require('./config');

if (firstRun || process.argv.includes('--setup')) require('./setup').run();
else require('./main');
