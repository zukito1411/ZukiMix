(function () {
  'use strict';

  const catalog = window.MixCatalog;
  const {norm, trim, json, yearFrom, https, score, alternateTitle, alternateRecording, editionTerms} = catalog;
  const storefronts = [['PH','Philippines'], ['US','United States'], ['GB','United Kingdom'], ['AU','Australia'], ['JP','Japan'], ['KR','South Korea']];
  const genreIds = {'Pop':14,'Rock':21,'Hip-hop':18,'Electronic':7,'R&B':15,'Jazz':11,'Country':6,
    'Classical':5,'Latin':12,'Blues':2,'Reggae':24,'Soundtracks':16};
  const validId = value => /^[1-9][0-9]{0,15}$/.test(String(value ?? ''));
  const audioMatches = new Map();

  function genreMatch(track, genre) {
    if (track.chartGenre && track.chartGenre === genreIds[genre?.name]) return true;
    const name = norm(track.genre);
    if (genre?.name === 'Soundtracks') return /\b(?:soundtracks?|original score|musicals?|film score)\b/.test(name);
    if (genre?.name === 'OPM') return /\b(?:opm|original (?:pilipino|pinoy) music|pinoy pop)\b/.test(name);
    if (genre?.name === 'Electronic' && /\b(?:dance|house|techno|electronica)\b/.test(name)) return true;
    return catalog.genreMatch(track, genre);
  }

  function releasedPage(value) {
    const address = https(value);
    if (!address) return '';
    const url = new URL(address);
    return url.host === 'music.apple.com' ? url.href : '';
  }

  function artistRecord(id, title, country) {
    return validId(id) && title ? {id:'apple:' + id, title, country} : null;
  }

  function song(row, country, rank = 0) {
    const id = row.trackId ?? row.id;
    const title = trim(row.trackName || row.name);
    const artist = trim(row.artistName);
    const published = Date.parse(row.releaseDate) || 0;
    if (!validId(id) || !title || !artist || published > Date.now()) return null;
    const genre = row.primaryGenreName || row.genres?.find(item => item.name !== 'Music')?.name;
    const artistPage = releasedPage(row.artistViewUrl || row.artistUrl);
    const artistId = row.artistId || (artistPage ? new URL(artistPage).pathname.split('/').pop() : '');
    return {id:'apple:' + id, title, artist, artistId, album:trim(row.collectionName),
      genre:trim(genre), duration:Math.floor((Number(row.trackTimeMillis) || 0) / 1000),
      year:yearFrom(row.releaseDate), published, rank, releaseCountry:country, source:'Apple Music',
      page:releasedPage(row.trackViewUrl || row.url)};
  }

  function album(row, country) {
    const id = row.collectionId ?? row.id;
    const title = trim(row.collectionName || row.name);
    return validId(id) && title ? {id:'apple:' + id, title, country,
      year:yearFrom(row.releaseDate), artist:artistRecord(row.artistId, trim(row.artistName), country)} : null;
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
    return {id:row.id?.attributes?.['im:id'], name:row['im:name']?.label, artistName:row['im:artist']?.label,
      artistUrl:row['im:artist']?.attributes?.href,
      collectionName:row['im:collection']?.['im:name']?.label, releaseDate:row['im:releaseDate']?.label,
      primaryGenreName:row.category?.attributes?.term, url:row.id?.label};
  }

  async function chart(country, signal, genre) {
    const genreId = genreIds[genre?.name];
    const response = await json('/api/release-chart', {country, genre:genreId}, signal);
    const rows = Array.isArray(response.feed?.entry) ? response.feed.entry.map(genreChartSong) : response.feed?.results;
    if (!Array.isArray(rows)) throw Error('The release chart returned no data.');
    return uniqueSongs(rows.map((row,index) => song(row, country, index + 1)).filter(Boolean)
      .filter(item => !alternateRecording(item)).map(item => ({...item, chartGenre:genreId})));
  }

  function searchScore(track, query) {
    const direct = score({title:track.title, artist:track.artist}, query);
    const album = norm(track.album);
    if (album && album === norm(query)) return Math.max(direct + 20, 125);
    if (direct) return direct;
    return album && score({title:album, artist:track.artist}, query) === 108 ? 60 : 0;
  }

  async function store(path, parameters, signal) {
    const response = await json('/api/release-' + path, parameters, signal);
    if (!Array.isArray(response.results)) throw Error('The release catalog did not respond.');
    return response.results;
  }

  async function search(q, country, signal) {
    const rows = await store('search', {q, country, kind:'songs'}, signal);
    return uniqueSongs(rows.filter(row => row.kind === 'song').map(row => song(row, country)).filter(Boolean)
      .filter(item => editionTerms.test(q) || !alternateRecording(item)));
  }

  async function artists(q, country, signal) {
    const rows = await store('search', {q, country, kind:'artists'}, signal);
    return rows.filter(row => row.wrapperType === 'artist').map(row => artistRecord(row.artistId, trim(row.artistName), country))
      .filter(Boolean).filter(artist => score(artist, q)).sort((first, second) => score(second, q) - score(first, q));
  }

  function artistOf(track) {
    return track?.source === 'Apple Music' ? artistRecord(track.artistId, track.artist, track.releaseCountry) : null;
  }

  async function collection(entry, kind, artistPage, signal) {
    const rows = await store('lookup', {id:entry.id.slice(6), kind, country:entry.country}, signal);
    const profile = artistPage ? rows.find(row => row.wrapperType === 'artist' && 'apple:' + row.artistId === entry.id) : null;
    const creditedName = trim(profile?.artistName);
    if (kind === 'albums') return {items:rows.filter(row => row.wrapperType === 'collection' && row.collectionType === 'Album')
      .map(row => album(row, entry.country)).filter(Boolean).filter(item => !alternateTitle(item.title)), more:false, creditedName};
    const recordings = rows.filter(row => row.kind === 'song').map(row => song(row, entry.country)).filter(Boolean);
    return {items:artistPage ? uniqueSongs(recordings.filter(item => !alternateRecording(item))) : recordings, more:false, creditedName};
  }

  function sameRecording(release, audio) {
    if (audio.source === 'Wikimedia Commons' || audio.source === 'Live Music Archive') return false;
    const title = norm(release.title);
    const performer = norm(release.artist);
    if (!title || !performer || norm(audio.title) !== title || alternateRecording(audio)) return false;
    if (release.duration && (!audio.duration || Math.abs(release.duration - audio.duration) > Math.max(4, release.duration * .025))) return false;
    const credit = norm(audio.artist);
    return audio.source === 'Audius' ?
      audio.verifiedUploader && norm(audio.uploader) === performer && (!credit || credit === performer) :
      Boolean(audio.licenseUrl) && credit === performer;
  }

  function preferredRecording(release, candidates) {
    const album = norm(release.album);
    return candidates.find(item => album && norm(item.album) === album) || candidates[0];
  }

  function withAudio(official, audio) {
    const key = (title, artist) => norm(title) + '|' + norm(artist);
    const byCredit = new Map();
    for (const track of audio) {
      const recording = key(track.title, track.artist || (track.verifiedUploader ? track.uploader : ''));
      if (!byCredit.has(recording)) byCredit.set(recording, []);
      byCredit.get(recording).push(track);
    }
    const duplicates = new Set();
    const merged = official.map(release => {
      const credit = key(release.title, release.artist);
      const matches = (byCredit.get(credit) || []).filter(track => sameRecording(release, track));
      for (const track of matches) duplicates.add(track.id);
      const match = preferredRecording(release, matches);
      return match ? {...release, audio:{...match, artist:release.artist}} : release;
    });
    return merged.concat(catalog.merge(audio.filter(track => !duplicates.has(track.id))));
  }

  async function findAudio(track, signal) {
    if (audioMatches.has(track.id)) return audioMatches.get(track.id);
    const checked = await Promise.allSettled([
      catalog.audius('search', track.artist + ' ' + track.title, null, '', 0, signal),
      catalog.archive(track.artist, null, '', 0, signal)
    ]);
    const feeds = checked.filter(item => item.status === 'fulfilled');
    if (signal.aborted || !feeds.length) throw Error('Couldn’t check the audio catalogs.');
    const candidates = feeds.flatMap(feed => feed.value.items).filter(item => sameRecording(track, item));
    const audio = preferredRecording(track, candidates);
    if (!audio) return null;
    const found = {...audio, artist:track.artist};
    audioMatches.set(track.id, found);
    return found;
  }

  window.ZukiReleases = {storefronts, chart, search, artists, artistOf, collection, findAudio, withAudio, genreMatch, searchScore};
})();
