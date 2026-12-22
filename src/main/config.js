// Loads config.json (merged over config.example.json) and a small persistent state store.
// Running from the project folder (npm start): config.json + data/ live next to the code, like before.
// Installed (.exe): they live in %APPDATA%\BobNoga, so updates/uninstalls never touch your settings and
// the install folder needs no write access. BOB_HOME=<folder> overrides both (handy for testing the setup).
const fs = require('fs');
const path = require('path');
const persona = require('./persona');

const ROOT = path.join(__dirname, '..', '..');
let packaged = false, appData = null;
try { const { app } = require('electron'); packaged = app.isPackaged; appData = app.getPath('appData'); } catch {}
const HOME = process.env.BOB_HOME || (packaged ? path.join(appData, 'BobNoga') : ROOT);
fs.mkdirSync(HOME, { recursive: true });
// the installed app (and a test home) keep their own Electron profile next to config.json, so they never share
// the single-instance lock / cache with a copy running from the project folder
if (packaged || process.env.BOB_HOME) try { require('electron').app.setPath('userData', path.join(HOME, 'electron')); } catch {}

function deepMerge(base, over) {
  if (Array.isArray(base) || Array.isArray(over)) return over ?? base;
  if (typeof base !== 'object' || base === null) return over ?? base;
  const out = { ...base };
  for (const k of Object.keys(over || {})) out[k] = deepMerge(base[k], over[k]);
  return out;
}

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

const example = readJson(path.join(ROOT, 'config.example.json'), {});
const CONFIG_FILE = path.join(HOME, 'config.json');
// no config.json yet = a fresh install: main.js opens the setup window instead of starting the assistant
const firstRun = !fs.existsSync(CONFIG_FILE);
const config = deepMerge(example, readJson(CONFIG_FILE, {}));
const who = persona.apply(config);

// State (tokens, seen giveaways, power plan backup...) lives in data/ next to config.json.
const DATA_DIR = path.join(HOME, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const STATE_FILE = path.join(DATA_DIR, 'state.json');
let state = readJson(STATE_FILE, {});

const store = {
  get: (k, d) => (k in state ? state[k] : d),
  set: (k, v) => { state[k] = v; fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2)); },
};

// wording helpers: the owner's name as it's said (owner.nameAr if it's spelled differently in Arabic), and he/she picks for the owner (you) and the assistant (me)
const ownerName = () => (config.owner?.nameAr || config.owner?.name || '');
const you = (m, f) => (config.owner?.gender === 'f' ? f : m);
const me = (m, f) => (who.female ? f : m);

module.exports = { config, store, ROOT, HOME, DATA_DIR, CONFIG_FILE, firstRun, packaged, who, ownerName, you, me, example };
