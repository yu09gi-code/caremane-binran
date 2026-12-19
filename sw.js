/* ケアマネ便利帳 オフライン用サービスワーカー
   ・ページ本体は「通信が使えれば最新を取りに行き、だめなら保存してある版」を表示
   ・アイコンやフォントは一度読んだら端末に保存して使う
   中身を大きく変えたときは CACHE の番号を上げる */
const CACHE = 'cmb-v1';
const CORE = ['./', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(ks => Promise.all(ks.filter(k => k.startsWith('cmb-') && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function page(e) {
  const fromCache = () => caches.match('./');
  const net = fetch(e.request.url, { cache: 'no-cache' }).then(res => {
    if (res.ok) { const cp = res.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put('./', cp))); }
    return res;
  });
  e.waitUntil(net.catch(() => {}));
  return new Promise(resolve => {
    let done = false;
    const finish = r => { if (!done) { done = true; clearTimeout(t); resolve(r); } };
    // 通信が4秒たっても返らなければ、保存してある版を先に出す
    const t = setTimeout(async () => { const m = await fromCache(); if (m) finish(m); }, 4000);
    net.then(finish).catch(async () => finish((await fromCache()) || Response.error()));
  });
}

self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const u = new URL(r.url);
  const same = u.origin === self.location.origin;
  if (r.mode === 'navigate' || (same && (u.pathname.endsWith('/') || u.pathname.endsWith('/index.html')))) {
    e.respondWith(page(e));
    return;
  }
  if (same || u.hostname === 'fonts.googleapis.com' || u.hostname === 'fonts.gstatic.com') {
    e.respondWith(caches.match(r).then(m => m || fetch(r).then(res => {
      if (res.ok || res.type === 'opaque') { const cp = res.clone(); caches.open(CACHE).then(c => c.put(r, cp)); }
      return res;
    })));
  }
});
