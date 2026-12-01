(function () {
  'use strict';

  const catalog = window.MixCatalog;
  const {norm, trim, json, yearFrom, https, score, alternateTitle, alternateRecording, editionTerms} = catalog;
  const storefronts = ['US', 'BR', 'GB', 'NG', 'IN', 'JP', 'AU', 'MX', 'DE', 'EG', 'KR', 'PH', 'ID', 'ZA'];
  const searchPageSize = 7;
  const artistPageSize = 2;
  const chartSize = 50;
  const recentReleaseWindow = 90 * 86400000;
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

  function releaseArtwork(value) {
    const address = https(value);
    return address && new URL(address).hostname.endsWith('.mzstatic.com') ? address : '';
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
      page:releasedPage(row.trackViewUrl || row.url), cover:releaseArtwork(row.artworkUrl100)};
  }

  function album(row, country) {
    const id = row.collectionId ?? row.id;
    const title = trim(row.collectionName || row.name);
    return validId(id) && title ? {id:'apple:' + id, title, country,
      year:yearFrom(row.releaseDate), cover:releaseArtwork(row.artworkUrl100),
      artist:artistRecord(row.artistId, trim(row.artistName), country)} : null;
  }

  const songKey = item => norm(item.title) + '|' + norm(item.artist);

  function uniqueSongs(items) {
    const keys = new Set();
    const ids = new Set();
    return items.filter(item => {
      const key = songKey(item);
      if (keys.has(key) || ids.has(item.id)) return false;
      keys.add(key);
      ids.add(item.id);
      return true;
    });
  }

  function genreChartSong(row) {
    return {id:row.id?.attributes?.['im:id'], name:row['im:name']?.label, artistName:row['im:artist']?.label,
      artistUrl:row['im:artist']?.attributes?.href,
      collectionName:row['im:collection']?.['im:name']?.label, releaseDate:row['im:releaseDate']?.label,
      primaryGenreName:row.category?.attributes?.term, url:row.id?.label,
      artworkUrl100:Array.isArray(row['im:image']) ? row['im:image'].slice(-1)[0]?.label : undefined};
  }

  async function storefrontResults(countries, load) {
    const results = await Promise.allSettled(countries.map(load));
    const available = results.filter(result => result.status === 'fulfilled');
    if (countries.length && !available.length) throw Error('The music catalog did not respond.');
    return available.map(result => result.value);
  }

  async function storefrontChart(country, genreId, signal) {
    const response = await json('/api/release-chart', {country, genre:genreId}, signal);
    const entries = response.feed?.entry;
    const rows = Array.isArray(entries) ? entries.map(genreChartSong) : response.feed?.results ?? (entries ? [genreChartSong(entries)] : null);
    if (!Array.isArray(rows)) throw Error('The release chart returned no data.');
    return uniqueSongs(rows.map((row,index) => song(row, country, index + 1)).filter(Boolean)
      .filter(item => !alternateRecording(item)).map(item => ({...item, chartGenre:genreId})));
  }

  async function chart(signal, genre) {
    const genreId = genreIds[genre?.name];
    const feeds = await storefrontResults(storefronts, country => storefrontChart(country, genreId, signal));
    const totals = new Map();
    const keysById = new Map();
    for (const feed of feeds) {
      for (const track of feed) {
        if (!genreMatch(track, genre)) continue;
        const key = keysById.get(track.id) || songKey(track);
        keysById.set(track.id, key);
        const entry = totals.get(key) || {track, points:0};
        entry.points += Math.max(1, chartSize + 1 - track.rank);
        if (track.rank < entry.track.rank) entry.track = track;
        totals.set(key, entry);
      }
    }
    const ranked = [...totals.values()].sort((a,b) => b.points - a.points || a.track.rank - b.track.rank);
    return {items:ranked.slice(0, chartSize).map(({track}, index) => ({...track, rank:index + 1})),
      newReleases:recentReleases(ranked.map(({track}) => track))};
  }

  function recentReleases(tracks) {
    const cutoff = Date.now() - recentReleaseWindow;
    return tracks.filter(track => track.published >= cutoff).sort((a,b) => b.published - a.published).slice(0, 8);
  }

  function searchScore(track, query) {
    const direct = score({title:track.title, artist:track.artist}, query);
    const album = norm(track.album);
    const term = norm(query);
    if (album && album === term) return Math.max(direct + 20, 125);
    if (direct) return direct;
    if (album && score({title:album, artist:track.artist}, query) === 108) return 60;
    return track.matchedQuery === term ? 20 : 0;
  }

  async function store(path, parameters, signal) {
    const response = await json('/api/release-' + path, parameters, signal);
    if (!Array.isArray(response.results)) throw Error('The release catalog did not respond.');
    return response.results;
  }

  async function search(q, page, signal) {
    const start = page * searchPageSize;
    const countries = storefronts.slice(start, start + searchPageSize);
    const feeds = await storefrontResults(countries, async country => {
      const rows = await store('search', {q, country}, signal);
      const items = rows.filter(row => row.kind === 'song').map(row => song(row, country)).filter(Boolean);
      const artists = rows.filter(row => row.wrapperType === 'artist')
        .map(row => artistRecord(row.artistId, trim(row.artistName), country));
      return {items, artists:artists.concat(items.map(artistOf))};
    });
    const candidates = uniqueSongs(feeds.flatMap(feed => feed.items).filter(item => editionTerms.test(q) || !alternateRecording(item)));
    const result = {
      items:candidates.filter(item => searchScore(item, q)),
      artists:mergeArtists(feeds.flatMap(feed => feed.artists), q),
      more:start + searchPageSize < storefronts.length
    };
    if (!result.items.length && result.more && !signal.aborted) {
      const next = await search(q, page + 1, signal).catch(() => null);
      if (next) {
        result.items = next.items;
        result.artists = mergeArtists([...result.artists, ...next.artists], q);
        result.more = next.more;
      }
    }
    // Storefront results can use a translated title or performer name.
    if (!result.items.length) result.items = candidates.map(item => ({...item, matchedQuery:norm(q)}));
    return result;
  }

  function mergeArtists(artists, query) {
    const matches = new Map();
    for (const artist of artists) {
      if (artist && score(artist, query) && !matches.has(artist.id)) matches.set(artist.id, artist);
    }
    return [...matches.values()].sort((a,b) => score(b, query) - score(a, query));
  }

  function artistOf(track) {
    if (track?.source !== 'Apple Music') return null;
    const artist = artistRecord(track.artistId, track.artist, track.releaseCountry);
    return artist && {...artist, cover:track.cover};
  }

  async function collection(entry, kind, artistPage, page, signal) {
    const originatingStore = storefronts.includes(entry.country) ? entry.country : storefronts[0];
    const countries = [originatingStore, ...storefronts.filter(country => country !== originatingStore)];
    const start = page * artistPageSize;
    const lookup = artistPage ? countries.slice(start, start + artistPageSize) : [originatingStore];
    const feeds = await storefrontResults(lookup, async country => {
      const rows = await store('lookup', {id:entry.id.slice(6), kind, country}, signal);
      return {rows, country};
    });
    const profile = artistPage ? feeds.flatMap(feed => feed.rows)
      .find(row => row.wrapperType === 'artist' && 'apple:' + row.artistId === entry.id) : null;
    const creditedName = trim(profile?.artistName);
    const more = artistPage && start + artistPageSize < countries.length;
    if (kind === 'albums') return {items:feeds.flatMap(({rows, country}) => rows
      .filter(row => row.wrapperType === 'collection' && row.collectionType === 'Album')
      .map(row => album(row, country))).filter(Boolean).filter(item => !alternateTitle(item.title)), more, creditedName};
    const recordings = feeds.flatMap(({rows, country}) => rows.filter(row => row.kind === 'song')
      .map(row => song(row, country))).filter(Boolean);
    return {items:artistPage ? uniqueSongs(recordings.filter(item => !alternateRecording(item))) : recordings, more, creditedName};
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
    const merged = uniqueSongs(official).map(release => {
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
    const lookups = [
      catalog.audius('search', track.artist + ' ' + track.title, null, '', 0, signal),
      catalog.archive(track.artist, null, '', 0, signal)
    ];
    if (norm(track.artist) === 'kevin macleod') {
      lookups.push(catalog.incompetech(track.title, null, '', 0, signal));
    }
    const checked = await Promise.allSettled(lookups);
    const feeds = checked.filter(item => item.status === 'fulfilled');
    if (signal.aborted || !feeds.length) throw Error('Couldn’t check the audio catalogs.');
    const candidates = feeds.flatMap(feed => feed.value.items).filter(item => sameRecording(track, item));
    const audio = preferredRecording(track, candidates);
    if (!audio) return null;
    const found = {...audio, artist:track.artist};
    audioMatches.set(track.id, found);
    return found;
  }

  window.ZukiReleases = {chart, recentReleases, search, mergeArtists, artistOf, collection, findAudio, withAudio, genreMatch, searchScore};
})();
