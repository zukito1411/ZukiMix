(function () {
  'use strict';

  const catalog = window.MixCatalog;
  const releases = window.ZukiReleases;
  const $ = id => document.getElementById(id);
  const limit = 24;
  const homeSectionSize = 8;
  const icons = {
    home:'<path d="m3 11 9-7 9 7v8a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    search:'<circle cx="10.6" cy="10.6" r="6.5"/><path d="m16 16 4 4"/>',
    radio:'<path d="M7 6a8 8 0 0 0 0 12m10-12a8 8 0 0 1 0 12M9 9a4 4 0 0 0 0 6m6-6a4 4 0 0 1 0 6"/><circle cx="12" cy="12" r="1" fill="currentColor" stroke="none"/>',
    library:'<path d="M4 5v14m5-14v14m5-13 5 13"/>',
    play:'<path fill="currentColor" stroke="none" d="M8 4.8v14.4a.8.8 0 0 0 1.2.7l10.5-7.2a.8.8 0 0 0 0-1.4L9.2 4.1a.8.8 0 0 0-1.2.7Z"/>',
    pause:'<path d="M9 5v14m6-14v14" stroke-width="3.2"/>',
    next:'<path d="M18 5v14"/><path fill="currentColor" stroke="none" d="M6 5v14l10-7z"/>',
    previous:'<path d="M6 5v14"/><path fill="currentColor" stroke="none" d="M18 5v14L8 12z"/>',
    heart:'<path d="M12 20S3.5 14.5 3.5 9a4.5 4.5 0 0 1 8.5-2 4.5 4.5 0 0 1 8.5 2c0 5.5-8.5 11-8.5 11Z"/>',
    more:'<path d="M5 12h.01m7 0h.01m7 0h.01" stroke-width="3.5"/>',
    music:'<path d="M10 17V6l9-2v11"/><ellipse cx="7" cy="17" rx="3" ry="2"/><ellipse cx="16" cy="15" rx="3" ry="2"/>',
    artist:'<circle cx="12" cy="8" r="3.5"/><path d="M4.5 20v-1.5a4 4 0 0 1 4-4h7a4 4 0 0 1 4 4V20"/>',
    shuffle:'<path d="M3 7h2c5 0 7 10 12 10h4m-3-3 3 3-3 3M3 17h2c2 0 3-2 4-3m4-4c1-2 3-3 4-3h4m-3-3 3 3-3 3"/>',
    repeat:'<path d="M20 8H7a4 4 0 0 0-4 4m14-7 3 3-3 3M4 16h13a4 4 0 0 0 4-4m-14 7-3-3 3-3"/>',
    queue:'<path d="M3 6h18M3 11h13M3 16h8"/><path fill="currentColor" stroke="none" d="M15 14v7l6-3.5z"/>',
    down:'<path d="m6 9 6 6 6-6"/>',
    close:'<path d="m6 6 12 12M18 6 6 18"/>',
    add:'<path d="M12 5v14M5 12h14"/>',
    back:'<path d="m13 5-7 7 7 7m-7-7h14"/>',
    settings:'<path d="M5 5v14m7-14v14m7-14v14"/><path class="settings-knob" d="M3 9h4m3 6h4m3-7h4" stroke-width="3.5"/>'
  };
  const icon = name => '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    (icons[name] || '') + '</svg>';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, symbol => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[symbol]);
  const state = {tab:'discover', genre:0, searchGenre:0, searchEra:'', radioGenre:0, radioEra:'',
    query:'', playableOnly:false, stationSearch:'', libraryView:'saved', playlistId:''};
  const presets = [['off','Off'], ['flat','Flat'], ['pop','Pop'], ['rock','Rock'], ['hiphop','Hip-hop'], ['jazz','Jazz'],
    ['classical','Classical'], ['bass','Bass boost']];
  const tabs = [['discover','Discover','home'], ['search','Search','search'], ['radio','Radio','radio'], ['library','Library','library']];
  const items = new Map();
  const artists = new Map();
  const albums = new Map();
  const details = [];
  let media = {status:'idle', queue:[]};
  let device;
  let port;
  let searchTimer;
  let noticeTimer;
  let request;
  let collectionsRequest;
  let audioRequest;
  let view;
  let browseScroll = 0;
  let scrubbing = false;
  let playerTrackId;
  let playerQueueKey;
  let showQueue = false;
  let libraryShow = limit;

  function load(key, fallback) {
    try {
      const value = JSON.parse(localStorage.getItem('zukimix-' + key));
      return value ?? fallback;
    } catch (_) { return fallback; }
  }
  function save(key, value) {
    try { localStorage.setItem('zukimix-' + key, JSON.stringify(value)); } catch (_) {}
  }
  let liked = load('liked', []);
  let favoriteArtists = load('favorite-artists', []);
  let recent = load('recent', []);
  let playlists = load('playlists', []);
  const cache = load('audio-catalog', {});
  const classics = catalog.classics().catch(() => []);
  const releasedTrack = track => track.source === 'Apple Music';
  const artistOf = track => releases.artistOf(track) || catalog.artistOf(track);
  const nativeTrack = track => releasedTrack(track) ? track.audio : track;
  const canQueue = track => !track.live && Boolean(nativeTrack(track));
  const toast = message => {
    clearTimeout(noticeTimer);
    const output = $('toast');
    output.textContent = message;
    output.hidden = false;
    noticeTimer = setTimeout(() => { output.hidden = true; }, 3500);
  };

  function send(action, fields) {
    if (!port) {
      toast('Open the Android app to play music.');
      return false;
    }
    port.postMessage(JSON.stringify({action, ...fields}));
    return true;
  }

  window.addEventListener('message', event => {
    if (event.source !== null || event.data !== 'zukimix' || event.ports.length !== 1) return;
    if (port) port.close();
    port = event.ports[0];
    port.onmessage = message => {
      let payload;
      try { payload = JSON.parse(message.data); } catch (_) { return; }
      if (payload.device) {
        device = payload.device;
        updateSettings();
        return;
      }
      const before = media;
      media = payload;
      const playing = media.track;
      if (playing && media.status === 'playing' && recent[0]?.id !== playing.id) {
        recent = [playing, ...recent.filter(track => track.id !== playing.id)].slice(0, 60);
        save('recent', recent);
        if (state.tab === 'library' && state.libraryView === 'recent') renderList();
      }
      renderMini(before);
      renderPlayer();
      updateSettings();
      if (before.track?.id !== playing?.id || before.wantPlay !== media.wantPlay) activeRows();
    };
  });

  function format(seconds) {
    const time = Math.max(0, Math.floor(Number(seconds) || 0));
    const hours = Math.floor(time / 3600);
    const minutes = Math.floor(time / 60) % 60;
    const double = value => String(value).padStart(2, '0');
    return (hours ? hours + ':' + double(minutes) : minutes) + ':' + double(time % 60);
  }

  function action(label, key, value, className = 'button', visual = '') {
    return '<button type="button" class="' + className + '" data-action="' + key + '"' +
      (value === undefined ? '' : ' data-value="' + esc(value) + '"') + '>' + visual + esc(label) + '</button>';
  }
  function iconButton(name, label, key, value, className = 'icon-button') {
    return '<button type="button" class="' + className + '" aria-label="' + esc(label) + '" data-action="' + key + '"' +
      (value === undefined ? '' : ' data-value="' + esc(value) + '"') + '>' + icon(name) + '</button>';
  }
  function artwork(track, eager = false, glyph = track.live ? 'radio' : 'music') {
    const source = catalog.https(track.cover);
    const shade = Array.from(track.title).reduce((sum, char) => sum + char.codePointAt(0), 0) % 4;
    return '<span class="cover tone-' + shade + '" aria-hidden="true">' + icon(glyph) +
      (source ? '<img ' + (eager ? '' : 'loading="lazy" ') + 'decoding="async" src="' + esc(source) + '" alt="">' : '') + '</span>';
  }
  function tabBar() {
    $('tabs').innerHTML = tabs.map(([key, label, glyph]) =>
      '<button type="button" data-action="tab" data-value="' + key + '"' + (state.tab === key ? ' aria-current="page"' : '') +
      '><span class="nav-icon">' + icon(glyph) + '</span><span>' + label + '</span></button>').join('');
  }
  function segments(options, selected, operation) {
    return '<div class="segments">' + options.map(([key, title]) =>
      '<button type="button" data-action="' + operation + '" data-value="' + key + '" aria-pressed="' + (key === selected) +
      '">' + title + '</button>').join('') + '</div>';
  }
  function genres(selected, radio = false) {
    return '<div class="genre-scroll" role="group" aria-label="Genres">' + (radio ? catalog.radioGenres : catalog.genres).map((genre, index) =>
      '<button type="button" class="pill" aria-pressed="' + (index === selected) + '" data-action="genre" data-value="' + index +
      '">' + esc(genre.name) + '</button>').join('') + '</div>';
  }
  function eraSelect(current, radio = false) {
    return '<label class="select">' + icon('down') + '<span class="sr-only">Decade</span><select id="era">' +
      '<option value="">All decades</option>' + catalog.decades.filter(year => !radio || year >= 1930).map(year =>
        '<option value="' + year + '"' + (String(year) === current ? ' selected' : '') + '>' + year + 's</option>').join('') + '</select></label>';
  }

  function searchBox(value, prompt) {
    return '<form id="search-form" role="search" class="search-form">' + icon('search') +
      '<input type="search" id="query" value="' + esc(value) + '" maxlength="120" autocomplete="off" autocapitalize="none" ' +
      'placeholder="' + prompt + '" aria-label="' + prompt + '"><button type="submit" class="search-submit">Search</button></form>';
  }
  function renderScreen(moveTop = false) {
    tabBar();
    const main = $('browse');
    if (state.tab === 'discover') {
      main.innerHTML = '<div class="page-head"><h1>Discover</h1></div>' +
        genres(state.genre) + '<div id="collections"></div><div id="music-list"></div>';
    } else if (state.tab === 'search') {
      main.innerHTML = '<div class="page-head"><h1>Search</h1></div>' + searchBox(state.query, 'Songs, artists, or albums') +
        genres(state.searchGenre) + '<div class="filters">' + eraSelect(state.searchEra) +
        '<button type="button" class="pill" data-action="playable-only" aria-pressed="' + state.playableOnly +
        '">Playable only</button></div><div id="collections"></div><div id="music-list"></div>';
    } else if (state.tab === 'radio') {
      main.innerHTML = '<div class="page-head"><h1>Radio</h1><p>Live stations by genre and decade</p></div>' +
        searchBox(state.stationSearch, 'Find a station') + genres(state.radioGenre, true) +
        '<div class="filters">' + eraSelect(state.radioEra, true) + '</div><div id="music-list"></div>';
    } else {
      const active = activePlaylist();
      main.innerHTML = '<div class="page-head"><h1>Your library</h1></div>' +
        segments([['saved','Liked'], ['playlists','Playlists'], ['recent','Recent']], state.libraryView, 'library-view') +
        (active ? '<div class="playlist-nav">' + action('Playlists', 'playlist-back', undefined, 'text-button', icon('back')) +
          iconButton('more', 'Manage playlist', 'playlist-manage', active.id) + '</div>' : '') +
        '<div id="music-list"></div>';
    }
    if (moveTop) window.scrollTo(0, 0);
    renderCollections();
    renderList();
  }

  function options() {
    const {tab, genre, query, searchGenre, searchEra, radioGenre, radioEra, stationSearch} = state;
    if (tab === 'radio') return {tab, genre: catalog.radioGenres[radioGenre], era:radioEra, q:stationSearch.trim()};
    if (tab === 'library') return {tab};
    if (tab === 'search') return {tab, genre:catalog.genres[searchGenre], era:searchEra, q:query.trim()};
    return {tab, genre:catalog.genres[genre], era:'', q:''};
  }

  function label() {
    if (state.tab === 'library') return activePlaylist()?.name || (state.libraryView === 'saved' ? 'Liked music' : 'Listen again');
    if (state.tab === 'radio') return state.radioEra ? state.radioEra + 's stations' : 'Live stations';
    if (state.tab === 'search') return 'Songs';
    return 'Top songs worldwide';
  }

  function localRows() {
    if (state.tab === 'library') {
      if (state.libraryView === 'playlists') return activePlaylist()?.tracks || [];
      return state.libraryView === 'saved' ? liked : recent;
    }
    const rows = view?.items || [];
    return state.tab === 'search' && state.playableOnly ? rows.filter(canQueue) : rows;
  }

  function trackRow(track, index, ranked) {
    items.set(track.id, track);
    const metadata = track.live ? [track.artist, 'Live'] : [catalog.artistLabel(track), track.album, track.year,
      releasedTrack(track) ? '' : track.source];
    return '<li class="track' + (media.track?.id && media.track.id === nativeTrack(track)?.id ? ' current' : '') + '" data-track="' + esc(track.id) + '">' +
      '<button type="button" class="track-main" data-action="track" data-value="' + esc(track.id) + '">' +
      (ranked ? '<span class="rank">' + (track.rank || index + 1) + '</span>' : '') + artwork(track) +
      '<span class="track-copy"><strong>' + esc(track.title) + '</strong><small>' + metadata.filter(Boolean).map(esc).join(' · ') + '</small></span>' +
      (!track.live && track.duration ? '<span class="length">' + format(track.duration) + '</span>' : '') +
      '</button>' + iconButton('more', 'Options for ' + track.title, 'menu', track.id) + '</li>';
  }

  function renderList() {
    const element = $('music-list');
    if (!element) return;
    if (state.tab === 'library' && state.libraryView === 'playlists' && !activePlaylist()) {
      renderPlaylists(element);
      return;
    }
    const rows = localRows();
    const shown = rows.slice(0, state.tab === 'library' ? libraryShow : view?.show || limit);
    const empty = state.tab === 'library' ? (activePlaylist() ? 'Open a song’s options to add it to this playlist.' :
      state.libraryView === 'saved' ? 'Liked tracks and stations will appear here.' : 'Your listening history will appear here.') :
      state.tab === 'search' && !state.query.trim() && !state.searchGenre && !state.searchEra ? 'Search by song, artist, or album.' :
      state.tab === 'radio' ? 'No stations match these filters.' :
      state.playableOnly && state.tab === 'search' ? 'No full streams found for these filters.' : 'No recordings match these filters.';
    const busy = Boolean(view?.busy);
    const failures = view?.failures || 0;
    const ranked = state.tab === 'discover';
    const hasMoreRows = rows.length > shown.length;
    const gettingMore = busy && !hasMoreRows;
    const canLoadMore = hasMoreRows || view?.more;
    let message = '';
    if (!shown.length) {
      message = busy ? 'Finding music…' : failures ? 'The catalog couldn’t be reached.' : empty;
    } else if (view?.saved && failures) message = 'Showing saved catalog results while some sources reconnect.';
    else if (failures) message = 'Some sources didn’t respond.';
    element.innerHTML = '<div class="section-title"><h2>' + esc(label()) + '</h2>' +
      '<div class="section-actions">' + (activePlaylist() && rows.some(canQueue) ? action('Play', 'play-all', undefined, 'text-button', icon('play')) : '') +
      (rows.filter(canQueue).length > 1 ? action('Shuffle', 'shuffle', undefined, 'text-button', icon('shuffle')) : '') + '</div></div>' +
      (message ? '<p class="state" role="status">' + esc(message) + '</p>' : '') +
      (shown.length ? '<ol class="tracks">' + shown.map((track, index) => trackRow(track, index, ranked)).join('') + '</ol>' : '') +
      (failures && !busy ? action('Retry', 'refresh', undefined, 'button wide') : '') +
      (canLoadMore ? '<button type="button" class="button wide" data-action="more"' + (gettingMore ? ' disabled' : '') + '>' +
        (gettingMore ? 'Getting more…' : 'Show more') + '</button>' : '');
  }

  function activeRows() {
    document.querySelectorAll('.track[data-track], .track-card[data-track]').forEach(row => {
      const track = items.get(row.dataset.track);
      row.classList.toggle('current', Boolean(track && media.track?.id && media.track.id === nativeTrack(track)?.id));
    });
  }

  function startView() {
    if (request) request.abort();
    if (collectionsRequest) collectionsRequest.abort();
    request = null;
    collectionsRequest = null;
    view = null;
    renderCollections();
    if (state.tab === 'library') { renderList(); return; }
    const filter = options();
    const key = JSON.stringify(filter);
    const saved = cache[key];
    view = {key, filter, items:saved?.items || [], newReleases:saved?.newReleases,
      more:Boolean(saved?.more), saved:Boolean(saved), page:0, show:limit, failures:0, busy:false};
    if (filter.tab === 'search' && !filter.q && !filter.genre.radio && !filter.era) {
      renderList();
      return;
    }
    fetchView(false);
    loadCollections(view);
  }

  async function fetchView(append) {
    const current = view;
    if (!current || current.busy) return;
    const {tab, q, genre, era} = current.filter;
    const controller = new AbortController();
    request = controller;
    const page = append ? current.page + 1 : 0;
    const saved = current.items;
    current.busy = true;
    current.failures = 0;
    renderList();
    const signal = controller.signal;
    const deadline = setTimeout(() => controller.abort(), 23000);
    const feeds = [];
    if (tab === 'radio') feeds.push(catalog.stations(q, genre, era, page, signal));
    if (!append && (tab === 'discover' || tab === 'search' && !q && !era)) {
      feeds.push(releases.chart(signal, genre).then(feed => ({...feed, more:false})));
    }
    if (tab === 'search' && q && (!append || current.releaseMore)) {
      feeds.push(releases.search(q, page, signal).then(feed => {
        const items = feed.items.filter(track => releases.genreMatch(track, genre) && catalog.inEra(track, era));
        if (view === current && request === controller) {
          current.releaseMore = feed.more;
          current.releaseArtists = releases.mergeArtists([...(append ? current.releaseArtists || [] : []), ...feed.artists], q);
          renderCollections();
          if (!append && items.length) {
            current.items = searchOrder([...items, ...saved], q);
            renderList();
          }
        }
        return {items, more:feed.more};
      }));
    }
    if (tab === 'search') {
      if (!era || Number(era) >= 2010) feeds.push(catalog.audius(q ? 'search' : 'trending', q, genre, 'allTime', page, signal));
      if (!append && (!era || Number(era) >= 2020)) feeds.push(catalog.plyr(q, genre, signal));
      feeds.push(catalog.incompetech(q, genre, era, page, signal));
      feeds.push(catalog.archive(q, genre, era, page, signal));
      if (!append) feeds.push(classics.then(rows => ({items:rows.filter(track => catalog.genreMatch(track, genre)), more:false})));
      if (q && !genre.radio && !era) feeds.push(catalog.commons(q, page, signal));
      if (q && !genre.radio) feeds.push(catalog.archive(q, genre, era, page, signal, true));
    }
    const results = await Promise.allSettled(feeds);
    clearTimeout(deadline);
    if (view !== current || request !== controller) return;
    const success = results.filter(result => result.status === 'fulfilled').map(result => result.value);
    const failures = results.length - success.length;
    if (success.length) {
      let rows = success.flatMap(feed => feed.items);
      if (tab === 'search') rows = rows.filter(track => catalog.inEra(track, era) &&
        (releasedTrack(track) || catalog.editionTerms.test(q) || !catalog.alternateRecording(track)));
      const combined = (append ? saved : []).concat(rows, !append && failures ? saved : []);
      current.items = tab === 'search' ? searchOrder(combined, q) : catalog.merge(combined);
      if (tab === 'discover') current.newReleases = success[0].newReleases;
      current.page = page;
      current.more = page < 20 && success.some(feed => feed.more);
      current.saved = Boolean(current.saved && failures);
      if (!append && current.items.length) {
        cache[current.key] = {items:current.items.slice(0, 80), newReleases:current.newReleases, more:current.more, time:Date.now()};
        Object.keys(cache).sort((a, b) => cache[b].time - cache[a].time).slice(20).forEach(key => { delete cache[key]; });
        save('audio-catalog', cache);
      }
    }
    current.failures = failures;
    current.busy = false;
    renderList();
    renderCollections();
  }

  function searchOrder(items, query) {
    const official = items.filter(releasedTrack);
    const local = items.filter(track => !releasedTrack(track));
    const rank = (rows, score) => rows.map(track => ({track, score:query ? score(track, query) : 1}))
      .filter(row => row.score > 0).sort((a,b) => b.score - a.score || (b.track.popularity || 0) - (a.track.popularity || 0))
      .map(row => row.track);
    return releases.withAudio(catalog.merge(rank(official, releases.searchScore)), rank(local, catalog.score));
  }

  function collectionSection(title, rows, kind, extra = '') {
    const cards = rows.map(entry => {
      const isArtist = kind === 'artist';
      const isTrack = kind === 'track';
      (isTrack ? items : isArtist ? artists : albums).set(entry.id, entry);
      let description;
      if (isTrack) description = catalog.artistLabel(entry);
      else if (isArtist) description = entry.handle ? '@' + entry.handle : '';
      else description = [entry.artist?.title, entry.year].filter(Boolean).join(' · ');
      const current = isTrack && media.track?.id && media.track.id === nativeTrack(entry)?.id;
      const trackAttributes = isTrack ? ' data-track="' + esc(entry.id) + '"' : '';
      return '<li><button type="button" class="collection-card ' + kind + '-card' + (current ? ' current' : '') + '"' + trackAttributes +
        ' data-action="' + (isTrack ? 'track' : 'open-' + kind) + '" data-value="' +
        esc(entry.id) + '">' + artwork(entry, false, isArtist ? 'artist' : 'music') +
        '<span class="track-copy"><strong>' + esc(entry.title) + '</strong>' +
        (description ? '<small>' + esc(description) + '</small>' : '') + '</span></button></li>';
    }).join('');
    return '<section class="music-collection" aria-label="' + esc(title) + '"><div class="section-title"><h2>' + esc(title) + '</h2></div>' +
      (cards ? '<ul class="collection-rail">' + cards + '</ul>' : '') + extra + '</section>';
  }

  function discoverSections() {
    const rows = view?.items || [];
    const freeTracks = view?.freeTracks || [];
    const free = freeTracks.length ? collectionSection('Free to play', freeTracks, 'track') : '';
    const popular = new Map();
    for (const track of rows) {
      const artist = artistOf(track);
      if (artist && !popular.has(artist.id)) popular.set(artist.id, artist);
      if (popular.size === homeSectionSize) break;
    }
    const favorites = collectionSection('Favorite artists', favoriteArtists, 'artist',
      favoriteArtists.length ? '' : '<p class="state">Use Favorite on an artist’s page to save them here.</p>');
    if (!rows.length) return free + favorites;
    const recent = view?.newReleases || releases.recentReleases(rows);
    return free + (popular.size ? collectionSection('Popular artists', [...popular.values()], 'artist') : '') + favorites +
      collectionSection('Latest hits', rows.slice(0, homeSectionSize), 'track') +
      collectionSection('New releases', recent, 'track', recent.length ? '' : '<p class="state">No recent releases in this chart.</p>');
  }

  function renderCollections() {
    const root = $('collections');
    if (!root) return;
    let content = '';
    if (state.tab === 'discover') {
      content = discoverSections();
    } else if (view?.filter.q) {
      const artists = view.releaseArtists || [];
      const names = new Set(artists.map(artist => catalog.norm(artist.title)));
      const matches = [...artists, ...(view.audiusArtists || []).filter(artist => !names.has(catalog.norm(artist.title)))];
      if (matches.length) content = collectionSection('Artists', matches, 'artist');
      else if (view.artistLoading || view.busy) content = '<p class="state" role="status">Finding artists…</p>';
    }
    if (root.innerHTML === content) return;
    const scrolls = new Map([...root.querySelectorAll('section')].map(section => [section.getAttribute('aria-label'), section.querySelector('ul')?.scrollLeft || 0]));
    root.innerHTML = content;
    root.querySelectorAll('section').forEach(section => {
      const list = section.querySelector('ul');
      if (list) list.scrollLeft = scrolls.get(section.getAttribute('aria-label')) || 0;
    });
  }

  async function loadCollections(current) {
    const {tab, q, genre} = current.filter;
    if (tab !== 'discover' && (tab !== 'search' || !q)) return;
    const controller = new AbortController();
    collectionsRequest = controller;
    const deadline = setTimeout(() => controller.abort(), 14500);
    const signal = controller.signal;
    try {
      if (tab === 'discover') {
        const feeds = await Promise.allSettled([
          catalog.plyr('', genre, signal),
          catalog.incompetech('', genre, '', 0, signal),
          catalog.audius('trending', '', genre, 'week', 0, signal)
        ]);
        const tracks = feeds.filter(feed => feed.status === 'fulfilled')
          .map(feed => feed.value.items.filter(track => !catalog.alternateRecording(track)));
        current.freeTracks = catalog.merge([...tracks.flatMap(rows => rows.slice(0, 3)), ...tracks.flat()]).slice(0, homeSectionSize);
      } else {
        current.artistLoading = true;
        renderCollections();
        current.audiusArtists = await catalog.artists(q, signal);
      }
    } catch (_) {
      current.audiusArtists = [];
    } finally {
      clearTimeout(deadline);
      current.artistLoading = false;
      if (view === current) renderCollections();
    }
  }

  const currentDetail = () => details[details.length - 1];
  const newPage = () => ({items:[], page:-1, more:true, busy:false, error:false, request:null});

  function openDetail(kind, entry) {
    if (!entry) return;
    const previous = currentDetail();
    if (previous?.kind === kind && previous.entry.id === entry.id) return;
    if (previous) previous.scroll = window.scrollY;
    else browseScroll = window.scrollY;
    const existing = details.findIndex(page => page.kind === kind && page.entry.id === entry.id);
    if (existing !== -1) {
      while (details.length > existing + 1) cancelDetail(details.pop());
      renderDetail(currentDetail().scroll);
      return;
    }
    const page = {kind, entry, scroll:0, opener:document.activeElement, tracks:newPage(), albums:kind === 'artist' ? newPage() : null};
    details.push(page);
    renderDetail(0);
    loadDetail(page, 'tracks');
    if (page.albums) loadDetail(page, 'albums');
  }

  function cancelDetail(page) {
    page.tracks.request?.abort();
    page.albums?.request?.abort();
  }

  function backDetail() {
    const closing = details.pop();
    cancelDetail(closing);
    renderDetail(currentDetail()?.scroll ?? browseScroll);
    if (closing.opener?.isConnected) closing.opener.focus({preventScroll:true});
  }

  function renderDetail(scroll) {
    const page = currentDetail();
    const root = $('detail');
    root.hidden = !page;
    $('browse').hidden = Boolean(page);
    root.replaceChildren();
    if (page) {
      const {kind, entry} = page;
      const artist = kind === 'artist';
      if (entry.artist) artists.set(entry.artist.id, entry.artist);
      root.innerHTML = action('Back', 'detail-back', undefined, 'text-button detail-back', icon('back')) +
        '<div class="detail-head ' + kind + '-head">' + artwork(entry, true, artist ? 'artist' : 'music') + '<div>' +
        '<p>' + (artist ? 'Artist' : 'Album') + (entry.year ? ' · ' + entry.year : '') + '</p>' +
        '<h1 id="detail-title" tabindex="-1">' + esc(entry.title) + '</h1>' +
        (entry.artist ? action(entry.artist.title, 'open-artist', entry.artist.id, 'text-button artist-link') :
          entry.handle ? '<p>@' + esc(entry.handle) + ' · Audius profile</p>' : '') +
        (artist ? '<button type="button" class="button artist-favorite" data-action="favorite-artist" aria-pressed="' +
          favoriteArtists.some(item => item.id === entry.id) + '">' + icon('heart') + 'Favorite</button>' : '') + '</div></div>' +
        (artist ? '<div id="detail-albums"></div>' : '') + '<div id="detail-tracks"></div>';
      if (artist) renderDetailPage(page, 'albums');
      renderDetailPage(page, 'tracks');
      $('detail-title').focus({preventScroll:true});
    }
    window.scrollTo(0, scroll);
  }

  function renderDetailPage(page, section) {
    if (page !== currentDetail()) return;
    const root = $('detail-' + section);
    const group = page[section];
    const isAlbumList = section === 'albums';
    const {items:rows, more, busy, error} = group;
    const message = busy && !rows.length ? (isAlbumList ? 'Finding albums…' : 'Finding songs…') :
      error ? 'This catalog is temporarily unavailable.' : !rows.length ? (isAlbumList ? 'No public albums.' : 'No playable songs.') : '';
    const controls = (message ? '<p class="state" role="status">' + message + '</p>' : '') +
      (!busy && (more || error) ? action(error ? 'Retry ' + (isAlbumList ? 'albums' : 'songs') : 'More ' + (isAlbumList ? 'albums' : 'songs'),
        'detail-more', section, 'button wide') : '');
    if (isAlbumList) {
      const scroll = root.querySelector('ul')?.scrollLeft || 0;
      root.innerHTML = collectionSection('Albums', rows, 'album', controls);
      if (scroll && root.querySelector('ul')) root.querySelector('ul').scrollLeft = scroll;
    } else {
      root.innerHTML = '<div class="section-title"><h2>Songs</h2><div class="section-actions">' +
        (rows.some(canQueue) ? action('Play', 'play-all', undefined, 'text-button', icon('play')) : '') +
        (rows.filter(canQueue).length > 1 ? action('Shuffle', 'shuffle', undefined, 'text-button', icon('shuffle')) : '') + '</div></div>' +
        (rows.length ? '<ol class="tracks">' + rows.map((track, index) => trackRow(track, index, page.kind === 'album')).join('') + '</ol>' : '') + controls;
    }
  }

  async function loadDetail(page, section) {
    const group = page[section];
    if (group.busy || !group.more) return;
    const controller = new AbortController();
    group.request = controller;
    group.busy = true;
    group.error = false;
    renderDetailPage(page, section);
    const next = group.page + 1;
    const deadline = setTimeout(() => controller.abort(), 14500);
    try {
      const feed = await (page.entry.id.startsWith('apple:') ? releases.collection(page.entry, section, page.kind === 'artist', next, controller.signal) :
        page.kind === 'artist' ? catalog.artistMusic(page.entry.id, section, next, controller.signal) :
        catalog.releaseTracks(page.entry, controller.signal));
      if (feed.creditedName) {
        page.entry.title = feed.creditedName;
        if (currentDetail() === page) $('detail-title').textContent = feed.creditedName;
      }
      const byId = new Map(group.items.map(item => [item.id, item]));
      for (const item of feed.items) if (!byId.has(item.id)) byId.set(item.id, item);
      group.items = [...byId.values()];
      group.page = next;
      group.more = feed.more && next < 99;
    } catch (_) {
      group.error = true;
    } finally {
      clearTimeout(deadline);
      group.busy = false;
      group.request = null;
      renderDetailPage(page, section);
    }
  }

  function playableRows() {
    return currentDetail()?.tracks.items || [...(view?.freeTracks || []), ...localRows()];
  }

  function toggleArtistFavorite(button) {
    const page = currentDetail();
    if (page?.kind !== 'artist') return;
    const artist = page.entry;
    const alreadySaved = favoriteArtists.some(item => item.id === artist.id);
    favoriteArtists = alreadySaved ? favoriteArtists.filter(item => item.id !== artist.id) : [artist, ...favoriteArtists];
    save('favorite-artists', favoriteArtists);
    button.setAttribute('aria-pressed', String(!alreadySaved));
    renderCollections();
  }

  async function playRelease(track) {
    if (audioRequest) audioRequest.abort();
    const controller = new AbortController();
    audioRequest = controller;
    setMenu('release', menuHeader(track.title) + '<p>' + esc([track.artist, track.album].filter(Boolean).join(' · ')) +
      '</p><p id="release-status" role="status">Finding a full stream…</p>');
    const deadline = setTimeout(() => controller.abort(), 20000);
    let audio;
    let message = 'A full stream for this recording is unavailable in ZukiMix.';
    try { audio = await releases.findAudio(track, controller.signal); }
    catch (_) { message = 'Couldn’t check this stream. Try again in a moment.'; }
    finally { clearTimeout(deadline); }
    if (audioRequest !== controller) return;
    audioRequest = null;
    if (!$('menu').open || $('menu').dataset.panel !== 'release') return;
    if (audio) {
      track.audio = audio;
      $('menu').close();
      play(track);
      return;
    }
    $('release-status').textContent = message;
  }

  function play(track) {
    if (!track) return;
    const audio = nativeTrack(track);
    if (!audio) { playRelease(track); return; }
    if (media.track?.id === audio.id) { send('toggle'); return; }
    const rows = playableRows().map(nativeTrack).filter(item => item && Boolean(item.live) === Boolean(audio.live));
    const queue = currentDetail() ? rows : catalog.merge(rows);
    if (!queue.some(item => item.id === audio.id)) queue.unshift(audio);
    const selected = queue.findIndex(item => item.id === audio.id);
    const start = Math.max(0, selected - 5);
    send('queue', {id:audio.id, items:queue.slice(start, start + 80)});
  }

  function playAll(shuffle) {
    const tracks = playableRows().filter(canQueue).map(nativeTrack);
    if (shuffle) {
      for (let i = tracks.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [tracks[i], tracks[j]] = [tracks[j], tracks[i]];
      }
    }
    if (tracks.length) send('queue', {id:tracks[0].id, items:tracks.slice(0, 80)});
  }

  function toggleLike(track) {
    if (!track) return;
    const exists = liked.some(item => item.id === track.id);
    liked = exists ? liked.filter(item => item.id !== track.id) : [track, ...liked].slice(0, 300);
    save('liked', liked);
    toast(exists ? 'Removed from Liked' : 'Saved to Liked');
    if (state.tab === 'library') renderList();
    renderPlayer();
  }

  function activePlaylist() {
    if (state.tab === 'library' && state.libraryView === 'playlists') return playlists.find(list => list.id === state.playlistId);
    return null;
  }

  function renderPlaylists(element) {
    element.innerHTML = '<div class="section-title"><h2>Playlists</h2>' +
      action('New playlist','playlist-form',undefined,'button primary',icon('add')) + '</div>' +
      (playlists.length ? '<div class="playlist-list">' + playlists.map(list =>
        '<button type="button" data-action="playlist-open" data-value="' + esc(list.id) + '">' +
        artwork(list.tracks[0] || {title:list.name}) + '<span class="track-copy"><strong>' + esc(list.name) +
        '</strong><small>' + list.tracks.length + (list.tracks.length === 1 ? ' song' : ' songs') + '</small></span></button>').join('') + '</div>' :
        '<p class="state">Create a playlist to group songs from your search or library.</p>');
  }

  function setMenu(panel, html) {
    const menu = $('menu');
    menu.dataset.panel = panel;
    menu.innerHTML = html;
    if (!menu.open) menu.showModal();
  }

  function menuHeader(title) {
    return '<div class="dialog-head"><h2 id="menu-title">' + esc(title) + '</h2>' + iconButton('close','Close','close-menu') + '</div>';
  }

  function playlistForm(track, list) {
    setMenu('playlist-form', menuHeader(list ? 'Rename playlist' : 'New playlist') +
      '<form id="playlist-form" data-id="' + esc(list?.id) + '" data-track="' + esc(track?.id) + '">' +
      '<label for="playlist-name">Name</label><input id="playlist-name" required maxlength="55" value="' + esc(list?.name) +
      '" placeholder="Playlist name" autocomplete="off">' +
      '<p id="playlist-error" role="status" hidden></p><button type="submit" class="button primary">' +
      (list ? 'Save name' : 'Create playlist') + '</button></form>');
    $('playlist-name').focus();
  }

  function playlistPicker(track) {
    if (!track) return;
    setMenu('playlist-picker', menuHeader('Add to playlist') + '<p>' + esc(track.title) + '</p><div class="menu-actions playlist-picker">' +
      playlists.map(list => '<button type="button" class="button" data-action="playlist-add" data-value="' + esc(list.id) +
        '" data-track="' + esc(track.id) + '"' + (list.tracks.some(item => item.id === track.id) ? ' disabled' : '') + '>' +
        esc(list.name) + '</button>').join('') + action('New playlist','playlist-form',track.id,'button primary',icon('add')) + '</div>');
  }

  function savePlaylists() {
    save('playlists', playlists);
    if (state.tab === 'library') renderScreen();
  }

  function savePlaylistForm(form) {
    const name = $('playlist-name').value.trim();
    const list = playlists.find(list => list.id === form.dataset.id);
    if (!name || playlists.some(existing => existing !== list && existing.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
      const error = $('playlist-error');
      error.textContent = name ? 'A playlist already has that name.' : 'Enter a name for the playlist.';
      error.hidden = false;
      return;
    }
    const track = items.get(form.dataset.track);
    if (list) list.name = name;
    else playlists.push({id:'playlist-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 9),
      name, tracks:track ? [track] : []});
    $('menu').close();
    savePlaylists();
    toast(track ? 'Added to ' + name : list ? 'Playlist renamed' : 'Playlist created');
  }

  function showSettings() {
    setMenu('settings', menuHeader('Settings') + '<h3>Playback notifications</h3>' +
      '<p id="notification-status" role="status"></p>' + action('Android notification settings', 'notifications', undefined, 'button wide') +
      '<h3>Home screen widget</h3><p id="widget-status" role="status"></p>' +
      action('Add player widget', 'add-widget', undefined, 'button wide', icon('add')) + '<h3>Equalizer</h3>' +
      '<div class="presets" role="group" aria-label="Equalizer preset">' + presets.map(([key,label]) =>
        '<button type="button" class="pill" data-action="equalizer" data-value="' + key + '">' + label + '</button>').join('') + '</div>' +
      '<p id="equalizer-status" role="status" hidden></p>');
    updateSettings();
  }

  function updateSettings() {
    const menu = $('menu');
    if (!menu.open || menu.dataset.panel !== 'settings') return;
    const notification = menu.querySelector('[data-action="notifications"]');
    const notificationLabel = device?.canAskForNotifications ? 'Allow notifications' : 'Android notification settings';
    if (notification.textContent !== notificationLabel) notification.textContent = notificationLabel;
    const notificationStatus = device?.notifications ? 'Enabled. Start a song to show Android’s playback controls.' :
      device ? 'Notifications are off for ZukiMix.' : 'Manage music playback notifications on this device.';
    if ($('notification-status').textContent !== notificationStatus) $('notification-status').textContent = notificationStatus;
    const widgetStatus = device?.widgetCount > 0 ? 'ZukiMix player is on your home screen.' :
      (device?.canPinWidget ? 'Confirm with your launcher, or touch and hold' : 'Touch and hold') +
      ' a blank spot on Home, then choose Widgets → ZukiMix player.';
    if ($('widget-status').textContent !== widgetStatus) $('widget-status').textContent = widgetStatus;
    menu.querySelectorAll('[data-action="equalizer"]').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.value === (media.equalizer || 'off')));
    });
    const message = media.equalizerStatus === 'unavailable' ? 'The equalizer is unavailable for this device’s current audio output.' :
      media.equalizerStatus === 'pending' ? 'The preset will apply when a track starts.' : '';
    const output = $('equalizer-status');
    output.hidden = !message;
    if (output.textContent !== message) output.textContent = message;
  }

  function openOptions(track) {
    if (!track) return;
    const exists = liked.some(item => item.id === track.id);
    const audio = nativeTrack(track);
    setMenu('track', menuHeader(track.title) + '<p>' + esc([catalog.artistLabel(track), track.source, track.license].filter(Boolean).join(' · ')) + '</p><div class="menu-actions">' +
      (releasedTrack(track) ? action(audio ? 'Play' : 'Find a full stream', 'track', track.id, 'button', icon('play')) : '') +
      action(exists ? 'Remove from Liked' : 'Save to Liked', 'like', track.id, 'button', icon('heart')) +
      (!track.live ? action('Add to playlist','playlist-picker',track.id,'button',icon('add')) : '') +
      (artistOf(track) ? action(track.source === 'Audius' ? 'View uploader profile' : 'View artist','track-artist',track.id,'button',icon('artist')) : '') +
      (activePlaylist()?.tracks.some(item => item.id === track.id) ? action('Remove from this playlist','playlist-remove',track.id,'button') : '') +
      (media.track && audio && media.track.id !== audio.id ? action('Play next', 'enqueue', track.id, 'button', icon('add')) : '') +
      (track.page || track.licenseUrl ? action('Source details', 'source-details', track.id, 'button') : '') + '</div>');
  }

  function showSourceDetails(track) {
    if (!track) return;
    const credits = [['Source',track.source], ['Credit',track.attribution || catalog.artistLabel(track)],
      ['License',track.license], ['Recording link',catalog.https(track.page)],
      ['License link',catalog.https(track.licenseUrl)]];
    setMenu('source-details', menuHeader('Source details') + '<p>' + esc(track.title) + '</p><dl class="source-details">' +
      credits.filter(([,value]) => value).map(([label,value]) => '<dt>' + esc(label) + '</dt><dd>' + esc(value) + '</dd>').join('') + '</dl>');
  }

  function updateToggle(button) {
    const label = media.wantPlay ? 'Pause' : 'Play';
    if (button.getAttribute('aria-label') === label) return;
    button.setAttribute('aria-label', label);
    button.innerHTML = icon(media.wantPlay ? 'pause' : 'play');
  }

  function renderMini(before) {
    const mini = $('mini');
    const track = media.track;
    mini.hidden = !track;
    document.body.classList.toggle('has-mini', Boolean(track));
    if (!track) return;
    if (before.track?.id !== track.id || !mini.firstElementChild) {
      mini.innerHTML = '<div class="mini-row"><button type="button" class="mini-main" data-action="open-player" aria-label="Now playing">' +
        artwork(track, true) + '<span class="track-copy"><strong>' + esc(track.title) + '</strong><small id="mini-detail"></small></span></button>' +
        iconButton('play','Play','toggle',undefined,'icon-button mini-toggle') +
        iconButton('next','Next','next',undefined,'icon-button mini-next') +
        '</div><progress id="mini-progress" max="1000" aria-label="Track progress"></progress>';
    }
    const subtitle = media.message || (track.live ? 'Live radio' : catalog.artistLabel(track));
    if ($('mini-detail').textContent !== subtitle) $('mini-detail').textContent = subtitle;
    const progress = $('mini-progress');
    progress.hidden = track.live || !media.duration;
    progress.value = media.duration ? Math.min(1000, Math.round(1000 * media.position / media.duration)) : 0;
    mini.querySelector('.mini-next').hidden = media.queue.length < 2;
    updateToggle(mini.querySelector('.mini-toggle'));
  }

  function playerLayout() {
    const panel = $('player');
    panel.innerHTML = '<div class="now-header">' + iconButton('down','Close player','close-player') +
      '<div><h2 id="now-title">Now playing</h2><small id="now-source"></small></div>' +
      iconButton('more','Track options','menu') + '</div>' +
      '<div class="player-stage"><div class="large-art" id="now-art"></div>' +
      '<div class="queue" id="player-queue" role="group" aria-label="Playback queue" hidden></div></div>' +
      '<div class="player-controls"><div class="now-meta"><div><h3 id="now-track"></h3><p id="now-artist"></p></div>' +
      iconButton('heart','Like track','like') + '</div>' +
      '<p id="now-live" class="live-label" hidden><span></span> Live radio</p>' +
      '<div class="timeline" id="now-timeline"><input id="position" type="range" min="0" max="1" value="0" aria-label="Track position">' +
      '<div><span id="elapsed">0:00</span><span id="length">0:00</span></div></div>' +
      '<div class="transport">' + iconButton('repeat','Repeat off','repeat',undefined,'icon-button repeat') +
      iconButton('previous','Previous','previous') + iconButton('play','Play','toggle',undefined,'icon-button transport-play') +
      iconButton('next','Next','next') + '</div>' +
      '<p id="player-status" class="player-status" role="status"></p>' +
      '<div class="player-views" role="group" aria-label="Player view">' +
      action('Artwork','player-view','art','player-view',icon('music')) +
      action('Up next','player-view','queue','player-view',icon('queue')) + '</div></div>';
    panel.querySelector('.repeat').insertAdjacentHTML('beforeend', '<span aria-hidden="true" hidden>1</span>');
    panel.querySelector('[data-value="art"]').setAttribute('aria-controls', 'now-art');
    panel.querySelector('[data-value="queue"]').setAttribute('aria-controls', 'player-queue');
  }

  function renderPlayerQueue() {
    const queue = $('player-queue');
    const key = JSON.stringify(media.queue.map(item => item.id));
    if (playerQueueKey !== key) {
      playerQueueKey = key;
      queue.innerHTML = media.queue.map((item, index) =>
        '<button type="button" data-action="skip" data-value="' + index + '">' + artwork(item) +
        '<span class="track-copy"><strong>' + esc(item.title) + '</strong><small>' + esc(catalog.artistLabel(item)) +
        '</small></span>' + icon('play') + '</button>').join('');
    }
    const previous = queue.querySelector('[aria-current]');
    const current = queue.children[media.index];
    if (previous !== current) {
      previous?.removeAttribute('aria-current');
      current?.setAttribute('aria-current', 'true');
    }
  }

  function switchPlayerView(queue) {
    showQueue = queue;
    $('now-art').hidden = queue;
    $('player-queue').hidden = !queue;
    $('player').querySelectorAll('[data-action="player-view"]').forEach(button => {
      button.setAttribute('aria-pressed', String((button.dataset.value === 'queue') === queue));
    });
    if (queue) {
      renderPlayerQueue();
      $('player-queue').querySelector('[aria-current]')?.scrollIntoView({block:'nearest'});
    }
  }

  function renderPlayer() {
    const panel = $('player');
    const track = media.track;
    if (!track || !panel.open) return;
    items.set(track.id, track);
    const like = panel.querySelector('[data-action="like"]');
    if (track.id !== playerTrackId) {
      playerTrackId = track.id;
      scrubbing = false;
      $('now-source').textContent = track.source;
      $('now-art').innerHTML = artwork(track, true);
      $('now-track').textContent = track.title;
      $('now-artist').textContent = [catalog.artistLabel(track), track.year].filter(Boolean).join(' · ');
      $('now-live').hidden = !track.live;
      $('now-timeline').hidden = Boolean(track.live);
      panel.querySelector('[data-action="menu"]').dataset.value = track.id;
      like.dataset.value = track.id;
    }
    if (showQueue) renderPlayerQueue();
    const likedTrack = liked.some(item => item.id === track.id);
    like.classList.toggle('liked', likedTrack);
    like.setAttribute('aria-pressed', String(likedTrack));
    const repeat = panel.querySelector('.repeat');
    repeat.setAttribute('aria-label', 'Repeat ' + media.repeat);
    repeat.classList.toggle('selected', media.repeat !== 'off');
    repeat.lastElementChild.hidden = media.repeat !== 'one';
    updateToggle(panel.querySelector('.transport-play'));
    const slider = $('position');
    if (!track.live && !scrubbing) {
      slider.disabled = !media.duration;
      slider.max = media.duration || 1;
      slider.value = media.position || 0;
      $('elapsed').textContent = format(media.position / 1000);
      $('length').textContent = format(media.duration / 1000);
    }
    const status = $('player-status');
    const message = media.message || '';
    if (status.textContent !== message) status.textContent = message;
  }

  function go(tab) {
    if (!tabs.some(([key]) => key === tab)) return;
    if (details.length) {
      while (details.length) cancelDetail(details.pop());
      renderDetail(tab === state.tab ? browseScroll : 0);
    }
    if (state.tab === tab) {
      if (tab === 'search' || tab === 'radio') $('query')?.focus();
      return;
    }
    clearTimeout(searchTimer);
    state.tab = tab;
    view = null;
    renderScreen(true);
    startView();
    if (tab === 'search') $('query')?.focus();
  }

  document.addEventListener('click', event => {
    if (event.target === $('menu')) $('menu').close();
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    const {action:operation, value} = button.dataset;
    const track = items.get(value);
    switch (operation) {
      case 'tab': go(value); break;
      case 'playable-only':
        state.playableOnly = !state.playableOnly;
        button.setAttribute('aria-pressed', String(state.playableOnly));
        renderList();
        break;
      case 'genre':
        state[state.tab === 'radio' ? 'radioGenre' : state.tab === 'search' ? 'searchGenre' : 'genre'] = Number(value);
        button.parentElement.querySelectorAll('button').forEach(item => item.setAttribute('aria-pressed', String(item === button)));
        startView();
        document.querySelector('.pill[aria-pressed="true"]')?.scrollIntoView({block:'nearest',inline:'nearest'});
        break;
      case 'library-view': state.libraryView = value; state.playlistId = ''; libraryShow = limit; renderScreen(); break;
      case 'playlist-open': state.playlistId = value; libraryShow = limit; renderScreen(true); break;
      case 'playlist-back': state.playlistId = ''; renderScreen(true); break;
      case 'playlist-form': playlistForm(track); break;
      case 'playlist-picker': playlistPicker(track); break;
      case 'playlist-add': {
        const list = playlists.find(list => list.id === value);
        const song = items.get(button.dataset.track);
        if (list && song && !list.tracks.some(item => item.id === song.id)) {
          list.tracks.push(song);
          savePlaylists();
          toast('Added to ' + list.name);
        }
        $('menu').close();
        break;
      }
      case 'playlist-remove': {
        const list = activePlaylist();
        if (list) {
          list.tracks = list.tracks.filter(item => item.id !== value);
          savePlaylists();
        }
        $('menu').close();
        break;
      }
      case 'playlist-manage': {
        const list = activePlaylist();
        if (!list) break;
        setMenu('playlist-manage', menuHeader(list.name) + '<div class="menu-actions">' +
          action('Rename playlist','playlist-rename',list.id,'button') + action('Delete playlist','playlist-confirm',list.id,'button') + '</div>');
        break;
      }
      case 'playlist-rename': playlistForm(null, activePlaylist()); break;
      case 'playlist-confirm':
        setMenu('playlist-confirm', menuHeader('Delete this playlist?') + '<div class="menu-actions">' +
          action('Delete playlist','playlist-delete',value,'button') + action('Cancel','close-menu',undefined,'button') + '</div>');
        break;
      case 'playlist-delete':
        playlists = playlists.filter(list => list.id !== value);
        state.playlistId = '';
        $('menu').close();
        savePlaylists();
        break;
      case 'settings': showSettings(); break;
      case 'equalizer': send('equalizer',{preset:value}); break;
      case 'notifications': send('notifications'); break;
      case 'add-widget': send('widget'); break;
      case 'refresh': startView(); break;
      case 'more':
        if (!view) { libraryShow += limit; renderList(); break; }
        if (localRows().length > view.show) { view.show += limit; renderList(); }
        else { view.show += limit; fetchView(true); }
        break;
      case 'play-all': playAll(false); break;
      case 'shuffle': playAll(true); break;
      case 'track': play(track); break;
      case 'open-artist': openDetail('artist', artists.get(value)); break;
      case 'favorite-artist': toggleArtistFavorite(button); break;
      case 'open-album': openDetail('album', albums.get(value)); break;
      case 'detail-back': backDetail(); break;
      case 'detail-more': if (currentDetail()?.[value]) loadDetail(currentDetail(), value); break;
      case 'track-artist':
        $('menu').close();
        if ($('player').open) $('player').close();
        openDetail('artist', artistOf(track));
        break;
      case 'open-player':
        if (media.track) {
          const player = $('player');
          if (!player.firstElementChild) playerLayout();
          player.showModal();
          renderPlayer();
          switchPlayerView(showQueue);
        }
        break;
      case 'close-player': $('player').close(); break;
      case 'menu': openOptions(track); break;
      case 'close-menu': $('menu').close(); break;
      case 'like': toggleLike(track); if ($('menu').open) $('menu').close(); break;
      case 'enqueue': {
        const audio = track && nativeTrack(track);
        if (audio && send('enqueue', {item:audio})) toast('Added next in the queue');
        $('menu').close();
        break;
      }
      case 'source-details': showSourceDetails(track); break;
      case 'player-view': switchPlayerView(value === 'queue'); break;
      case 'toggle':
      case 'next':
      case 'previous':
      case 'repeat': send(operation); break;
      case 'skip': send('skip',{index:Number(value)}); break;
    }
  });

  document.addEventListener('input', event => {
    if (event.target.id === 'query') {
      state[state.tab === 'radio' ? 'stationSearch' : 'query'] = event.target.value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(startView, state.tab === 'radio' ? 380 : 650);
    } else if (event.target.id === 'position') {
      scrubbing = true;
      $('elapsed').textContent = format(Number(event.target.value) / 1000);
    }
  });
  document.addEventListener('change', event => {
    if (event.target.id === 'era') {
      state[state.tab === 'radio' ? 'radioEra' : state.tab === 'search' ? 'searchEra' : 'era'] = event.target.value;
      startView();
    } else if (event.target.id === 'position') {
      send('seek', {position:Number(event.target.value)});
      scrubbing = false;
    }
  });
  document.addEventListener('submit', event => {
    if (event.target.id === 'playlist-form') {
      event.preventDefault();
      savePlaylistForm(event.target);
      return;
    }
    if (event.target.id !== 'search-form') return;
    event.preventDefault();
    clearTimeout(searchTimer);
    $('query').blur();
    startView();
  });
  document.addEventListener('error', event => {
    if (event.target.tagName === 'IMG' && event.target.closest('.cover')) event.target.remove();
  }, true);
  $('player').addEventListener('close', () => { scrubbing = false; });
  $('menu').addEventListener('close', () => {
    if ($('menu').open || !audioRequest) return;
    audioRequest.abort();
    audioRequest = null;
  });
  window.addEventListener('online', () => { if (view && view.failures) startView(); });
  window.ZukiMix = {back() {
    if ($('menu').open) { $('menu').close(); return true; }
    if ($('player').open) { $('player').close(); return true; }
    if (currentDetail()) { backDetail(); return true; }
    if (activePlaylist()) { state.playlistId = ''; renderScreen(true); return true; }
    if (state.tab !== 'discover') { go('discover'); return true; }
    return false;
  }};
  document.querySelector('.header-search').innerHTML = icon('search');
  document.querySelector('.header-settings').innerHTML = icon('settings');
  renderScreen();
  startView();
})();
