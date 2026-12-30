// Permite abrir el escáner sin internet. Solo guarda la pantalla de la puerta, sus archivos y los carteles:
// la lista de personas la guarda lib/offline.ts, y las demás pantallas siempre van al servidor.
const PAGE = 'puerta-pantalla';
const FILES = 'puerta-archivos';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

const isFile = (url) => url.origin === location.origin && (url.pathname.startsWith('/_next/static/') || url.pathname === '/api/poster');

/** Con muchas versiones acumuladas, se quedan solo los archivos de la actual. */
async function trim(urls) {
  const c = await caches.open(FILES);
  const keys = await c.keys();
  if (keys.length > 120) for (const k of keys) if (!urls.includes(k.url)) await c.delete(k);
}
async function page(req) {
  const c = await caches.open(PAGE);
  const saved = await c.match('/puerta');
  try {
    // Con mala cobertura no se espera más de 4 segundos si ya hay una pantalla guardada.
    const res = await (saved ? Promise.race([fetch(req), new Promise((_, no) => setTimeout(() => no(new Error('lento')), 4000))]) : fetch(req));
    if (res.ok && !res.redirected && res.type === 'basic') await c.put('/puerta', res.clone());
    // Ha caducado la sesión o ya no tiene permiso: la pantalla guardada no vale.
    else if (res.type === 'opaqueredirect') await c.delete('/puerta');
    else if (saved && res.status >= 500) return saved;
    return res;
  } catch (e) {
    if (saved) return saved;
    throw e;
  }
}
async function file(req) {
  const hit = await caches.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) await (await caches.open(FILES)).put(req, res.clone());
  return res;
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (e.request.mode === 'navigate') {
    if (url.pathname === '/puerta') return e.respondWith(page(e.request));
    // Sin internet, cualquier otra pantalla lleva al escáner si está guardado.
    return e.respondWith(fetch(e.request).catch(async (err) => {
      if (await caches.match('/puerta')) return Response.redirect('/puerta');
      throw err;
    }));
  }
  if (isFile(url)) e.respondWith(file(e.request));
});

self.addEventListener('message', (e) => {
  if (e.data?.type !== 'keep') return;
  e.waitUntil((async () => {
    const c = await caches.open(FILES);
    for (const u of e.data.urls) {
      if (isFile(new URL(u)) && !(await c.match(u))) await c.add(u).catch(() => {});
    }
    const res = await fetch('/puerta', { redirect: 'manual' }).catch(() => null);
    if (res?.ok) await (await caches.open(PAGE)).put('/puerta', res);
    await trim(e.data.urls);
  })());
});
