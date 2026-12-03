const CLIENT_ID = '20b2b3e2565a4993a500d062a85ef466';
const REDIRECT_URI = location.origin + location.pathname.replace(/index\.html$/, '');
const SCOPES = 'user-modify-playback-state user-read-playback-state playlist-read-private user-library-read';
const $ = id => document.getElementById(id);
const store = localStorage;
const normalize = value => String(value).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

function say(message, speak = true) {
  $('status').textContent = message;
  if (speak && store.voice === 'on' && 'speechSynthesis' in window) {
    const voice = new SpeechSynthesisUtterance(message);
    voice.lang = 'es-MX'; speechSynthesis.cancel(); speechSynthesis.speak(voice);
  }
}

const toBase64Url = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function spotifyLogin() {
  if (CLIENT_ID.startsWith('PEGA')) return say('Falta pegar tu Client ID en app.js', false);
  const verifier = toBase64Url(crypto.getRandomValues(new Uint8Array(32))); store.verifier = verifier;
  const challenge = toBase64Url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  const params = new URLSearchParams({client_id: CLIENT_ID,response_type: 'code',redirect_uri: REDIRECT_URI,scope: SCOPES,code_challenge_method: 'S256',code_challenge: challenge});
  location.href = `https://accounts.spotify.com/authorize?${params}`;
}
async function saveToken(body) {
  const response = await fetch('https://accounts.spotify.com/api/token', {method: 'POST',headers: {'Content-Type': 'application/x-www-form-urlencoded'},body: new URLSearchParams({client_id: CLIENT_ID, ...body})});
  const data = await response.json(); if (!response.ok) throw new Error(data.error_description || data.error);
  store.access = data.access_token; if (data.refresh_token) store.refresh = data.refresh_token; store.exp = Date.now() + data.expires_in * 1000 - 60000;
}
async function accessToken() { if (Date.now() < Number(store.exp)) return store.access; if (!store.refresh) throw new Error('Primero toca “Conectar Spotify”'); await saveToken({grant_type: 'refresh_token', refresh_token: store.refresh}); return store.access; }
async function spotify(path, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(`https://api.spotify.com/v1${path}`, {...options, signal: controller.signal, headers: {Authorization: `Bearer ${await accessToken()}`,'Content-Type': 'application/json',...options.headers}});
    if (response.status === 202 || response.status === 204) return {};
    if (response.status === 403 && path.includes('/me/player')) throw new Error('Spotify no permite controlar este dispositivo. Abre Spotify, inicia una canción y vuelve a intentarlo');
    const data = await response.json().catch(() => ({})); if (!response.ok) throw new Error(`${response.status} ${data.error?.message || 'Spotify rechazó la orden'}`); return data;
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('Spotify tardó demasiado en responder. Intenta la orden otra vez');
    throw error;
  } finally { clearTimeout(timeout); }
}

(async function finishLogin() {
  const code = new URLSearchParams(location.search).get('code');
  if (!code) { if (store.refresh || (store.access && Date.now() < Number(store.exp))) say('Spotify conectado', false); return; }
  try { await saveToken({grant_type: 'authorization_code',code,redirect_uri: REDIRECT_URI,code_verifier: store.verifier}); say('Spotify conectado', false); }
  catch (error) { say(`Error de login: ${error.message}`, false); }
  history.replaceState({}, '', REDIRECT_URI);
})();

