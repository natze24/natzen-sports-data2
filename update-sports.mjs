import fs from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const ENDPOINTS = {
  l1Matches: 'https://site.api.espn.com/apis/site/v2/sports/soccer/fra.1/scoreboard',
  l1Standings: 'https://site.web.api.espn.com/apis/v2/sports/soccer/fra.1/standings',
  l2Matches: 'https://site.api.espn.com/apis/site/v2/sports/soccer/fra.2/scoreboard',
  l2Standings: 'https://site.web.api.espn.com/apis/v2/sports/soccer/fra.2/standings',
  uclMatches: 'https://site.api.espn.com/apis/site/v2/sports/soccer/uefa.champions/scoreboard',
  uclStandings: 'https://site.web.api.espn.com/apis/v2/sports/soccer/uefa.champions/standings',
  uelMatches: 'https://site.api.espn.com/apis/site/v2/sports/soccer/uefa.europa/scoreboard',
  uelStandings: 'https://site.web.api.espn.com/apis/v2/sports/soccer/uefa.europa/standings',
  plMatches: 'https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1/scoreboard',
  plStandings: 'https://site.web.api.espn.com/apis/v2/sports/soccer/eng.1/standings',
  ligaMatches: 'https://site.api.espn.com/apis/site/v2/sports/soccer/esp.1/scoreboard',
  ligaStandings: 'https://site.web.api.espn.com/apis/v2/sports/soccer/esp.1/standings',
  serieAMatches: 'https://site.api.espn.com/apis/site/v2/sports/soccer/ita.1/scoreboard',
  serieAStandings: 'https://site.web.api.espn.com/apis/v2/sports/soccer/ita.1/standings',
};

const YOUTUBE_FEEDS = {
  omConferences: 'https://www.youtube.com/feeds/videos.xml?playlist_id=PLQokm4_lszOZ1BzS6OKQTj6itYLyE-E_F',
  omTroisiemeMiTemps: 'https://www.youtube.com/feeds/videos.xml?playlist_id=PLQokm4_lszOapv2qq0uWX-lERmFTZ1JVk',
  omChannel: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCSzx_YuvN_OpWRCjP83V4-Q',
  ligue1RssFallback: 'https://www.youtube.com/feeds/videos.xml?channel_id=UC58LMAlfwtGRNR6Xpd4DlSA',
  ligue1ChannelUrl: 'https://www.youtube.com/@Ligue1/videos',
  afterFootL1PlaylistUrl: 'https://www.youtube.com/playlist?list=PLKWvyOAGSD18',
  afterFootL1RssFallback: 'https://www.youtube.com/feeds/videos.xml?playlist_id=PLKWvyOAGSD18',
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
    const res = await fetch(url, {
      headers: { 'Accept-Language': 'fr-FR,fr;q=0.9' },
    });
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
    console.warn(`Flux YouTube RSS indisponible (${url}):`, err.message);
    return [];
  }
}

