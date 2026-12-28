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

const YOUTUBE_FEEDS = {
  // OM - Le Phocéen
  omConferences: 'https://www.youtube.com/feeds/videos.xml?playlist_id=PLQokm4_lszOZ1BzS6OKQTj6itYLyE-E_F',
  omTroisiemeMiTemps: 'https://www.youtube.com/feeds/videos.xml?playlist_id=PLQokm4_lszOapv2qq0uWX-lERmFTZ1JVk',
  // Chaîne Le Phocéen Officiel (filtrée sur "Talk Show" ci-dessous).
  // Astuce : si vous avez l'ID exact de la playlist Talk Show, remplacez par ?playlist_id=PL...
  omChannel: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCSzx_YuvN_OpWRCjP83V4-Q',
  // Chaîne officielle Ligue 1 (@Ligue1)
  ligue1Channel: 'https://www.youtube.com/feeds/videos.xml?channel_id=UC1VQrr6p3Dbw3SYTyBMEM4w',
};

async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Erreur HTTP ${res.status} sur ${url}`);
  return res.json();
}

function decodeXml(str = '') {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'");
}

async function fetchYoutubeFeed(url, { titleFilter = null, limit = 15 } = {}) {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const xml = await res.text();
    const entries = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)];

    const videos = entries
      .map((match) => {
        const block = match[1];
        const videoId = block.match(/<yt:videoId>(.*?)<\/yt:videoId>/)?.[1]?.trim();
        const title = decodeXml(block.match(/<title>([\s\S]*?)<\/title>/)?.[1]?.trim() || '');
        const published = block.match(/<published>(.*?)<\/published>/)?.[1]?.trim() || '';
        if (!videoId) return null;
        return {
          id: videoId,
          title,
          published,
          thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
          url: `https://www.youtube.com/watch?v=${videoId}`,
        };
      })
      .filter(Boolean)
      .filter((v) => (!titleFilter ? true : v.title.toLowerCase().includes(titleFilter.toLowerCase())));

    return videos.slice(0, limit);
  } catch (err) {
    console.warn(`Flux YouTube indisponible (${url}):`, err.message);
    return [];
  }
}

function formatMatches(data) {
  return (data.events || []).map((event) => {
    const comp = event.competitions?.[0];
    const home = comp?.competitors?.find((c) => c.homeAway === 'home');
    const away = comp?.competitors?.find((c) => c.homeAway === 'away');
    return {
      id: event.id,
      date: event.date,
      status: event.status?.type?.state || 'pre',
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
  const [
    l1M, l1S, l2M, l2S, uclM, uclS, uelM, uelS,
    omConf, om3mt, omTalk, l1Videos,
  ] = await Promise.all([
    fetchJson(ENDPOINTS.l1Matches),
    fetchJson(ENDPOINTS.l1Standings),
    fetchJson(ENDPOINTS.l2Matches),
    fetchJson(ENDPOINTS.l2Standings),
    fetchJson(ENDPOINTS.uclMatches),
    fetchJson(ENDPOINTS.uclStandings),
    fetchJson(ENDPOINTS.uelMatches),
    fetchJson(ENDPOINTS.uelStandings),
    fetchYoutubeFeed(YOUTUBE_FEEDS.omConferences, { limit: 15 }),
    fetchYoutubeFeed(YOUTUBE_FEEDS.omTroisiemeMiTemps, { limit: 15 }),
    fetchYoutubeFeed(YOUTUBE_FEEDS.omChannel, { titleFilter: 'talk show', limit: 15 }),
    fetchYoutubeFeed(YOUTUBE_FEEDS.ligue1Channel, { limit: 15 }),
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
    replays: {
      om: [
        { id: 'talkShow', name: 'Talk Show', videos: omTalk },
        { id: 'troisiemeMiTemps', name: '3ème Mi-Temps', videos: om3mt },
        { id: 'conferencesPresse', name: 'Conférences de presse', videos: omConf },
      ],
      ligue1: [
        { id: 'ligue1Official', name: 'Ligue 1 Officiel', videos: l1Videos },
      ],
    },
  };

  fs.writeFileSync('sports.json', JSON.stringify(output, null, 2));
  console.log('sports.json mis à jour avec compétitions + replays OM & Ligue 1.');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