const distance = (a, b) => { const row = Array.from({length: b.length + 1}, (_, i) => i); for (let i = 1; i <= a.length; i++) { let previous = row[0]; row[0] = i; for (let j = 1; j <= b.length; j++) { const current = row[j]; row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1)); previous = current; } } return row[b.length]; };
const matchItem = (items, name) => { const query = normalize(name); const words = query.split(' ').filter(word => word.length > 2); const maxDistance = query.length > 6 ? 2 : query.length > 3 ? 1 : 0; return items.find(item => item && normalize(item.name) === query) || items.find(item => item && normalize(item.name).includes(query)) || items.find(item => item && words.length > 1 && words.every(word => normalize(item.name).includes(word))) || items.find(item => item && distance(normalize(item.name), query) <= maxDistance); };
async function findMedia(name, kind) {
  if (kind !== 'album') { const playlist = matchItem((await spotify('/me/playlists?limit=50')).items || [], name); if (playlist) return playlist; }
  if (kind === 'mine') return null;
  if (kind !== 'playlist') { const album = matchItem(((await spotify('/me/albums?limit=50')).items || []).map(item => item?.album).filter(Boolean), name); if (album) return album; }
  const results = await spotify(`/search?limit=10&type=album,playlist&q=${encodeURIComponent(name)}`);
  const playlists = results.playlists?.items?.filter(Boolean) || [];
  const albums = results.albums?.items?.filter(Boolean) || [];
  if (kind === 'playlist') return matchItem(playlists, name) || playlists[0];
  return albums[0] || playlists[0];
}
const wait = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
async function activeDevice() {
  for (let attempt = 0; attempt < 3; attempt++) {
    const devices = (await spotify('/me/player/devices')).devices || [];
    const available = devices.filter(item => !item.is_restricted);
    const device = available.find(item => item.is_active) || available.find(item => item.type === 'Smartphone') || available[0];
    if (!device) { await wait(700); continue; }
    if (device.is_active) return device;
    await spotify('/me/player', {method: 'PUT',body: JSON.stringify({device_ids: [device.id], play: false})});
    await wait(1200);
  }
  const devices = (await spotify('/me/player/devices')).devices || [];
  return devices.find(item => item.is_active && !item.is_restricted) || devices.find(item => !item.is_restricted);
}
let paused = false, pausing = Promise.resolve();
async function pauseForListening() {
  if (store.mode === 'offline' || !(store.refresh || store.access)) return;
  try { const state = await spotify('/me/player'); if (state.is_playing) { await spotify('/me/player/pause', {method: 'PUT'}); paused = true; } } catch {}
}
async function resumeIfPaused() { await pausing; if (!paused) return; paused = false; try { await spotify('/me/player/play', {method: 'PUT'}); } catch {} }
async function startPlayback(body, shuffle = true, label) {
  const device = await activeDevice();
  if (!device) {
    const uri = body.context_uri || body.uris?.[0];
    if (!uri) return say('No encontré una reproducción para abrir');
    say(`Abriendo ${label} directamente en Spotify`);
    setTimeout(() => { location.href = uri; }, 400);
    return;
  }
  let lastError;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      if (body.context_uri) { try { await spotify(`/me/player/shuffle?state=${shuffle !== false}&device_id=${device.id}`, {method: 'PUT'}); } catch {} }
      await spotify(`/me/player/play?device_id=${device.id}`, {method: 'PUT', body: JSON.stringify(body)});
      paused = false;
      say(`Reproduciendo ${label}${body.context_uri && shuffle !== false ? ' en aleatorio' : ''}`);
      return;
    } catch (error) { lastError = error; await wait(1000); }
  }
  throw lastError;
}
const exact = (items, name) => items.find(item => item && normalize(item.name) === normalize(name));
const near = (items, name) => { const query = normalize(name), max = query.length > 6 ? 2 : query.length > 3 ? 1 : 0; return items.find(item => item && distance(normalize(item.name), query) <= max); };
let playlistCache = {time: 0, items: []};
async function ownPlaylists() {
  if (Date.now() - playlistCache.time > 120000) playlistCache = {time: Date.now(), items: ((await spotify('/me/playlists?limit=50')).items || []).filter(Boolean)};
  return playlistCache.items;
}
const playPlaylist = (playlist, shuffle) => startPlayback({context_uri: playlist.uri}, shuffle, playlist.name);
const playTrack = track => startPlayback({uris: [track.uri]}, false, `${track.name} de ${track.artists[0]?.name || 'ese artista'}`);
const searchArtists = async name => (await spotify(`/search?limit=5&type=artist&q=${encodeURIComponent(name)}`)).artists?.items?.filter(Boolean) || [];
const searchTracks = async query => (await spotify(`/search?limit=10&type=track&q=${encodeURIComponent(query)}`)).tracks?.items?.filter(Boolean) || [];
async function playArtistTrack(artist) {
  const found = await searchTracks(`artist:"${artist.name}"`);
  const own = found.filter(track => track.artists.some(item => item.id === artist.id));
  const pool = own.length ? own : found;
  if (!pool.length) return false;
  await playTrack(pool[Math.floor(Math.random() * pool.length)]);
  return true;
}
async function findSong(name) {
  const by = name.match(/^(.+?)\s+(?:de|del|por|by)\s+(.+)$/);
  if (by) { const hits = await searchTracks(`track:${by[1]} artist:${by[2]}`); const track = exact(hits, by[1]); if (track) return {exactTrack: track, first: track}; }
  const hits = await searchTracks(name);
  return {exactTrack: exact(hits, name), first: hits[0]};
}
async function play(name, kind, shuffle) {
  if (kind === 'album') { const album = await findMedia(name, 'album'); if (!album) return say(`No encontré ${name}`); return startPlayback({context_uri: album.uri}, shuffle, album.name); }
  if (kind === 'playlist') { const own = await ownPlaylists(); const playlist = exact(own, name) || matchItem(own, name) || await findMedia(name, 'playlist'); if (!playlist) return say(`No encontré la playlist ${name}`); return playPlaylist(playlist, shuffle); }
  if (kind === 'artista') {
    const artists = await searchArtists(name);
    const artist = exact(artists, name) || artists.find(item => normalize(item.name).includes(normalize(name))) || artists[0];
    if (artist && await playArtistTrack(artist)) return;
    return say(`No encontré al artista ${name}`);
  }
  if (kind === 'cancion') { const song = await findSong(name); const track = song.exactTrack || song.first; if (!track) return say(`No encontré la canción ${name}`); return playTrack(track); }
  // Nombre suelto: tu playlist, un artista o una canción. Se consulta todo a la vez y se decide en orden.
  const [own, artists, song] = await Promise.all([ownPlaylists(), searchArtists(name), findSong(name)]);
  const playlist = exact(own, name); if (playlist) return playPlaylist(playlist, shuffle);
  const artist = exact(artists, name); if (artist && await playArtistTrack(artist)) return;
  if (song.exactTrack) return playTrack(song.exactTrack);
  const similar = near(own, name); if (similar) return playPlaylist(similar, shuffle);
  const similarArtist = near(artists, name); if (similarArtist && await playArtistTrack(similarArtist)) return;
  if (song.first) return playTrack(song.first);
  say(`No encontré ${name}`);
}
function offlinePlay(name, shuffle = true) {
  const playlists = JSON.parse(store.playlists || '{}');
  const queries = [name, name.replace(/^(?:de|del)\s+/i, ''), name.replace(/^playlist\s+de\s+/i, '')].map(normalize).filter(Boolean);
  const key = Object.keys(playlists).find(item => queries.includes(normalize(item))) || Object.keys(playlists).find(item => queries.some(query => normalize(item).includes(query) || query.includes(normalize(item))));
  if (!key) return say(`No tengo guardada la playlist ${name}. Agrégala en Conexión y contactos`);
  const value = playlists[key].trim();
  const id = value.match(/playlist[/:]([a-zA-Z0-9]+)(?:[?]|$)/)?.[1];
  if (!id) return say('El enlace de esa playlist no es válido', false);
  say(`Abriendo ${key} en Spotify${shuffle ? ' en aleatorio' : ''}`);
  setTimeout(() => { location.href = `spotify:playlist:${id}`; }, 500);
}
async function liked(shuffle) { const profile = await spotify('/me'); try { await startPlayback({context_uri: `spotify:user:${profile.id}:collection`}, shuffle, 'tus me gusta'); } catch { const tracks = (await spotify('/me/tracks?limit=50')).items.map(item => item.track.uri); await startPlayback({uris: tracks}, shuffle, 'tus me gusta'); } }
const controls = {pausa: ['/me/player/pause', 'PUT', 'Pausado'], sigue: ['/me/player/play', 'PUT', 'Continuando'], siguiente: ['/me/player/next', 'POST', 'Siguiente'], anterior: ['/me/player/previous', 'POST', 'Anterior']};
async function control(name) {
  if (store.mode === 'offline') return say('Usa los controles del carro o de Spotify en modo sin Wi‑Fi');
  const [path, method, label] = controls[name]; await pausing;
  await spotify(path, {method});
  if (name === 'pausa') paused = false;
  else if (paused) { paused = false; try { await spotify('/me/player/play', {method: 'PUT'}); } catch {} }
  say(label);
}

