// Fixtures + live scores. ESPN (no key) is the main source; TheSportsDB fills gaps
// (e.g. Egyptian Premier League games that ESPN doesn't carry).
const { fetchJson, cached } = require('./http');
const { config } = require('../config');

const ESPN = 'https://site.api.espn.com/apis/site/v2/sports/soccer/all';
const TSDB = 'https://www.thesportsdb.com/api/v1/json/123';
const MATCH_LENGTH_MS = 130 * 60e3; // kickoff -> final whistle incl. half-time & stoppage

function fromEspn(ev) {
  const c = ev.competitions?.[0] || {};
  const home = c.competitors?.find((x) => x.homeAway === 'home') || {};
  const away = c.competitors?.find((x) => x.homeAway === 'away') || {};
  const st = c.status || ev.status || {};
  return {
    id: ev.id, source: 'espn', kickoff: new Date(ev.date).getTime(),
    league: ev.league?.name || c.league?.name || '',
    home: home.team?.displayName, away: away.team?.displayName, homeId: home.team?.id || home.id,
    homeShort: home.team?.abbreviation, awayShort: away.team?.abbreviation,
    homeLogo: home.team?.logo || home.team?.logos?.[0]?.href || null, awayLogo: away.team?.logo || away.team?.logos?.[0]?.href || null,
    venue: c.venue?.fullName || '',
    homeScore: home.score?.displayValue ?? home.score, awayScore: away.score?.displayValue ?? away.score,
    state: st.type?.state || 'pre', clock: st.displayClock || '', detail: st.type?.shortDetail || '',
  };
}

function fromTsdb(ev) {
  const t = ev.strTimestamp ? ev.strTimestamp + (ev.strTimestamp.endsWith('Z') ? '' : 'Z') : `${ev.dateEvent}T${ev.strTime || '00:00:00'}Z`;
  return {
    id: ev.idEvent, source: 'tsdb', kickoff: new Date(t).getTime(), league: ev.strLeague,
    home: ev.strHomeTeam, away: ev.strAwayTeam, homeId: ev.idHomeTeam,
    homeShort: (ev.strHomeTeam || '').slice(0, 3).toUpperCase(), awayShort: (ev.strAwayTeam || '').slice(0, 3).toUpperCase(),
    homeLogo: ev.strHomeTeamBadge || null, awayLogo: ev.strAwayTeamBadge || null, venue: ev.strVenue || '',
    homeScore: ev.intHomeScore, awayScore: ev.intAwayScore, state: 'pre', clock: '', detail: '',
  };
}

async function upcoming(team) {
  return cached(`fx:${team.key}`, 30 * 60e3, async () => {
    const list = [];
    if (team.espnId) {
      try {
        const r = await fetchJson(`${ESPN}/teams/${team.espnId}/schedule?fixture=true`);
        list.push(...(r.events || []).map(fromEspn));
      } catch (e) { console.warn('[football] espn', team.key, e.message); }
    }
    if (team.sportsDbId) {
      try {
        const r = await fetchJson(`${TSDB}/eventsnext.php?id=${team.sportsDbId}`);
        for (const ev of r.events || []) {
          const m = fromTsdb(ev);
          // skip if ESPN already has a game within 3h of this one
          if (!list.some((x) => Math.abs(x.kickoff - m.kickoff) < 3 * 3600e3)) list.push(m);
        }
      } catch (e) { console.warn('[football] tsdb', team.key, e.message); }
    }
    // keep games that haven't finished yet
    return list.filter((m) => m.kickoff + MATCH_LENGTH_MS > Date.now()).sort((a, b) => a.kickoff - b.kickoff);
  });
}

// The nearest few games across all your teams (not one per team: a national-team game months away
// shouldn't sit in the morning briefing every day). A game between two of your teams counts once.
async function nextMatches(limit = 3) {
  const all = [];
  for (const team of config.football.teams) {
    for (const m of await upcoming(team).catch(() => [])) {
      if (all.some((x) => x.match.id === m.id || (Math.abs(x.match.kickoff - m.kickoff) < 3 * 3600e3 && x.match.home === m.home && x.match.away === m.away))) continue;
      all.push({ team, match: m });
    }
  }
  return all.sort((a, b) => a.match.kickoff - b.match.kickoff).slice(0, limit);
}

// Live score for a match in progress.
async function live(match) {
  if (match.source === 'espn') {
    const s = await fetchJson(`${ESPN}/summary?event=${match.id}`);
    const c = s.header?.competitions?.[0];
    if (c) {
      const home = c.competitors.find((x) => x.homeAway === 'home');
      const away = c.competitors.find((x) => x.homeAway === 'away');
      return {
        ...match, homeScore: home?.score, awayScore: away?.score,
        state: c.status?.type?.state, clock: c.status?.displayClock, detail: c.status?.type?.shortDetail,
      };
    }
  } else {
    try {
      const r = await fetchJson(`${TSDB}/lookupevent.php?id=${match.id}`);
      const ev = r.events?.[0];
      if (ev) {
        const mins = Math.floor((Date.now() - match.kickoff) / 60e3);
        const clock = mins <= 45 ? `${mins}'` : mins <= 62 ? 'HT' : `${Math.min(90, mins - 17)}'`;
        return { ...match, homeScore: ev.intHomeScore ?? '-', awayScore: ev.intAwayScore ?? '-', state: ev.strStatus === 'Match Finished' ? 'post' : 'in', clock };
      }
    } catch {}
  }
  return match;
}

// Returns {team, match} if one of our teams is playing right now.
async function currentMatch() {
  const now = Date.now();
  for (const team of config.football.teams) {
    const list = await upcoming(team).catch(() => []);
    const m = list.find((x) => x.kickoff - 5 * 60e3 <= now && now <= x.kickoff + MATCH_LENGTH_MS);
    if (m) return { team, match: m };
  }
  return null;
}

// Finished games of our teams in the last `days` days (for the weekly recap).
async function recent(days = 7) {
  const since = Date.now() - days * 864e5;
  const out = [];
  for (const team of config.football.teams) {
    if (!team.espnId) continue;
    try {
      const r = await cached(`res:${team.key}`, 60 * 60e3, () => fetchJson(`${ESPN}/teams/${team.espnId}/schedule`));
      for (const m of (r.events || []).map(fromEspn)) {
        if (m.kickoff < since || m.state !== 'post') continue;
        const us = [team.espnId, team.sportsDbId].includes(String(m.homeId));
        const [mine, theirs] = us ? [Number(m.homeScore), Number(m.awayScore)] : [Number(m.awayScore), Number(m.homeScore)];
        out.push({ team, match: m, result: mine > theirs ? 'W' : mine < theirs ? 'L' : 'D' });
      }
    } catch (e) { console.warn('[football] results', team.key, e.message); }
  }
  return out.sort((a, b) => a.match.kickoff - b.match.kickoff);
}

module.exports = { upcoming, nextMatches, live, currentMatch, recent };
