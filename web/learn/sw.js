// Keep Why Not That working offline: the app shell, the curriculum and every
// written lesson are cached on install.
//
// The site is shared with the tape library and the games, so only caches
// carrying this app's prefix are ever cleared.

const PREFIX = 'whynotthat-';
const VERSION = `${PREFIX}v2`;
const SHELL = [
  './',
  './index.html',
  './styles.css',
  './manifest.webmanifest',
  './js/app.js',
  './js/ui.js',
  './js/md.js',
  './js/lesson.js',
  './js/store.js',
  './js/player.js',
  './js/tutor.js',
  './js/tutorsheet.js',
  './js/logo.js',
  '../js/font.js',
  './icons/icon.svg',
  './icons/icon-32.png',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './content/curriculum.json',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(VERSION)
      .then(async (cache) => {
        await Promise.allSettled(SHELL.map((url) => cache.add(url)));
        // Every lesson the curriculum lists as written.
        try {
          const res = await fetch('./content/curriculum.json');
          const { sessions } = await res.json();
          await Promise.allSettled(sessions.filter((s) => s.file).map((s) => cache.add(`./content/sessions/${s.file}`)));
        } catch {
          /* offline during install: lessons cache as they are opened */
        }
      })
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  // Only this site; the Claude API and claude.ai go straight to the network.
  if (url.origin !== location.origin) return;

  // The page, the curriculum and lessons: network first so new lessons show
  // up at once, with the cached copy when offline.
  const fresh = request.mode === 'navigate' || url.pathname.includes('/content/');
  if (fresh) {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            const key = request.mode === 'navigate' ? './index.html' : request;
            caches.open(VERSION).then((cache) => cache.put(key, copy));
          }
          return res;
        })
        .catch(() => caches.match(request.mode === 'navigate' ? './index.html' : request, { ignoreSearch: true })),
    );
    return;
  }

  // Code, styles and icons: from the cache, refreshed in the background.
  event.respondWith(
    caches.match(request).then((hit) => {
      const net = fetch(request)
        .then((res) => {
          if (res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(VERSION).then((cache) => cache.put(request, copy));
          }
          return res;
        })
        .catch(() => hit);
      return hit || net;
    }),
  );
});