function whatsapp(contact, message) { const contacts = Object.fromEntries((store.contacts || '').split('\n').map(line => line.split('=')).filter(pair => pair[1]).map(([key, value]) => [normalize(key), value.replace(/\D/g, '')])); const number = contacts[normalize(contact)]; if (!number) return say(`No tengo el número de ${contact}. Agrégalo en Contactos de WhatsApp`); say(`Abriendo WhatsApp para ${contact}. Toca enviar`); setTimeout(() => { location.href = `https://wa.me/${number}?text=${encodeURIComponent(message)}`; }, 1200); }
async function execute(command) {
  await pausing;
  command = String(command || '').trim();
  if (!command) return say('Escribe o dicta una orden', false);
  $('heard').textContent = `“${command}”`; const clean = command.replace(/^\s*(oye\s+|hey\s+)?trueno[\s,]*/i, ''); const text = normalize(clean);
  try {
    let match = clean.match(/^(?:escr[ií]b(?:e|ele)|m[aá]nda(?:le)?|env[ií]a(?:le)?|mensaje)\s+(?:un\s+)?(?:whatsapp\s+|mensaje\s+)?a\s+(\S+?)[\s,:]+(?:(?:diciendo|dile|decirle)\s+)?(?:que\s+)?(.+)$/i);
    if (match) return whatsapp(match[1], match[2]);
    if (/^(pausa|pausar|para|detente)\b/.test(text)) return control('pausa');
    if (/^(continua|sigue|reanuda|play$)/.test(text)) return control('sigue');
    if (/^(siguiente|proxima|next|salta)\b/.test(text)) return control('siguiente');
    if (/^(anterior|atras|previa)\b/.test(text)) return control('anterior');
    if (/\b(?:mis me gusta|mis likes|mis favoritas|canciones que me gustan)\b/.test(text)) return liked(!/en orden/.test(text));
    match = text.match(/^(?:reproduce|reproducir|reproduzca|pon|ponme|ponla|toca|play|busca|escuchar|quiero escuchar)\s+(?:el |la |mi |un |una |lo |los )?(?:(album|disco|playlist|lista|cancion|artista|cantante|musica de)\s+(?:llamado\s+|llamada\s+|de\s+)?)?(.+)$/);
    if (!match) match = [null, undefined, text];
    const shuffle = !/\b(?:en orden|normal|sin aleatorio)\b/.test(text);
    let name = match[2].replace(/\s+(?:en\s+|de\s+forma\s+|de\s+manera\s+)?(?:aleatori\w*|shuffle|random|al\s+azar|orden)$/, '').trim();
    let kind = {album: 'album', disco: 'album', playlist: 'playlist', lista: 'playlist', cancion: 'cancion', artista: 'artista', cantante: 'artista', 'musica de': 'artista'}[match[1]] || 'mine';
    const trailingKind = name.match(/^(.+?)\s+(album|disco|playlist|lista|cancion|artista|cantante)$/);
    if (kind === 'mine' && trailingKind) {
      name = trailingKind[1].trim();
      kind = {album: 'album', disco: 'album', playlist: 'playlist', lista: 'playlist', cancion: 'cancion', artista: 'artista', cantante: 'artista'}[trailingKind[2]];
    }
    const mine = name.match(/^(.+?)\s+de\s+mi\s+(?:playlist|lista|biblioteca)$/); if (mine) { name = mine[1]; kind = 'playlist'; }
    if (!name) return say('Dime qué quieres escuchar');
    if (store.mode === 'offline') {
      if (kind === 'cancion') return say('El modo sin Wi‑Fi solo reproduce playlists guardadas. Cambia a modo con Wi‑Fi para buscar canciones en Spotify', false);
      return offlinePlay(name, shuffle);
    }
    await play(name, kind, shuffle);
  } catch (error) { say(`Error: ${error.message}`, false); }
  finally { await resumeIfPaused(); }
}
let queue = Promise.resolve();
function run(command) {
  queue = queue.catch(() => {}).then(() => execute(command));
  return queue.catch(() => {});
}

