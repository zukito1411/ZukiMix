(function () {
  'use strict';

  const genres = [
    {name:'All genres'}, {name:'Pop', audius:'Pop', radio:'pop'}, {name:'Rock', audius:'Rock', radio:'rock'},
    {name:'Hip-hop', audius:'Hip-Hop/Rap', radio:'hip hop'}, {name:'Electronic', audius:'Electronic', radio:'electronic'},
    {name:'R&B', audius:'R&B/Soul', radio:'soul'}, {name:'Jazz', audius:'Jazz', radio:'jazz'},
    {name:'Country', audius:'Country', radio:'country'}, {name:'Classical', audius:'Classical', radio:'classical'},
    {name:'Metal', audius:'Metal', radio:'metal'}, {name:'Folk', audius:'Folk', radio:'folk'},
    {name:'Latin', audius:'Latin', radio:'latin'}, {name:'Blues', audius:'Blues', radio:'blues'},
    {name:'Reggae', audius:'Reggae', radio:'reggae'}, {name:'OPM', radio:'opm'}
  ];
  const decades = Array.from({length:13}, (_, index) => 2020 - index * 10);
  const radioGenres = [...genres, {name:'Top 40', radio:'top 40'}];
  const trim = (value, length = 180) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, length) : '';
  const norm = value => trim(value).toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const list = value => Array.isArray(value) ? value : [];
  const yearFrom = value => Number((String(value || '').match(/\b(?:18|19|20)\d{2}\b/) || [0])[0]);
  const inEra = (item, era) => !era || item.year >= Number(era) && item.year < Number(era) + 10;
  const genreMatch = (item, genre) => !genre?.radio || [genre.name, genre.audius, genre.radio].some(term =>
    term && (' ' + norm(item.genre) + ' ').includes(' ' + norm(term) + ' '));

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

  function normalizeAudius(track) {
    if (!track || !/^[a-z0-9]{3,30}$/i.test(track.id || '') || track.is_stream_gated || track.is_streamable !== true ||
        track.access?.stream === false || track.is_unlisted || track.is_delete || track.is_available === false ||
        track.is_scheduled_release || /^(?:spoken word|podcasts?|audiobook)$/i.test(track.genre || '')) return null;
    const title = trim(track.title);
    const duration = Number(track.duration);
    if (!title || !Number.isFinite(duration) || duration <= 0) return null;
    const artist = trim(track.user?.name || track.user?.handle) || 'Unknown artist';
    const published = Date.parse(track.release_date || track.created_at) || 0;
    if (published > Date.now()) return null;
    const permalink = typeof track.permalink === 'string' && /^\/[\w.%~-]+\/[\w.%~-]+$/.test(track.permalink) ?
      'https://audius.co' + track.permalink : '';
    return {id:'audius:' + track.id, title, artist, genre:trim(track.genre, 100), duration:Math.floor(duration),
      year:yearFrom(track.release_date || track.created_at), published, cover:https(track.artwork?.['480x480'] || track.artwork?.['150x150']),
      source:'Audius', page:permalink, popularity:Number(track.play_count) || 0};
  }

  async function audius(view, query, genre, range, page, signal) {
    if (genre?.radio && !genre.audius) return {items:[], more:false};
    const data = await json('/api/tracks', {view, q:query, genre:genre?.audius, range, page}, signal);
    const rows = data.data;
    if (!Array.isArray(rows)) throw Error('Audius returned an invalid catalog.');
    return {items:rows.map(normalizeAudius).filter(Boolean), more:rows.length >= 32};
  }

  function openLicense(value) {
    const url = https(typeof value === 'string' ? value.replace(/^http:\/\//, 'https://') : '');
    if (!url) return null;
    const address = new URL(url);
    const license = /^\/licenses\/(by(?:-sa)?)\/(\d\.\d)(?:\/[a-z-]+)?\/?$/.exec(address.pathname);
    if (address.hostname !== 'creativecommons.org' || !license) return null;
    return {license:'CC ' + license[1].toUpperCase() + ' ' + license[2], licenseUrl:url};
  }

  function normalizeAlbum(data) {
    const metadata = data.metadata || {};
    const id = metadata.identifier;
    const rights = openLicense(metadata.licenseurl);
    if (!rights || !/^[a-z0-9_-][a-z0-9_.-]{0,179}$/i.test(id || '') || data.is_dark || metadata.access_restricted_item === 'true') return [];
    const creator = trim(Array.isArray(metadata.creator) ? metadata.creator[0] : metadata.creator);
    return list(data.files).filter(file => {
      const name = file && file.name;
      return typeof name === 'string' && name.toLowerCase().endsWith('.mp3') && !name.split('/').includes('..') &&
        !file.private && !file.original?.toLowerCase().endsWith('.mp3');
    }).map(file => ({
      id:'fma:' + id.slice(0, 102) + ':' + (file.sha1 || file.md5 || file.name).slice(0, 40),
      title:trim(file.title || file.name.replace(/\.mp3$/i, '').replace(/_/g, ' ')),
      artist:trim(file.creator || file.artist) || creator || 'Unknown artist',
      genre:trim(file.genre || list(metadata.subject).join(' / ') || metadata.subject, 110),
      album:trim(file.album || metadata.title), duration:Number(file.length) || 0, year:yearFrom(file.year || metadata.date),
      cover:'https://archive.org/services/img/' + encodeURIComponent(id),
      source:'Free Music Archive', page:'https://archive.org/details/' + encodeURIComponent(id),
      stream:'https://archive.org/download/' + id + '/' + file.name.split('/').map(encodeURIComponent).join('/'), ...rights
    })).filter(track => track.title);
  }

  async function archive(query, genre, era, page, signal) {
    const data = await json('/api/albums', {q:query, genre:genre?.radio, era, page}, signal);
    if (!Array.isArray(data.response?.docs)) throw Error('The archive returned an invalid catalog.');
    const ids = data.response.docs.map(row => row.identifier).filter(id => /^[a-z0-9_-][a-z0-9_.-]{0,179}$/i.test(id));
    const releases = await Promise.allSettled(ids.map(id => json('/api/album', {id}, signal).then(normalizeAlbum)));
    if (releases.length && releases.every(result => result.status === 'rejected')) throw Error('The archive did not respond.');
    const items = releases.flatMap(result => result.status === 'fulfilled' ? result.value.slice(0, 14) : [])
      .filter(item => inEra(item, era) && genreMatch(item, genre));
    return {items, more:Number(data.response.numFound) > (page + 1) * 6};
  }

  async function stations(query, genre, era, page, signal) {
    const tag = era ? String(era).slice(2) + 's' : genre?.radio || (query ? '' : 'music');
    const rows = await json('/api/stations', {q:query, tag, page}, signal);
    if (!Array.isArray(rows)) throw Error('The radio directory returned an invalid catalog.');
    const items = rows.filter(row => row && /^[a-f0-9-]{36}$/.test(row.stationuuid || '') && row.lastcheckok &&
      !row.hls && /^(?:mp3|aac|aac\+|ogg|opus)$/i.test(row.codec || '')).map(row => ({
      id:'radio:' + row.stationuuid, title:trim(row.name), artist:trim(row.country || row.countrycode) || 'Internet radio',
      genre:trim(row.tags, 100), duration:0, year:0, live:true, cover:https(row.favicon), source:'Radio Browser',
      page:https(row.homepage), stream:https(row.url_resolved)
    })).filter(row => row.title && row.stream && !/\.(?:m3u8?|pls|xspf)(?:$|\?)/i.test(row.stream) &&
      (!era || !genre?.radio || genreMatch(row, genre)));
    return {items, more:rows.length >= 40};
  }

  function score(item, term) {
    const q = norm(term);
    if (!q) return 1;
    const title = norm(item.title);
    const artist = norm(item.artist);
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
      const key = norm(item.title) + '|' + norm(item.artist) + '|' + (item.live ? 'live' : Math.round(item.duration / 4));
      if (titles.has(key)) continue;
      result.set(item.id, item);
      titles.add(key);
    }
    return Array.from(result.values());
  }

  window.MixCatalog = {genres, radioGenres, decades, norm, https, inEra, genreMatch, score, merge, audius, archive, stations,
    classics: () => json('/classics.json')};
})();
