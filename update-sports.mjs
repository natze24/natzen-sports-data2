import fs from 'node:fs';

const ENDPOINTS = {
  l1Matches: 'https://site.api.espn.com/apis/site/v2/sports/soccer/fra.1/scoreboard',
  l1Standings: 'https://site.web.api.espn.com/apis/v2/sports/soccer/fra.1/standings',
  l2Matches: 'https://site.api.espn.com/apis/site/v2/sports/soccer/fra.2/scoreboard',
  l2Standings: 'https://site.web.api.espn.com/apis/v2/sports/soccer/fra.2/standings',
  uclMatches: 'https://site.api.espn.com/apis/site/v2/sports/soccer/uefa.champions/scoreboard',
  uclStandings: 'https://site.web.api.espn.com/apis/v2/sports/soccer/uefa.champions/standings',
  uelMatches: 'https://site.api.espn.com/apis/site/v2/sports/soccer/uefa.europa/scoreboard',
  uelStandings: 'https://site.web.api.espn.com/apis/v2/sports/soccer/uefa.europa/standings',
};

async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Erreur HTTP ${res.status} sur ${url}`);
  return res.json();
}

function formatMatches(data) {
  return (data.events || []).map((event) => {
    const comp = event.competitions?.[0];
    const home = comp?.competitors?.find((c) => c.homeAway === 'home');
    const away = comp?.competitors?.find((c) => c.homeAway === 'away');
    return {
      id: event.id,
      date: event.date,
      status: event.status?.type?.state || 'pre', // 'pre', 'in', 'post'
      statusDetail: event.status?.type?.shortDetail || '',
      home: {
        name: home?.team?.displayName || '',
        logo: home?.team?.logo || '',
        score: home?.score ?? null,
      },
      away: {
        name: away?.team?.displayName || '',
        logo: away?.team?.logo || '',
        score: away?.score ?? null,
      },
    };
  });
}

function formatStandings(data) {
  const entries = data.children?.[0]?.standings?.entries || [];
  const getStat = (stats, name) =>
    stats?.find((s) => s.name === name)?.displayValue ?? '0';

  return entries.map((entry, index) => ({
    rank: Number(getStat(entry.stats, 'rank')) || index + 1,
    team: entry.team?.displayName || '',
    logo: entry.team?.logos?.[0]?.href || '',
    played: Number(getStat(entry.stats, 'gamesPlayed')),
    won: Number(getStat(entry.stats, 'wins')),
    drawn: Number(getStat(entry.stats, 'ties')),
    lost: Number(getStat(entry.stats, 'losses')),
    diff: getStat(entry.stats, 'pointDifferential'),
    points: Number(getStat(entry.stats, 'points')),
  }));
}

async function run() {
  const [l1M, l1S, l2M, l2S, uclM, uclS, uelM, uelS] = await Promise.all([
    fetchJson(ENDPOINTS.l1Matches),
    fetchJson(ENDPOINTS.l1Standings),
    fetchJson(ENDPOINTS.l2Matches),
    fetchJson(ENDPOINTS.l2Standings),
    fetchJson(ENDPOINTS.uclMatches),
    fetchJson(ENDPOINTS.uclStandings),
    fetchJson(ENDPOINTS.uelMatches),
    fetchJson(ENDPOINTS.uelStandings),
  ]);

  const canalKeywords = ['Canal+', 'CANAL+', 'Canal+ Foot', 'Canal+ Sport', 'Canal+ Live'];

  const output = {
    updatedAt: new Date().toISOString(),
    ligue1: {
      name: 'Ligue 1',
      channelKeywords: ['Ligue 1+', 'Ligue 1 +', 'L1+'],
      matches: formatMatches(l1M),
      standings: formatStandings(l1S),
    },
    ligue2: {
      name: 'Ligue 2',
      channelKeywords: ['beIN SPORTS', 'beIN Sports', 'BEIN'],
      matches: formatMatches(l2M),
      standings: formatStandings(l2S),
    },
    championsLeague: {
      name: 'Ligue des Champions',
      channelKeywords: canalKeywords,
      matches: formatMatches(uclM),
      standings: formatStandings(uclS),
    },
    europaLeague: {
      name: 'Ligue Europa',
      channelKeywords: canalKeywords,
      matches: formatMatches(uelM),
      standings: formatStandings(uelS),
    },
  };

  fs.writeFileSync('sports.json', JSON.stringify(output, null, 2));
  console.log('sports.json mis à jour avec Ligue 1, Ligue 2, Ligue des Champions et Ligue Europa.');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