const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition = null;
let recognitionState = 'idle';
let recognitionId = 0;

function resetRecognition(current = null) {
  if (current && recognition !== current) return;
  recognition = null;
  recognitionState = 'idle';
  document.body.classList.remove('on');
}

function listen(language = 'es-MX', attempt = 0) {
  if (recognitionState !== 'idle') return;
  const id = ++recognitionId;
  const current = new SpeechRecognition();
  let transcript = '';
  let failed = false;
  recognition = current;
  recognitionState = 'starting';
  current.lang = language;
  current.continuous = false;
  current.interimResults = true;
  current.maxAlternatives = 1;
  current.onstart = () => {
    if (recognition !== current || id !== recognitionId) return;
    recognitionState = 'listening';
    pausing = pauseForListening();
    document.body.classList.add('on');
    $('status').textContent = 'Te escucho…';
    $('heard').textContent = '';
  };
  current.onresult = event => {
    if (recognition !== current || id !== recognitionId) return;
    transcript = Array.from(event.results).map(result => result[0].transcript).join(' ').trim();
    $('heard').textContent = `“${transcript}”`;
    if (event.results[event.results.length - 1].isFinal) {
      setTimeout(() => {
        if (recognition !== current || recognitionState !== 'listening') return;
        recognitionState = 'stopping';
        try { current.stop(); } catch { resetRecognition(current); }
      }, 250);
    }
  };
  current.onerror = event => {
    if (recognition !== current || id !== recognitionId) return;
    if (event.error === 'aborted') return;
    failed = true;
    if (event.error === 'language-not-supported' && language !== 'es-ES') {
      resetRecognition(current);
      return setTimeout(() => listen('es-ES'), 80);
    }
    const messages = {'not-allowed': 'Permite el micrófono para Trueno','service-not-allowed': 'Activa Dictado en Ajustes y abre Trueno desde Safari','no-speech': 'No te escuché. Toca el rayo y habla','audio-capture': 'No encuentro el micrófono','network': 'Sin internet para reconocer tu voz'};
    say(messages[event.error] || `Micrófono: ${event.error}`, false);
  };
  current.onend = () => {
    if (recognition !== current || id !== recognitionId) return;
    resetRecognition(current);
    if (transcript && !failed) setTimeout(() => run(transcript), 0); else resumeIfPaused();
  };
  try { current.start(); }
  catch (error) {
    resetRecognition(current);
    if (attempt < 2 && /invalid|already|start/i.test(`${error.name} ${error.message}`)) return setTimeout(() => listen(language, attempt + 1), 600);
    say(`No pude iniciar el micrófono: ${error.message}`, false);
  }
}

