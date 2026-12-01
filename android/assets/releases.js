(function () {
  'use strict';

  const {norm, trim, json, yearFrom, https, score, genreMatch:standardGenreMatch} = window.MixCatalog;
  const storefronts = [['PH','Philippines'], ['US','United States'], ['GB','United Kingdom'], ['AU','Australia'], ['JP','Japan'], ['KR','South Korea']];
  const genreIds = {'Pop':14,'Rock':21,'Hip-hop':18,'Electronic':7,'R&B':15,'Jazz':11,'Country':6,
    'Classical':5,'Latin':12,'Blues':2,'Reggae':24,'Soundtracks':16};
  const validId = value => /^[1-9][0-9]{0,15}$/.test(String(value ?? ''));
  const videoId = value => typeof value === 'string' && /^[\w-]{11}$/.test(value);
  const variant = /\b(?:remix(?:ed)?|karaoke|cover(?: version)?|tribute(?: version)?|sped up|slowed(?: down)?|nightcore|reverb|8d audio|instrumental version|live at|live from|live version|live recording|demo version|acoustic version|radio edit)\b/i;
  const charts = new Map();
  const videoMatches = new Map();

  function isAlternate(title) {
    // Look at edition markers so song titles such as “Live and Let Die” still match.
    const label = norm(title);
    return /(?:[([–—]|\s-\s|\s\/\s)[^()[\]]*(?:remix|karaoke|cover|tribute|sped up|slowed|nightcore|reverb|8d audio|instrumental version|live (?:at|from|version|recording)|acoustic version|radio edit)/i.test(title) ||
      /[([]\s*live\s*[)\]]/i.test(title) ||
      /\b(?:remix|karaoke|cover version|tribute version|sped up|slowed(?: down)?|nightcore|reverb|8d audio|instrumental version)$/.test(label);
  }

  function isAltRecording(track) {
    return isAlternate(track.title) || /\b(?:karaoke|tribute to|as made famous by|in the style of|lullaby renditions|vsq performs|cover versions)\b/
      .test(norm(track.album + ' ' + track.artist));
  }

  function genreMatch(track, genre) {
    if (track.chartGenre && track.chartGenre === genreIds[genre?.name]) return true;
    const name = norm(track.genre);
    if (genre?.name === 'Soundtracks') return /\b(?:soundtracks?|original score|musicals?|film score)\b/.test(name);
    if (genre?.name === 'OPM') return /\b(?:opm|original (?:pilipino|pinoy) music|pinoy pop)\b/.test(name);
    if (genre?.name === 'Electronic' && /\b(?:dance|house|techno|electronica)\b/.test(name)) return true;
    return standardGenreMatch(track, genre);
  }

  function releasedPage(value) {
    const address = https(value);
    return address && new URL(address).hostname === 'music.apple.com' ? address : '';
  }

  function artistRecord(id, title, country, page) {
    return validId(id) && title ? {id:'apple:' + id, title, country, page:releasedPage(page)} : null;
  }

  function song(row, country, rank = 0) {
    const id = row.trackId ?? row.id;
    const title = trim(row.trackName || row.name);
    const artist = trim(row.artistName);
    const published = Date.parse(row.releaseDate) || 0;
    if (!validId(id) || !title || !artist || published > Date.now()) return null;
    const genre = row.primaryGenreName || row.genres?.find(item => item.name !== 'Music')?.name;
    return {id:'apple:' + id, title, artist, artistId:row.artistId, album:trim(row.collectionName),
      genre:trim(genre), duration:Math.floor((Number(row.trackTimeMillis) || 0) / 1000),
      year:yearFrom(row.releaseDate), published, rank, releaseCountry:country, source:'Apple Music',
      page:releasedPage(row.trackViewUrl || row.url), artistPage:releasedPage(row.artistViewUrl || row.artistUrl)};
  }

  function album(row, country) {
    const id = row.collectionId ?? row.id;
    const title = trim(row.collectionName || row.name);
    return validId(id) && title ? {id:'apple:' + id, title, country,
      year:yearFrom(row.releaseDate), page:releasedPage(row.collectionViewUrl || row.url),
      artist:artistRecord(row.artistId, trim(row.artistName), country, row.artistViewUrl || row.artistUrl)} : null;
  }

  function uniqueSongs(items) {
    const unique = new Map();
    for (const item of items) {
      const key = norm(item.title) + '|' + norm(item.artist);
      if (!unique.has(key)) unique.set(key, item);
    }
    return [...unique.values()];
  }

  function genreChartSong(row) {
    const artistUrl = releasedPage(row['im:artist']?.attributes?.href);
    return {id:row.id?.attributes?.['im:id'], name:row['im:name']?.label, artistName:row['im:artist']?.label,
      artistId:artistUrl ? new URL(artistUrl).pathname.split('/').pop() : '', artistUrl,
      collectionName:row['im:collection']?.['im:name']?.label, releaseDate:row['im:releaseDate']?.label,
      primaryGenreName:row.category?.attributes?.term, url:row.id?.label};
  }

  async function chart(country, kind, signal, genre) {
    const genreId = genreIds[genre?.name];
    const response = await json('/api/release-chart', {country, kind, genre:genreId}, signal);
    const rows = genreId && Array.isArray(response.feed?.entry) ? response.feed.entry.map(genreChartSong) : response.feed?.results;
    if (!Array.isArray(rows)) throw Error('The release chart returned no data.');
    return kind === 'albums' ? rows.map(row => album(row, country)).filter(Boolean).filter(item => !isAlternate(item.title)) :
      uniqueSongs(rows.map((row,index) => song(row, country, index + 1)).filter(Boolean)
        .filter(item => !isAltRecording(item)).map(item => ({...item, chartGenre:genreId})));
  }

  function searchScore(track, query) {
    const direct = score({title:track.title, artist:track.artist}, query);
    if (direct) return direct;
    const album = norm(track.album);
    return album && (album === norm(query) || score({title:album, artist:track.artist}, query) === 108) ? 60 : 0;
  }

  async function store(path, parameters, signal) {
    const response = await json('/api/release-' + path, parameters, signal);
    if (!Array.isArray(response.results)) throw Error('The release catalog did not respond.');
    return response.results;
  }

  async function search(q, country, signal) {
    const rows = await store('search', {q, country, kind:'songs'}, signal);
    return uniqueSongs(rows.filter(row => row.kind === 'song').map(row => song(row, country)).filter(Boolean)
      .filter(item => variant.test(q) || !isAltRecording(item)));
  }

  async function artists(q, country, signal) {
    const rows = await store('search', {q, country, kind:'artists'}, signal);
    return rows.filter(row => row.wrapperType === 'artist').map(row => artistRecord(row.artistId, trim(row.artistName), country, row.artistLinkUrl))
      .filter(Boolean).filter(artist => score(artist, q)).sort((first, second) => score(second, q) - score(first, q));
  }

  function artistOf(track) {
    return track?.source === 'Apple Music' ? artistRecord(track.artistId, track.artist, track.releaseCountry, track.artistPage) : null;
  }

  async function collection(entry, kind, artistPage, signal) {
    const rows = await store('lookup', {id:entry.id.slice(6), kind, country:entry.country}, signal);
    const profile = artistPage ? rows.find(row => row.wrapperType === 'artist' && 'apple:' + row.artistId === entry.id) : null;
    const creditedName = trim(profile?.artistName);
    if (kind === 'albums') return {items:rows.filter(row => row.wrapperType === 'collection' && row.collectionType === 'Album')
      .map(row => album(row, entry.country)).filter(Boolean).filter(item => !isAlternate(item.title)), more:false, creditedName};
    const recordings = rows.filter(row => row.kind === 'song').map(row => song(row, entry.country)).filter(Boolean);
    return {items:artistPage ? uniqueSongs(recordings.filter(item => !isAltRecording(item))) : recordings, more:false, creditedName};
  }

  function videoTitle(title) {
    return title.replace(/\s*(?:\(|\[|\s-\s|\|)\s*(?:official\s+(?:music\s+)?(?:video|audio|lyric(?:s| video)?|visuali[sz]er|lyric visuali[sz]er)|lyrics? video|visuali[sz]er|hd|4k)[^()[\]|]*[)\]]?\s*$/i, '').trim();
  }

  const songKey = text => norm(text).replace(/\b(?:ft|featuring)\b/g, 'feat');
  const artistKey = text => norm(text).replace(/\s+(?:topic|official|vevo)$/i, '').replace(/vevo$/i, '').replace(/\s/g, '');

  function matches(track, video, fromChart = false) {
    const title = videoTitle(video.title);
    if (isAlternate(title) && !isAlternate(track.title)) return false;
    const credited = artistKey(video.author) === artistKey(track.artist);
    const name = songKey(track.title);
    const namedTitle = songKey(title);
    const withArtist = [songKey(track.artist + ' ' + track.title), songKey(track.title + ' ' + track.artist)];
    return credited && (namedTitle === name || withArtist.includes(namedTitle)) ||
      fromChart && title !== video.title && withArtist.includes(namedTitle);
  }

  function videoChart(region) {
    const existing = charts.get(region);
    if (existing && existing.expires > Date.now()) return existing.request;
    const url = '/api/music-video-chart?region=' + encodeURIComponent(region);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    const request = fetch(url, {signal:controller.signal, credentials:'omit'}).then(async response => {
      if (!response.ok) throw Error('The video chart is unavailable.');
      const document = new DOMParser().parseFromString(await response.text(), 'text/xml');
      if (document.documentElement.localName !== 'feed') throw Error('Invalid chart data.');
      return [...document.getElementsByTagNameNS('http://www.w3.org/2005/Atom', 'entry')].map(entry => ({
        id:entry.getElementsByTagNameNS('http://www.youtube.com/xml/schemas/2015', 'videoId')[0]?.textContent,
        title:entry.querySelector('title')?.textContent || '', author:entry.querySelector('author > name')?.textContent || ''
      })).filter(row => videoId(row.id));
    }).catch(() => {
      charts.delete(region);
      return [];
    }).finally(() => clearTimeout(timeout));
    charts.set(region, {request, expires:Date.now() + 20 * 60000});
    return request;
  }

  async function findVideo(track, signal) {
    if (videoMatches.has(track.id)) return videoMatches.get(track.id);
    const region = track.releaseCountry === 'PH' ? 'PH' : 'global';
    const local = await videoChart(region);
    if (signal.aborted) return '';
    const hit = local.find(row => matches(track, row, true));
    if (hit) {
      videoMatches.set(track.id, hit.id);
      return hit.id;
    }
    const candidates = await json('/api/music-video-index', {q:track.title}, signal);
    if (!Array.isArray(candidates)) return '';
    const checked = await Promise.allSettled(candidates.filter(videoId).slice(0,5).map(async id => {
      const data = await json('/api/music-video-details', {id}, signal);
      return typeof data.title === 'string' && typeof data.author_name === 'string' && data.type === 'video' &&
        matches(track, {title:data.title, author:data.author_name}) ? id : '';
    }));
    const found = checked.find(item => item.status === 'fulfilled' && item.value)?.value || '';
    if (found) videoMatches.set(track.id, found);
    return found;
  }

  window.ZukiReleases = {storefronts, chart, search, artists, artistOf, collection, findVideo, genreMatch, searchScore};
})();
