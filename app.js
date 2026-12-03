<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="theme-color" content="#070812">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
  <meta name="apple-mobile-web-app-title" content="Trueno">
  <link rel="manifest" href="manifest.json">
  <link rel="apple-touch-icon" href="apple-touch-icon.png">
  <link rel="stylesheet" href="style.css">
  <title>Trueno</title>
</head>
<body>
  <div class="background" aria-hidden="true">
    <div class="aurora aurora-one"></div><div class="aurora aurora-two"></div><div class="aurora aurora-three"></div>
    <div class="stars"></div><div class="scanlines"></div>
  </div>
  <main>
    <header class="brand"><span class="brand-mark">✦</span><h1>Trueno</h1><p>Control por voz para tu camino</p></header>
    <section class="hero" aria-label="Control de voz">
      <div class="core"><i class="orbit orbit-one"></i><i class="orbit orbit-two"></i><button id="mic" type="button" aria-label="Hablar con Trueno"></button></div>
      <div class="wave" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div>
      <p id="status" role="status">Toca el rayo y habla</p><p id="heard" aria-live="polite"></p>
      <button id="command-mic" class="command-mic" type="button" aria-label="Dar otra orden por voz">
        <span aria-hidden="true">🎙️</span>
      </button>
      <p id="command-help">Toca el micrófono para dar una orden</p>
    </section>
    <details>
      <summary>Conexión y contactos</summary>
      <div class="row"><button id="login" type="button">Conectar Spotify</button></div>
      <label for="mode">Modo de conexión</label>
      <select id="mode">
        <option value="wifi">Con Wi‑Fi · Spotify conectado</option>
        <option value="offline">Sin Wi‑Fi · playlists descargadas</option>
      </select>
      <p class="hint">Sin Wi‑Fi, Trueno abrirá Spotify con los enlaces guardados. Spotify reproducirá tus canciones descargadas.</p>
      <label for="voice">Voz de Trueno</label>
      <select id="voice"><option value="off">Solo texto (recomendado)</option><option value="on">Con voz</option></select>
      <label for="playlists">Playlists para usar sin Wi‑Fi</label>
      <textarea id="playlists" rows="4" placeholder="viaje=https://open.spotify.com/playlist/ID&#10;relajado=spotify:playlist:ID"></textarea>
      <button id="save-playlists" type="button">Guardar playlists offline</button>
      <label class="sr-only" for="contacts">Contactos de WhatsApp</label>
      <textarea id="contacts" rows="5" placeholder="victor=584121234567&#10;mama=584141234567"></textarea>
      <button id="save" type="button">Guardar contactos</button>
    </details>
  </main>
  <script src="app.js"></script>
</body>
</html>