const toggleListening = () => {
  if (!SpeechRecognition) return say('Este navegador no reconoce voz. Abre Trueno en Safari', false);
  if (recognitionState !== 'idle' && recognition) {
    const active = recognition;
    if (recognitionState === 'stopping') {
      try { active.abort(); } catch {}
      resetRecognition(active);
      speechSynthesis?.cancel();
      return setTimeout(() => listen(), 700);
    }
    recognitionState = 'stopping';
    try { active.stop(); } catch { try { active.abort(); } catch {} resetRecognition(active); }
    setTimeout(() => resetRecognition(active), 900);
    return;
  }
  speechSynthesis?.cancel();
  setTimeout(() => listen(), 250);
};
$('mic').onclick = toggleListening;
$('command-mic').onclick = () => {
  const input = $('command');
  input.focus({preventScroll: true});
  input.setSelectionRange(input.value.length, input.value.length);
  say('Teclado abierto. Toca el micrófono del teclado para dictar', false);
};
document.getElementById('command-form').addEventListener('submit', event => {
  event.preventDefault();
  const input = $('command');
  const command = input.value.trim();
  if (!command) return input.focus();
  input.value = '';
  run(command);
});
 $('login').onclick = spotifyLogin; $('contacts').value = store.contacts || '';
$('voice').value = store.voice || 'off'; $('voice').onchange = event => { store.voice = event.target.value; say(event.target.value === 'on' ? 'Voz de Trueno activada' : 'Voz de Trueno desactivada', false); };
$('mode').value = store.mode || 'wifi'; $('mode').onchange = event => { store.mode = event.target.value; say(event.target.value === 'offline' ? 'Modo sin Wi‑Fi activado' : 'Modo con Wi‑Fi activado', false); };
$('playlists').value = Object.entries(JSON.parse(store.playlists || '{}')).map(([name, url]) => `${name}=${url}`).join('\n');
$('save-playlists').onclick = () => { const playlists = Object.fromEntries($('playlists').value.split('\n').map(line => line.split('=').map(part => part.trim())).filter(pair => pair.length >= 2 && pair[0] && pair[1])); store.playlists = JSON.stringify(playlists); say('Playlists offline guardadas', false); };
$('save').onclick = () => { store.contacts = $('contacts').value; say('Contactos guardados', false); };
