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
    return address && new URL(address).hostname === 'music.apple.com' ? address : '';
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
    return {id:'apple:' + id, title, artist, artistId:row.artistId, album:trim(row.collectionName),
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
    return kind === 'albums' ? rows.map(row => album(row, country)).filter(Boolean).filter(item => !alternateTitle(item.title)) :
      uniqueSongs(rows.map((row,index) => song(row, country, index + 1)).filter(Boolean)
        .filter(item => !alternateRecording(item)).map(item => ({...item, chartGenre:genreId})));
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

  async function findAudio(track, signal) {
    if (audioMatches.has(track.id)) return audioMatches.get(track.id);
    const checked = await Promise.allSettled([
      catalog.audius('search', track.artist + ' ' + track.title, null, '', 0, signal),
      catalog.archive(track.artist, null, '', 0, signal)
    ]);
    const feeds = checked.filter(item => item.status === 'fulfilled');
    if (signal.aborted || !feeds.length) throw Error('Couldn’t check the audio catalogs.');
    const candidates = feeds.flatMap(feed => feed.value.items).filter(item => sameRecording(track, item));
    const audio = candidates.find(item => track.album && norm(item.album) === norm(track.album)) || candidates[0];
    if (!audio) return null;
    const found = {...audio, artist:track.artist};
    audioMatches.set(track.id, found);
    return found;
  }

  async function matchSearch(query, country, genre, era, items, signal) {
    const key = norm(query);
    const recordings = await search(query, country, signal);
    const eligible = recordings.filter(item => genreMatch(item, genre) && catalog.inEra(item, era));
    const named = eligible.find(item => key === norm(item.title + ' ' + item.artist) || key === norm(item.artist + ' ' + item.title));
    const release = named || (!items.length && eligible.find(item => key === norm(item.title)));
    if (!release) return null;
    const local = items.find(item => sameRecording(release, item));
    return local ? {...local, artist:release.artist} : findAudio(release, signal);
  }

  window.ZukiReleases = {storefronts, chart, search, artists, artistOf, collection, findAudio, matchSearch, genreMatch, searchScore};
})();
