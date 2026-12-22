// Who the assistant is: Bob (a guy) or Noga (a girl).
// Picked in the setup window on a new install ("persona": "bob" | "noga" in config.json). Everything that
// depends on it reads from here: name, voice, look, house colours, and he/she wording.
const PERSONAS = {
  bob: {
    id: 'bob', name: 'بوب', en: 'Bob', female: false, voice: 'Puck',
    appearance: null, // config.appearance (the default look in config.example.json)
  },
  noga: {
    id: 'noga', name: 'نوجا', en: 'Noga', female: true, voice: 'Aoede',
    // long dark curly hair, warm smile, white lace dress with little pink buttons
    appearance: {
      girl: true,
      skin: '#e9b995', skinShade: '#cf9a78', hair: '#1f1512', hairShine: '#4a3128',
      lips: '#c9606a', blush: '#f0a3a0',
      hasBeard: false, hasMustache: false, hasGlasses: false,
      outfit: 'dress', shirt: '#f6f2ea', shirtShade: '#ddd5c6', inner: '#fffdf8', buttons: '#e79aaa',
      dress: '#f6f2ea', dressShade: '#ddd5c6',
      pants: '#f6f2ea', shoes: '#c79f7d', scale: 4,
    },
    // what Noga follows instead of football (config.json can override any of these)
    defaults: {
      offers: { on: true },          // skincare / beauty deals in the morning
      artOfDay: true,                // a painting of the day (flowers, gardens, landscapes)
      plants: { on: true, everyDays: 3 }, // "time to water the plants" reminder
      pets: 'ducks',                 // two ducks at home instead of the dog
      techNews: 0,
      interests: [
        { key: 'beauty', name: 'جمال', icon: '💄', query: 'روتين البشرة', n: 1 },
        { key: 'art', name: 'فن', icon: '🎨', query: 'معرض فن تشكيلي', n: 1 },
        { key: 'music', name: 'موسيقى', icon: '🎵', query: 'أغنية جديدة', n: 1 },
        { key: 'coffee', name: 'قهوة', icon: '☕', query: 'قهوة', n: 1 },
        { key: 'nature', name: 'طبيعة', icon: '🌿', query: 'نباتات منزلية', n: 1, days: 7 },
      ],
    },
  },
};

// apply the persona to a loaded config (name, look, voice)
function apply(config) {
  const p = PERSONAS[config.persona] || PERSONAS.bob;
  if (p.appearance) config.appearance = { ...p.appearance, ...(config.nogaAppearance || {}) };
  config.voice = config.voice || {};
  if (!config.voice.voiceName || (p.female && config.voice.voiceName === 'Puck')) config.voice.voiceName = p.voice;
  for (const [k, v] of Object.entries(p.defaults || {})) {
    if (k === 'techNews') { config.news = { ...(config.news || {}), techCount: config.newsTechCount ?? v }; continue; }
    if (config[k] === undefined) config[k] = v;
  }
  return p;
}

module.exports = { PERSONAS, apply };
