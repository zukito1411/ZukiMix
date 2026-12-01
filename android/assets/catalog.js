(function () {
  'use strict';

  const genres = [
    {name:'All genres'}, {name:'Pop', audius:'Pop', radio:'pop'}, {name:'Rock', audius:'Rock', radio:'rock'},
    {name:'Hip-hop', audius:'Hip-Hop/Rap', radio:'hip hop'}, {name:'Electronic', audius:'Electronic', radio:'electronic'},
    {name:'R&B', audius:'R&B/Soul', radio:'soul'}, {name:'Jazz', audius:'Jazz', radio:'jazz'},
    {name:'Country', audius:'Country', radio:'country'}, {name:'Classical', audius:'Classical', radio:'classical'},
    {name:'Metal', audius:'Metal', radio:'metal'}, {name:'Folk', audius:'Folk', radio:'folk'},
    {name:'Latin', audius:'Latin', radio:'latin'}, {name:'Blues', audius:'Blues', radio:'blues'},
    {name:'Reggae', audius:'Reggae', radio:'reggae'}, {name:'OPM', radio:'opm'}, {name:'Soundtracks', radio:'soundtrack'}
  ];
  const decades = Array.from({length:13}, (_, index) => 2020 - index * 10);
  const radioGenres = [...genres, {name:'Top 40', radio:'top 40'}];
  const trim = (value, length = 180) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, length) : '';
  const norm = value => trim(value).toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const list = value => Array.isArray(value) ? value : [];
  const audiusId = value => typeof value === 'string' && /^[a-z0-9]{3,30}$/i.test(value);
  const yearFrom = value => Number((String(value || '').match(/\b(?:18|19|20)\d{2}\b/) || [0])[0]);
  const inEra = (item, era) => !era || item.year >= Number(era) && item.year < Number(era) + 10;
  const genreMatch = (item, genre) => !genre?.radio || [genre.name, genre.audius, genre.radio].some(term =>
    term && (' ' + norm(item.genre) + ' ').includes(' ' + norm(term) + ' '));
  const editionTerms = /\b(?:remix(?:ed)?|karaoke|cover(?: version)?|tribute(?: version)?|bootleg|sped up|slowed(?: down)?|nightcore|reverb|8d audio|instrumental version|live at|live from|live version|live recording|demo version|acoustic version|radio edit)\b/i;

  function alternateTitle(title) {
    return title.split(/[([–—]|\s[-/]\s/).slice(1).some(part => editionTerms.test(part) || /^live[)\]]?$/i.test(part.trim())) ||
      /\b(?:remix|karaoke|cover version|bootleg|tribute version|sped up|slowed(?: down)?|nightcore|reverb|8d audio|instrumental version)$/.test(norm(title));
  }

  const alternateRecording = track => track.alternate || alternateTitle(track.title) ||
    /\b(?:karaoke|tribute to|as made famous by|in the style of|lullaby renditions|vsq performs|cover versions)\b/.test(norm(track.album + ' ' + track.artist));

  function https(value) {
    try {
      const url = new URL(value);
      if (url.protocol !== 'https:' || url.username || url.password || !/\.[a-z]{2,63}$/i.test(url.hostname) ||
          /\.(?:local|internal|localhost)$/i.test(url.hostname)) return '';
      return url.href;
    } catch (_) { return ''; }
  }

  async function json(path, parameters, signal) {
    const url = new URL(path, location.origin);
    if (parameters) Object.entries(parameters).forEach(([key, value]) => {
      if (value !== undefined && value !== '' && value !== null) url.searchParams.set(key, String(value));
    });
    const response = await fetch(url, {signal, credentials:'omit'});
    if (!response.ok) throw Error('The source is temporarily unavailable.');
    return response.json();
  }

  async function audiusRows(path, parameters, signal) {
    const {data} = await json(path, parameters, signal);
    if (!Array.isArray(data)) throw Error('Audius returned an invalid catalog.');
    return data;
  }

  function normalizeArtist(user) {
    if (!user || !audiusId(user.id) || user.is_deactivated || user.is_available === false) return null;
    const title = trim(user.name) || trim(user.handle);
    return title ? {id:user.id, title, handle:trim(user.handle, 70),
      cover:https(user.profile_picture?.['480x480'] || user.profile_picture?.['150x150'])} : null;
  }

  function normalizeRelease(release) {
    if (!release || !audiusId(release.id) || release.is_album !== true || release.is_private || release.is_delete ||
        release.is_scheduled_release || release.is_stream_gated || release.access?.stream === false || !release.track_count) return null;
    const title = trim(release.playlist_name);
    const artist = normalizeArtist(release.user);
    return title ? {id:release.id, title, artist, year:yearFrom(release.release_date || release.created_at),
      cover:https(release.artwork?.['480x480'] || release.artwork?.['150x150'])} : null;
  }

  function normalizeAudius(track) {
    if (!track || !audiusId(track.id) || track.is_stream_gated || track.is_streamable !== true ||
        track.access?.stream === false || track.is_unlisted || track.is_delete || track.is_available === false ||
        track.is_scheduled_release || /^(?:spoken word|podcasts?|audiobook)$/i.test(track.genre || '')) return null;
    const title = trim(track.title);
    const duration = Number(track.duration);
    if (!title || !Number.isFinite(duration) || duration <= 0) return null;
    const creator = normalizeArtist(track.user);
    const uploader = creator?.title || trim(track.user?.name || track.user?.handle);
    const credits = list(track.artists).map(credit => trim(typeof credit === 'string' ? credit : credit?.name)).filter(Boolean);
    const artist = credits.length ? [...new Set(credits)].join(', ') : '';
    const published = Date.parse(track.release_date || track.created_at) || 0;
    if (published > Date.now()) return null;
    const permalink = typeof track.permalink === 'string' && /^\/[\w.%~-]+\/[\w.%~-]+$/.test(track.permalink) ?
      'https://audius.co' + track.permalink : '';
    return {id:'audius:' + track.id, title, artist, uploader, artistId:creator?.id, artistHandle:creator?.handle, artistCover:creator?.cover,
      verifiedUploader:track.user?.is_verified === true,
      alternate:Boolean(track.cover_original_artist || track.cover_original_song_title || track.remix_of?.tracks?.length || track.stem_of?.parent_track_id),
      album:trim(track.album_backlink?.playlist_name), genre:trim(track.genre, 100), duration:Math.floor(duration),
      year:yearFrom(track.release_date || track.created_at), published, cover:https(track.artwork?.['480x480'] || track.artwork?.['150x150']),
      source:'Audius', page:permalink, popularity:Number(track.play_count) || 0};
  }

  async function audius(view, query, genre, range, page, signal) {
    if (genre?.radio && !genre.audius) return {items:[], more:false};
    const rows = await audiusRows('/api/tracks', {view, q:query, genre:genre?.audius, range, page}, signal);
    return {items:rows.map(normalizeAudius).filter(Boolean), more:rows.length >= 32};
  }

  function artistOf(track) {
    if (track?.source !== 'Audius' || !audiusId(track.artistId)) return null;
    return {id:track.artistId, title:track.uploader || track.artist, handle:track.artistHandle, cover:track.artistCover || track.cover};
  }

  function artistLabel(track) {
    if (track.source === 'Wikimedia Commons' && !track.artist && track.attribution) return 'Credit: ' + track.attribution;
    if (track.source !== 'Audius') return track.artist;
    if (!('uploader' in track)) return track.artist ? 'Uploaded by ' + track.artist : '';
    return track.artist || (track.uploader ? 'Uploaded by ' + track.uploader : 'Artist credit unavailable');
  }

  function artistMatches(artist, query) {
    const title = score(artist, query);
    const handle = artist.handle ? score({title:artist.handle}, query) : 0;
    return Math.max(title, handle);
  }

  async function artists(query, signal) {
    const rows = await audiusRows('/api/artists', {q:query}, signal);
    const matches = rows.filter(user => user && (user.track_count !== 0 || user.album_count > 0))
      .map(normalizeArtist).filter(Boolean).filter(artist => artistMatches(artist, query));
    return matches.sort((a,b) => artistMatches(b, query) - artistMatches(a, query));
  }

  async function artistMusic(id, section, page, signal) {
    const rows = await audiusRows('/api/artist', {id, section, page}, signal);
    const albums = section === 'albums';
    return {items:rows.map(albums ? normalizeRelease : normalizeAudius).filter(Boolean), more:rows.length >= (albums ? 12 : 32)};
  }

  async function releaseTracks(release, signal) {
    const rows = await audiusRows('/api/audius-album', {id:release.id}, signal);
    return {items:rows.map(normalizeAudius).filter(Boolean).map(track => ({...track, album:release.title,
      cover:track.cover || release.cover})), more:false};
  }

  function openLicense(value) {
    const url = https(typeof value === 'string' ? value.replace(/^http:\/\//, 'https://') : '');
    if (!url) return null;
    const address = new URL(url);
    if (address.hostname !== 'creativecommons.org') return null;
    const path = address.pathname.replace(/\/(?:deed|legalcode)(?:\.[a-z-]+)?\/?$/i, '');
    const license = /^\/licenses\/(by(?:-nc)?(?:-sa|-nd)?)\/(\d\.\d)(?:\/[a-z-]+)?\/?$/.exec(path);
    if (license) return {license:'CC ' + license[1].toUpperCase() + ' ' + license[2], licenseUrl:url};
    if (/^\/publicdomain\/zero\/1\.0\/?$/.test(path)) return {license:'CC0 1.0',licenseUrl:url};
    if (/^\/publicdomain\/mark\/1\.0\/?$/.test(path)) return {license:'Public Domain Mark',licenseUrl:url};
    return null;
  }

  function commonsCredit(value) {
    if (typeof value !== 'string') return '';
    const text = document.createElement('template');
    text.innerHTML = value;
    return trim(text.content.textContent, 160);
  }

  function normalizeCommons(row) {
    const info = row?.imageinfo?.[0];
    const file = /^File:(.+)\.(ogg|oga|opus|flac|mp3|wav)$/i.exec(row?.title || '');
    if (!file || !Number.isSafeInteger(row.pageid) || row.pageid <= 0 || info?.mediatype !== 'AUDIO') return null;
    const meta = info.extmetadata || {};
    if (meta.Restrictions?.value) return null;
    const rights = openLicense(meta.LicenseUrl?.value) ||
      (meta.LicenseShortName?.value === 'Public domain' && meta.AttributionRequired?.value === 'false' ? {license:'Public domain'} : null);
    if (!rights) return null;
    const attribution = commonsCredit(meta.Attribution?.value) || commonsCredit(meta.Artist?.value);
    if (meta.AttributionRequired?.value === 'true' && !attribution) return null;
    const stream = https(info.url);
    const page = https(info.descriptionurl);
    if (!stream.startsWith('https://upload.wikimedia.org/wikipedia/commons/') ||
        !page.startsWith('https://commons.wikimedia.org/wiki/File:')) return null;
    const media = new URL(stream);
    if (!/\.(ogg|oga|opus|flac|mp3|wav)$/i.test(media.pathname)) return null;
    media.search = '';
    media.hash = '';
    const artist = trim(list(info.commonmetadata).find(item => item?.name === 'Artist')?.value?.[0]?.value, 160);
    const length = Number(list(info.metadata).find(item => item?.name === 'length')?.value);
    const duration = length > 0 && length <= 86400 ? Math.floor(length) : 0;
    const title = trim(file[1].replace(/_/g, ' '));
    return title && {id:'commons:' + row.pageid, title, artist, attribution, duration,
      stream:media.href, page, source:'Wikimedia Commons', ...rights};
  }

  async function commons(query, page, signal) {
    if (!norm(query)) return {items:[], more:false};
    const data = await json('/api/commons-audio', {q:query, page}, signal);
    if (data.error || (data.query && !Array.isArray(data.query.pages))) throw Error('Commons returned an invalid catalog.');
    const items = list(data.query?.pages).sort((a,b) => a.index - b.index).map(normalizeCommons).filter(Boolean);
    return {items, more:Number.isSafeInteger(data.continue?.gsroffset)};
  }

  const plyrId = id => Number.isSafeInteger(id) && id > 0 && id < 1e15;

  function normalizePlyr(row) {
    if (!plyrId(row?.id) || row.visibility !== 'public' || row.gated !== false || row.unlisted || row.is_optimizing ||
        row.copyright_flagged || row.copyright_match || typeof row.r2_url !== 'string' ||
        !/^https:\/\/audio\.plyr\.fm\/audio\/[a-f0-9]{16}\.(?:mp3|m4a|wav|flac|ogg|opus)$/.test(row.r2_url)) return null;
    const title = trim(row.title);
    const artist = trim(row.artist, 160);
    const album = trim(row.album?.title);
    const duration = Math.floor(row.duration);
    const tags = list(row.tags).map(tag => trim(tag, 40)).filter(Boolean);
    const kinds = tags.map(norm);
    if (!title || !artist || !(duration > 0 && duration <= 86400) ||
        kinds.some(tag => /^(?:podcasts?|audiobooks?|spoken word|voice memos?|sound effects?|sfx|asmr)$/.test(tag))) return null;
    return {id:'plyr:' + row.id, title, artist, album, duration, genre:trim(tags.join(' / '), 110),
      year:yearFrom(row.created_at), cover:https(row.image_url || row.thumbnail_url),
      alternate:kinds.some(tag => /^(?:covers?|remixes?|karaoke|bootleg|demo)$/.test(tag)) || /(?:\(demo\)|\[demo\])$/i.test(title),
      popularity:Number(row.play_count) || 0, stream:row.r2_url, source:'plyr.fm', page:'https://plyr.fm/track/' + row.id,
      license:'Public streaming'};
  }

  async function plyr(query, genre, signal) {
    const data = await json('/api/plyr', {q:query, genre:genre?.radio}, signal);
    let rows;
    if (query) {
      if (!Array.isArray(data.results)) throw Error('plyr.fm returned an invalid search.');
      const ids = new Set(data.results.filter(row => row?.type === 'track' && plyrId(row.id) &&
        score({title:row.title, artist:row.artist_display_name || row.artist_handle}, query)).map(row => row.id));
      const tracks = await Promise.allSettled([...ids].slice(0, 12).map(id => json('/api/plyr-track', {id}, signal)
        .then(row => row?.id === id ? row : null)));
      if (tracks.length && tracks.every(result => result.status === 'rejected')) throw Error('plyr.fm tracks did not respond.');
      rows = tracks.filter(result => result.status === 'fulfilled').map(result => result.value);
    } else {
      rows = Array.isArray(data) ? data : data.tracks;
      if (!Array.isArray(rows)) throw Error('plyr.fm returned an invalid catalog.');
    }
    const items = rows.map(normalizePlyr).filter(track => track && genreMatch(track, genre));
    return {items, more:false};
  }

  function audioFiles(files) {
    const formats = ['mp3','m4a','ogg','flac','wav'];
    const chosen = new Map();
    for (const file of files) {
      const name = file?.name;
      if (typeof name !== 'string' || name.split('/').some(part => !part || part === '.' || part === '..') || file.private) continue;
      const format = formats.indexOf(name.toLowerCase().match(/\.([a-z\d]+)$/)?.[1]);
      if (format === -1) continue;
      const key = file.original || name;
      const current = chosen.get(key);
      if (!current || format < current.format || (format === current.format && !file.original)) chosen.set(key,{file,format});
    }
    return [...chosen.values()].map(({file}) => file);
  }

  function secondsFrom(value) {
    return String(value || '').split(':').reduce((seconds, part) => seconds * 60 + (Number(part) || 0), 0);
  }

  let incompetechCatalog;

  function normalizeIncompetech(row, styles) {
    const title = trim(row?.title);
    const duration = secondsFrom(row?.length);
    if (!title || !(duration > 0 && duration <= 86400) || !/^[A-Z]{2}[A-Z0-9]{3}[0-9]{7}$/.test(row.isrc || '') ||
        typeof row.filename !== 'string' || !/^[^/\\]+\.mp3$/.test(row.filename)) return null;
    const genre = styles.get(String(row.genre)) || '';
    const base = 'https://incompetech.com/music/royalty-free/';
    return {id:'incompetech:' + row.isrc, title, artist:'Kevin MacLeod', duration, genre:genre === 'Electronica' ? 'Electronic' : genre,
      year:yearFrom(row.uploaded), stream:base + 'mp3-royaltyfree/' + encodeURIComponent(row.filename),
      source:'Incompetech', page:base + 'index.html?isrc=' + row.isrc,
      license:'CC BY 4.0', licenseUrl:'https://creativecommons.org/licenses/by/4.0/'};
  }

  async function incompetech(query, genre, era, page, signal) {
    if (!incompetechCatalog) {
      const [tracks, genres] = await Promise.all([
        json('/api/incompetech', null, signal),
        json('/api/incompetech', {section:'genres'}, signal)
      ]);
      if (!Array.isArray(tracks) || !Array.isArray(genres)) throw Error('Incompetech returned an invalid catalog.');
      const styles = new Map(genres.map(row => [String(row.id), trim(row.genre)]));
      incompetechCatalog = tracks.map(row => normalizeIncompetech(row, styles)).filter(Boolean);
    }
    const offset = page * 24;
    const matching = incompetechCatalog.filter(track => inEra(track, era) && genreMatch(track, genre) && score(track, query));
    return {items:matching.slice(offset, offset + 24), more:matching.length > offset + 24};
  }

  function normalizeAlbum(data, concerts) {
    const metadata = data.metadata || {};
    const id = metadata.identifier;
    const collections = Array.isArray(metadata.collection) ? metadata.collection : [metadata.collection];
    const concert = metadata.mediatype === 'etree' && collections.includes('etree');
    if (concert !== concerts) return [];
    const source = concert ? 'Live Music Archive' : collections.includes('freemusicarchive') ? 'Free Music Archive' :
      collections.includes('netlabels') ? 'Netlabels' : collections.includes('musopen') ? 'Musopen' : '';
    const rights = concert ? {license:'Noncommercial streaming',
      licenseUrl:'https://archivesupport.zendesk.com/hc/en-us/articles/360016553532-Live-Music-Archive-etree-org'} :
      (Array.isArray(metadata.licenseurl) ? metadata.licenseurl : [metadata.licenseurl]).map(openLicense).find(Boolean);
    if (!source || !rights || !/^[a-z0-9_-][a-z0-9_.-]{0,179}$/i.test(id || '') || data.is_dark ||
        [true,'true'].includes(metadata.access_restricted_item) || (concert && [true,'true'].includes(metadata.noindex))) return [];
    const creator = trim(Array.isArray(metadata.creator) ? metadata.creator[0] : metadata.creator);
    const files = list(data.files);
    const audio = concert ? files.filter(file => file?.format === 'VBR MP3' && file.source === 'derivative' && /\.mp3$/i.test(file.name)) : files;
    const albumId = concert ? 'concert:' + id.slice(0, 100) :
      source === 'Free Music Archive' ? 'fma:' + id.slice(0, 102) : 'archive:' + id.slice(0, 100);
    return audioFiles(audio).map(file => ({
      id:albumId + ':' + (file.sha1 || file.md5 || file.name).slice(0, 40),
      title:trim(file.title || file.name.split('/').pop().replace(/\.[^.]+$/, '').replace(/_/g, ' ')),
      artist:(concert ? creator : trim(file.artist || file.creator) || (source === 'Musopen' ? 'Musopen collection' : creator)) || 'Artist credit unavailable',
      genre:trim(file.genre || list(metadata.subject).join(' / ') || metadata.subject, 110),
      album:trim(concert ? metadata.title : file.album || metadata.title), duration:secondsFrom(file.length),
      year:yearFrom(concert ? metadata.date : file.year || metadata.date),
      cover:'https://archive.org/services/img/' + encodeURIComponent(id),
      source, page:'https://archive.org/details/' + encodeURIComponent(id),
      stream:'https://archive.org/download/' + id + '/' + file.name.split('/').map(encodeURIComponent).join('/'), ...rights
    })).filter(track => track.title);
  }

  async function archive(query, genre, era, page, signal, concerts = false) {
    const data = await json(concerts ? '/api/concerts' : '/api/albums', {q:query, genre:genre?.radio, era, page}, signal);
    if (!Array.isArray(data.response?.docs)) throw Error('The archive returned an invalid catalog.');
    const ids = data.response.docs.map(row => row.identifier).filter(id => /^[a-z0-9_-][a-z0-9_.-]{0,179}$/i.test(id));
    const releases = await Promise.allSettled(ids.map(id => json('/api/album', {id}, signal).then(item => normalizeAlbum(item, concerts))));
    if (releases.length && releases.every(result => result.status === 'rejected')) throw Error('The archive did not respond.');
    const items = releases.flatMap(result => result.status === 'fulfilled' ? (query ? result.value : result.value.slice(0, 14)) : [])
      .filter(item => inEra(item, era) && genreMatch(item, genre));
    return {items, more:Number(data.response.numFound) > (page + 1) * 6};
  }

  async function stations(query, genre, era, page, signal) {
    const tag = era ? String(era).slice(2) + 's' : genre?.radio || (query ? '' : 'music');
    const rows = await json('/api/stations', {q:query, tag, page}, signal);
    if (!Array.isArray(rows)) throw Error('The radio directory returned an invalid catalog.');
    const items = rows.filter(row => row && /^[a-f0-9-]{36}$/.test(row.stationuuid || '') && row.lastcheckok &&
      /^(?:mp3|aac|aac\+|ogg|opus)$/i.test(row.codec || '')).map(row => ({
      id:'radio:' + row.stationuuid, title:trim(row.name), artist:trim(row.country || row.countrycode) || 'Internet radio',
      genre:trim(row.tags, 100), duration:0, year:0, live:true, cover:https(row.favicon), source:'Radio Browser',
      page:https(row.homepage), stream:https(row.url_resolved)
    })).filter(row => row.title && row.stream && !/\.(?:m3u|pls|xspf)(?:$|[?#])/i.test(row.stream) &&
      (!era || !genre?.radio || genreMatch(row, genre)));
    return {items, more:rows.length >= 40};
  }

  function score(item, term) {
    const q = norm(term);
    if (!q) return 1;
    const title = norm(item.title);
    const artist = norm(item.artist || item.uploader);
    const album = norm(item.album);
    if (title === q) return 120;
    if (artist === q) return 110;
    if ((title + ' ' + artist === q) || (artist + ' ' + title === q)) return 108;
    if ((' ' + title + ' ').includes(' ' + q + ' ')) return 92;
    if ((' ' + artist + ' ').includes(' ' + q + ' ')) return 80;
    if (album.includes(q)) return 68;
    const words = q.split(' ');
    const combined = (title + ' ' + artist + ' ' + album).split(' ');
    return words.every(word => combined.some(part => word === part || word.length >= 4 && part.startsWith(word))) ? 55 : 0;
  }

  function merge(items) {
    const result = new Map();
    const titles = new Set();
    for (const item of items) {
      if (!item || result.has(item.id)) continue;
      const key = item.source === 'Live Music Archive' ? item.id :
        norm(item.title) + '|' + norm(item.artist || item.uploader) + '|' + (item.live ? 'live' : Math.round(item.duration / 4));
      if (titles.has(key)) continue;
      result.set(item.id, item);
      titles.add(key);
    }
    return Array.from(result.values());
  }

  window.MixCatalog = {genres, radioGenres, decades, norm, https, trim, json, yearFrom, inEra, genreMatch, score, merge, audius, archive, stations, artistLabel,
    artists, artistOf, artistMusic, releaseTracks, editionTerms, alternateTitle, alternateRecording, commons, plyr, incompetech,
    classics: () => json('/classics.json')};
})();
