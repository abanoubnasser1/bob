// Settings you change from Bob's settings menu (saved in data/state.json, on top of config.json).
const { config, store } = require('./config');

const DEFAULTS = () => ({
  briefingOnStartup: config.behaviour.briefingOnStartup !== false,
  clipboardHelper: true,
  typing: true, // Bob drums along when you type (he's only told that a key was pressed, never which)
  briefingVoice: config.behaviour.briefingVoice !== false,
  waterOn: config.water?.on !== false,
  waterEvery: config.water?.everyMinutes || 45,
  mailNotify: true,
  gamesNotify: true,
  autoGaming: true,
  focusMinutes: config.focus?.focus || 25,
  searchSource: config.search?.default || 'gemini',
  house: config.house?.on !== false,
  screen: 0, // which screen Bob lives on: 0 = the primary one, otherwise a display id
  voiceVolume: 100, // 0-100: how loud Bob/Noga talks (only their own voice, not Windows or Spotify)
});

const all = () => ({ ...DEFAULTS(), ...(store.get('settings') || {}) });
const get = (k) => all()[k];
function set(k, v) {
  if (!(k in DEFAULTS())) return all();
  store.set('settings', { ...(store.get('settings') || {}), [k]: v });
  return all();
}

module.exports = { all, get, set };