async function fetchYoutubeWithYtDlp(targetUrl, limit = 60, fallbackRssUrl = null) {
  try {
    const { stdout } = await execFileAsync(
      'yt-dlp',
      [
        '--flat-playlist',
        '--playlist-end', String(limit),
        '--extractor-args', 'youtube:lang=fr',
        '--add-header', 'Accept-Language:fr-FR,fr;q=0.9',
        '-J',
        targetUrl,
      ],
      { maxBuffer: 20 * 1024 * 1024 }
    );
    const data = JSON.parse(stdout);
    const entries = data.entries || [];

    const videos = entries
      .filter((e) => e && e.id && e.title && e.title !== '[Private video]' && e.title !== '[Deleted video]')
      .map((e) => {
        let published = '';
        if (e.upload_date && /^\d{8}$/.test(e.upload_date)) {
          published = `${e.upload_date.slice(0, 4)}-${e.upload_date.slice(4, 6)}-${e.upload_date.slice(6, 8)}T00:00:00Z`;
        }
        return {
          id: e.id,
          title: e.title,
          published,
          thumbnail: `https://i.ytimg.com/vi/${e.id}/hqdefault.jpg`,
          url: `https://www.youtube.com/watch?v=${e.id}`,
        };
      });

    if (videos.length > 0) {
      console.log(`yt-dlp : ${videos.length} vidéos récupérées pour ${targetUrl}`);
      return videos;
    }
  } catch (err) {
    console.warn(`yt-dlp a échoué pour ${targetUrl} (${err.message}), bascule sur RSS.`);
  }

  return fallbackRssUrl ? fetchYoutubeFeed(fallbackRssUrl, { limit: 15 }) : [];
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
    plM, plS, ligaM, ligaS, serieAM, serieAS,
    omConf, om3mt, omTalk, l1Videos, afterFootL1Videos,
  ] = await Promise.all([
    fetchJson(ENDPOINTS.l1Matches),
    fetchJson(ENDPOINTS.l1Standings),
    fetchJson(ENDPOINTS.l2Matches),
    fetchJson(ENDPOINTS.l2Standings),
    fetchJson(ENDPOINTS.uclMatches),
    fetchJson(ENDPOINTS.uclStandings),
    fetchJson(ENDPOINTS.uelMatches),
    fetchJson(ENDPOINTS.uelStandings),
    fetchJson(ENDPOINTS.plMatches),
    fetchJson(ENDPOINTS.plStandings),
    fetchJson(ENDPOINTS.ligaMatches),
    fetchJson(ENDPOINTS.ligaStandings),
    fetchJson(ENDPOINTS.serieAMatches),
    fetchJson(ENDPOINTS.serieAStandings),
    fetchYoutubeFeed(YOUTUBE_FEEDS.omConferences, { limit: 15 }),
    fetchYoutubeFeed(YOUTUBE_FEEDS.omTroisiemeMiTemps, { limit: 15 }),
    fetchYoutubeFeed(YOUTUBE_FEEDS.omChannel, { titleFilter: 'talk show', limit: 15 }),
    fetchYoutubeWithYtDlp(YOUTUBE_FEEDS.ligue1ChannelUrl, 60, YOUTUBE_FEEDS.ligue1RssFallback),
    fetchYoutubeWithYtDlp(YOUTUBE_FEEDS.afterFootL1PlaylistUrl, 30, YOUTUBE_FEEDS.afterFootL1RssFallback),
  ]);

  const canalKeywords = ['Canal+', 'CANAL+', 'Canal+ Foot', 'Canal+ Sport', 'Canal+ Live'];
  const beinKeywords = ['beIN SPORTS', 'beIN Sports', 'BEIN'];
  const daznKeywords = ['DAZN', 'DAZN 1', 'DAZN 2'];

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
      channelKeywords: beinKeywords,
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
    premierLeague: {
      name: 'Premier League',
      channelKeywords: canalKeywords,
      matches: formatMatches(plM),
      standings: formatStandings(plS),
    },
    laLiga: {
      name: 'La Liga',
      channelKeywords: beinKeywords,
      matches: formatMatches(ligaM),
      standings: formatStandings(ligaS),
    },
    serieA: {
      name: 'Serie A',
      channelKeywords: daznKeywords,
      matches: formatMatches(serieAM),
      standings: formatStandings(serieAS),
    },
    replays: {
      om: [
        { id: 'talkShow', name: 'Talk Show', openExternal: true, videos: omTalk },
        { id: 'troisiemeMiTemps', name: '3ème Mi-Temps', openExternal: true, videos: om3mt },
        { id: 'conferencesPresse', name: 'Conférences de presse', openExternal: true, videos: omConf },
      ],
      ligue1: [
        { id: 'ligue1Official', name: 'Ligue 1 Officiel', openExternal: true, videos: l1Videos },
        { id: 'afterFootLigue1', name: 'After Foot Ligue 1', openExternal: true, videos: afterFootL1Videos },
      ],
    },
  };

  fs.writeFileSync('sports.json', JSON.stringify(output, null, 2));
  console.log('sports.json mis à jour avec 7 compétitions + replays en français.');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
