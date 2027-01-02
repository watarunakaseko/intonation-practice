/* ULTRA TUNE 1.22.1 (build 230): resilient network-first navigation and score assets; rhythm training revision. */
const CACHE_NAME = 'intonation-nav-v230';
const SCOPE = new URL(self.registration.scope);
const SHELL = new URL('index.html', SCOPE).href;
const BASICS_HOME_ICON = 'basics/home-icon.png';
const cacheVersion = name => Number(name.slice('intonation-nav-v'.length));
const isAppCache = name => /^intonation-nav-v\d+$/.test(name);
// A lazy import may run while the previous worker still controls the page.
// Keep the complete module and stylesheet graph available for this build.
const TECHNIQUE_ASSETS = ['ui.mjs','patterns.mjs','settings.mjs','practice.mjs','reading.mjs','ui.css','reading.css']
  .map(file => 'technique/tonguing/' + file)
  .concat(['ui.mjs','ui.css','practice.mjs','review.mjs','playback.mjs'].map(file => 'technique/longtone/' + file))
  .map(path => path + '?v=' + cacheVersion(CACHE_NAME));

async function saveResponse(key, response) {
  // Storage quota, private browsing, or transient cache errors must not
  // turn a successful network response into a failed FetchEvent.
  try {
    const cache = await caches.open(CACHE_NAME);
    await cache.put(key, response.clone());
  } catch (_) {}
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    try {
      const response = await fetch(SHELL, {cache:'reload'});
      if (response.ok) await saveResponse(SHELL, response);
      await Promise.all(['staff/treble.png','staff/bass.png',BASICS_HOME_ICON].map(async name=>{try{const url=new URL(name,SCOPE).href;const r=await fetch(url,{cache:'reload'});if(r.ok)await saveResponse(url,r)}catch{}}));
      await Promise.all(['audio/screen-wake.js','audio/engine.js','audio/metronome.js','audio/pendulum.js','audio/output-timing.mjs','audio/spoken-count.js','audio/pa-mixer.css','learning/core.js','learning/steps.js','learning/learning.css','learning/peer-session.mjs','learning/qr-camera.mjs',
        ...TECHNIQUE_ASSETS].map(async name=>{
        try { const url=new URL(name,SCOPE).href,response=await fetch(url,{cache:'reload'});if(response.ok)await saveResponse(url,response); } catch (_) {}
      }));
    } catch (_) {}
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    // The fallback cache can still hold a previous shell and retired modules.
    // Remove only those responses, retaining scores and shared audio assets.
    for (const version of [200, 201]) {
      const name = 'intonation-nav-v' + version;
      try {
        if (!await caches.has(name)) continue;
        const old = await caches.open(name);
        const paths = ['', 'index.html', 'learning/classroom.mjs', 'learning/classroom.css',
          'learning/class-link.mjs', 'learning/class-music.mjs', 'learning/teacher-access.mjs'];
        await Promise.all(paths.map(path=>old.delete(new URL(path,SCOPE), {ignoreSearch:true})));
      } catch (_) {}
    }
    // Discard older score caches containing superseded lyric data.
    try {
      const previous = (await caches.keys()).filter(n => isAppCache(n) && n !== CACHE_NAME)
        .sort((a,b) => cacheVersion(b)-cacheVersion(a));
      await Promise.all(previous.filter(n=>cacheVersion(n)<87).concat(previous.filter(n=>cacheVersion(n)>=87).slice(1)).map(n => caches.delete(n).catch(()=>{})));
    } catch (_) {}
    await self.clients.claim();
  })());
});

async function savedResponse(req, navigation) {
  let names = [CACHE_NAME];
  try {
    names.push(...(await caches.keys()).filter(n=>isAppCache(n)&&n!==CACHE_NAME&&cacheVersion(n)>=87)
      .sort((a,b)=>cacheVersion(b)-cacheVersion(a)));
  } catch (_) {}
  // Old versions may have cached either the directory or index.html,
  // including refresh query strings.
  const keys = navigation ? [SHELL, req, SCOPE.href] : [req];
  for (const name of names) {
    try {
      const cache = await caches.open(name);
      for (const key of keys) {
        const response = await cache.match(key,{ignoreSearch:true});
        if (response && response.ok) return response;
      }
    } catch (_) {}
  }
  return null;
}

function unavailable(navigation) {
  if (!navigation) return new Response('Offline: please try again.', {
    status:503, headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}
  });
  return new Response(`<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ULTRA TUNE</title><style>body{font-family:system-ui,sans-serif;background:#f3f5f8;color:#172b40;margin:0;padding:28px}main{max-width:420px;margin:10vh auto}h1{font-size:28px}p{line-height:1.8}a{display:inline-block;background:#234c78;color:white;padding:14px 24px;border-radius:10px;text-decoration:none}</style><main><h1>ULTRA TUNE</h1><p>通信が一時的に不安定で、アプリを読み込めませんでした。</p><p>インターネット接続を確認して、再読み込みしてください。</p><a href="./index.html">再読み込み</a></main></html>`, {
    status:503, headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}
  });
}

self.addEventListener('fetch', event => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== SCOPE.origin || !url.pathname.startsWith(SCOPE.pathname)) return;
  const relative = url.pathname.slice(SCOPE.pathname.length);
  const navigation = req.mode === 'navigate' && (relative === '' || relative === 'index.html');
  const songAsset = /^songs\/[a-zA-Z0-9_-]+\.(?:musicxml|json|png)$/.test(relative);
  const captureAsset = relative === 'song-capture.js';
  const guideAsset = relative === 'guide/pitch-review-patterns.png' || relative === 'guide/color-vision-check.png';
  const staffAsset = /^staff\/(treble|bass)\.png$/.test(relative);
  const learningAsset = /^learning\/(?:core\.js|(?:peer-session|qr-camera)\.mjs|steps\.js|results\.js|learning\.css|vendor\/qrcode\.js)$/.test(relative);
  const audioAsset = relative==='audio/output-timing.mjs' || /^audio\/(?:screen-wake\.js|metronome\.js|pendulum\.js|engine\.js|spoken-count\.js|pa-mixer\.css|count-(?:ja|en)\.wav)$/.test(relative);
  const sightAsset = /^solfege\/sight-(?:ui|score|analysis|notation)\.mjs$/.test(relative) || relative === 'solfege/sight.css';
  const techniqueAsset = TECHNIQUE_ASSETS.includes(relative + url.search);
  if (!techniqueAsset && !navigation && !songAsset && !captureAsset && !guideAsset && !staffAsset && !learningAsset && !audioAsset && !sightAsset && relative !== BASICS_HOME_ICON) return;
  event.respondWith((async () => {
    let network = null;
    try {
      // Preserve the original navigation Request rather than rebuilding it
      // with a cache mode override, which can fail on mobile browsers.
      network = await fetch(req);
      if (network.ok) {
        await saveResponse(navigation ? SHELL : techniqueAsset ? req : url.origin + url.pathname, network);
        return network;
      }
      if (network.status < 500) return network;
    } catch (_) {}
    // Never satisfy a versioned import with an older or unversioned response.
    const saved = techniqueAsset ? await caches.match(req, {cacheName:CACHE_NAME}) : await savedResponse(req,navigation);
    return saved || unavailable(navigation);
  })().catch(() => unavailable(navigation)));
});
