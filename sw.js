/* Service worker — بيخلّي الموقع يتثبّت كتطبيق ويفتح بسرعة.
   البيانات نفسها (Firebase) دايماً من النت، ومش بتتخزّن هنا. */
const CACHE = "study-battle-v3";
const SHELL = [
  "./",
  "index.html",
  "style.css",
  "script.js",
  "firebase-config.js",
  "manifest.json",
  "icons/icon-192.png",
  "icons/icon-512.png"
];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE).then(async (c) => {
      for (const item of SHELL) {
        try {
          await c.add(item);
        } catch (err) {
          // لو ملف واحد فشل، نكمّل باقي الملفات عشان التثبيت ما يقعش
        }
      }
      return self.skipWaiting();
    })
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // ملفات الموقع نفسه فقط. Firebase والخطوط وغيرها تعدّي عادي.
  if (url.origin !== location.origin) return;
  // الأحدث من النت أولاً، ولو مفيش نت نستخدم النسخة المخزّنة
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() =>
        caches.match(req).then((r) => r || (req.mode === "navigate" ? caches.match("index.html") : undefined))
      )
  );
});
