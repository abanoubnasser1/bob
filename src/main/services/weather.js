// Current temperature + sky for the city in config.owner.city (open-meteo, free, no key).
// Bob's house shows it next to the window, and the window shows clouds / rain.
const { config } = require('../config');

let geo = null, cache = null, cachedAt = 0;
async function locate() {
  if (geo) return geo;
  const city = config.owner?.city || 'Cairo';
  const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?count=1&name=${encodeURIComponent(city)}`).then((x) => x.json());
  const g = r.results?.[0];
  geo = g ? { lat: g.latitude, lon: g.longitude } : { lat: 30.04, lon: 31.24 };
  return geo;
}
// WMO weather codes -> what the window shows
const sky = (c) => (c >= 51 && c <= 67) || (c >= 80 && c <= 99) ? 'rain' : c >= 71 && c <= 77 ? 'snow' : c >= 45 && c <= 48 ? 'fog' : c >= 2 ? 'cloud' : 'clear';

async function now() {
  if (cache && Date.now() - cachedAt < 15 * 60e3) return cache;
  try {
    const { lat, lon } = await locate();
    const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code,is_day`).then((x) => x.json());
    cache = { temp: Math.round(r.current.temperature_2m), sky: sky(r.current.weather_code), day: Boolean(r.current.is_day) };
    cachedAt = Date.now();
  } catch { /* offline: keep the last one */ }
  return cache;
}

// today + tomorrow: highs / lows / chance of rain -> a short tip (umbrella, jacket, water...)
let fc = null, fcAt = 0;
async function forecast() {
  if (fc && Date.now() - fcAt < 60 * 60e3) return fc;
  const { lat, lon } = await locate();
  const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code,wind_speed_10m_max&timezone=auto&forecast_days=2`).then((x) => x.json());
  const d = r.daily;
  const day = (i) => ({ max: Math.round(d.temperature_2m_max[i]), min: Math.round(d.temperature_2m_min[i]), rain: d.precipitation_probability_max[i] ?? 0, sky: sky(d.weather_code[i]), wind: Math.round(d.wind_speed_10m_max[i] || 0) });
  fc = { today: day(0), tomorrow: day(1) }; fcAt = Date.now();
  return fc;
}
const SKY_AR = { clear: 'صافي', cloud: 'غيم', rain: 'مطر', snow: 'تلج', fog: 'شبورة' };
// the tip for a day, or null when there's nothing worth saying
function tip(t) {
  const { you } = require('../config');
  const out = [];
  if (t.rain >= 50 || t.sky === 'rain') out.push(`☔ احتمال مطر ${t.rain}٪ - ${you('خد', 'خدي')} شمسية`);
  else if (t.rain >= 30) out.push(`🌦️ ممكن تمطر (${t.rain}٪) - الشمسية في الشنطة مش هتضر`);
  if (t.min <= 12) out.push(`🧥 الصغرى ${t.min}° - ${you('البس', 'البسي')} تقيل`);
  else if (t.min <= 16) out.push(`🧥 هتبرد بالليل (${t.min}°) - ${you('خد', 'خدي')} جاكت`);
  if (t.max >= 36) out.push(`🥵 العظمى ${t.max}° - ${you('اشرب مية كتير وابعد', 'اشربي مية كتير وابعدي')} عن الشمس الضهر`);
  if (t.wind >= 40) out.push(`💨 رياح شديدة (${t.wind} كم/س)`);
  if (t.sky === 'fog') out.push(`🌫️ شبورة الصبح - ${you('خلي بالك وانت سايق', 'خلي بالك وانتي سايقة')}`);
  return out.length ? out.join('\n') : null;
}
function line(t) { return `${SKY_AR[t.sky] || ''} - العظمى ${t.max}° والصغرى ${t.min}°${t.rain >= 20 ? `، مطر ${t.rain}٪` : ''}`; }

module.exports = { now, forecast, tip, line };
