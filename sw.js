// Офлайн-кэш.
// Файлы приложения: сначала сеть (не дольше 3 секунд), без сети — сохранённая копия.
// Библиотека Firebase (gstatic) лежит в отдельном кэше LIB: он НЕ стирается при обновлении версии,
// поэтому после первой загрузки приложению не нужен доступ к серверам Google (VPN) для запуска.
// Запросы к самому облаку (Firestore, вход) не трогаем.
const CACHE = 'kassa-v27';
const LIB = 'kassa-lib-10.12.2'; // менять только вместе с версией SDK в sync.js
const SDK = 'https://www.gstatic.com/firebasejs/10.12.2/';
const LIB_FILES = ['firebase-app.js', 'firebase-auth.js', 'firebase-firestore.js'].map(f => SDK + f);
const FILES = ['./', './index.html', './boss.html', './app.css?v=27', './app.js?v=27', './sync.js?v=27', './firebase-config.js?v=27',
  './manifest.webmanifest', './boss.webmanifest', './icon.svg', './icon-boss.svg', './icon-180.png', './icon-boss-180.png'];
const NET_WAIT = 3000;

self.addEventListener('install', e => {
  e.waitUntil(Promise.all([
    caches.open(CACHE).then(c => c.addAll(FILES)),
    // Библиотеку пробуем сохранить заранее; если Google недоступен — не страшно, сохраним при первой загрузке
    caches.open(LIB).then(c => Promise.all(LIB_FILES.map(u => c.match(u).then(hit => hit || c.add(u))))).catch(() => {}),
  ]));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys =>
    Promise.all(keys.filter(k => k !== CACHE && k !== LIB).map(k => caches.delete(k)))));
  self.clients.claim();
});

// Библиотека Firebase с фиксированной версией не меняется — берём из кэша, сеть только если её там нет
function libFirst(req) {
  return caches.open(LIB).then(c => c.match(req).then(hit => hit || fetch(req).then(r => {
    if (r.ok) c.put(req, r.clone());
    return r;
  })));
}

// Сеть, но не дольше NET_WAIT: если сеть медленная и есть копия — отдаём копию, свежий файл всё равно сохраним
function netFirst(req, url) {
  const fallback = () => caches.match(req).then(r => r || caches.match(url.pathname.endsWith('boss.html') ? './boss.html' : './index.html'));
  const net = fetch(req).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
    return r;
  });
  return new Promise(resolve => {
    let done = false;
    const finish = r => { if (!done && r) { done = true; resolve(r); } };
    const timer = setTimeout(() => fallback().then(r => r ? finish(r) : null), NET_WAIT);
    net.then(r => { clearTimeout(timer); finish(r); })
      .catch(() => { clearTimeout(timer); fallback().then(r => finish(r || Response.error())); });
  });
}

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.href.startsWith(SDK)) { e.respondWith(libFirst(e.request)); return; }
  if (url.origin !== location.origin) return;
  e.respondWith(netFirst(e.request, url));
});
