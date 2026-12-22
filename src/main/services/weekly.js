// Weekly recap: your teams' results, time spent gaming, focus sessions and what you listened to most.
// Also the small loggers that collect that data during the week.
const { store } = require('../config');
const football = require('./football');

const WEEK = 7 * 864e5;
const prune = (arr, keep = 35 * 864e5) => arr.filter((x) => Date.now() - (x.at || x.end || 0) < keep);

// ---- loggers ----
function logGame(game, start, end) {
  if (!game || end - start < 60e3) return;
  store.set('gameLog', prune([...(store.get('gameLog') || []), { game, start, end, at: end }]));
}
let lastTrack = null;
// called every few seconds by main's musicLoop with spotify.nowPlaying()
function logMusic(np, tickMs) {
  if (!np?.playing) return;
  const log = store.get('musicLog') || { plays: [], ms: {} };
  if (np.id !== lastTrack) {
    lastTrack = np.id;
    log.plays = prune([...log.plays, { id: np.id, title: np.title, artist: np.artist, mood: np.mood || null, at: Date.now() }]);
  }
  const day = new Date().toISOString().slice(0, 10);
  log.ms[day] = (log.ms[day] || 0) + tickMs;
  for (const d of Object.keys(log.ms)) if (Date.now() - Date.parse(d) > 35 * 864e5) delete log.ms[d];
  store.set('musicLog', log);
}

// ---- recap ----
const fmtDur = (ms) => {
  const h = Math.floor(ms / 3600e3), m = Math.round((ms % 3600e3) / 60e3);
  return h ? `${h} س${m ? ` و${m} د` : ''}` : `${m} د`;
};
const top = (items, key, n) => {
  const c = new Map();
  for (const it of items) { const k = key(it); if (!k) continue; const e = c.get(k) || { ...it, n: 0 }; e.n++; c.set(k, e); }
  return [...c.values()].sort((a, b) => b.n - a.n).slice(0, n);
};

async function recap() {
  const since = Date.now() - WEEK;
  const pages = [];

  // matches
  const results = await football.recent(7).catch(() => []);
  if (results.length) {
    pages.push({
      kind: 'list', title: '⚽ ماتشات الأسبوع',
      rows: results.map(({ team, match: m, result }) => ({
        icon: result === 'W' ? '✅' : result === 'L' ? '❌' : '➖',
        label: `${m.home} ${m.homeScore}-${m.awayScore} ${m.away}`, sub: `${team.name} · ${m.league || ''}`,
        value: result === 'W' ? 'فوز' : result === 'L' ? 'خسارة' : 'تعادل', tone: result === 'W' ? 'up' : result === 'L' ? 'down' : null,
      })),
    });
  }

  // gaming + focus
  const games = (store.get('gameLog') || []).filter((g) => g.end > since);
  const focus = (store.get('focusLog') || []).filter((f) => f.at > since);
  const rows = [];
  if (games.length) {
    const total = games.reduce((s, g) => s + (g.end - g.start), 0);
    rows.push({ icon: '🎮', label: 'وقت اللعب', value: fmtDur(total), sub: `${games.length} مرة` });
    const per = new Map(); for (const g of games) per.set(g.game, (per.get(g.game) || 0) + (g.end - g.start));
    const [fav] = [...per].sort((a, b) => b[1] - a[1]);
    if (fav) rows.push({ icon: '🏆', label: 'أكتر لعبة', value: fmtDur(fav[1]), sub: fav[0] });
  }
  if (focus.length) rows.push({ icon: '🍅', label: 'جلسات تركيز', value: `${focus.length}`, sub: fmtDur(focus.reduce((s, f) => s + f.min * 60e3, 0)) });
  if (rows.length) pages.push({ kind: 'list', title: '📊 أسبوعك', rows });

  // music
  const ml = store.get('musicLog') || { plays: [], ms: {} };
  const plays = ml.plays.filter((p) => p.at > since);
  if (plays.length) {
    const listen = Object.entries(ml.ms).filter(([d]) => Date.parse(d) > since - 864e5).reduce((s, [, v]) => s + v, 0);
    const tracks = top(plays, (p) => p.id, 3);
    const artists = top(plays, (p) => p.artist?.split(',')[0], 1);
    pages.push({
      kind: 'list', title: '🎧 أكتر حاجة سمعتها',
      rows: [
        { icon: '⏱️', label: 'وقت السماع', value: fmtDur(listen) },
        ...(artists[0] ? [{ icon: '🎤', label: 'أكتر مطرب', value: `${artists[0].n} أغنية`, sub: artists[0].artist.split(',')[0] }] : []),
        ...tracks.map((t, i) => ({ icon: ['🥇', '🥈', '🥉'][i], label: t.title, sub: t.artist, value: `×${t.n}` })),
      ],
    });
  }

  if (!pages.length) return [{ text: '📅 ملخص الأسبوع: لسه مفيش حاجة كفاية أقولهالك - العب واسمع مزيكا وأنا أعدّ 😄' }];
  for (const p of pages) p.text = `${p.title}\n${p.rows.map((r) => `${r.icon} ${r.label}${r.sub ? ` (${r.sub})` : ''}: ${r.value}`).join('\n')}`;
  pages.unshift({ text: '📅 ملخص الأسبوع - تعالى أوريك عملت إيه 👇' });
  return pages;
}

module.exports = { recap, logGame, logMusic };
