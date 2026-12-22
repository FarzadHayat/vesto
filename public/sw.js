const CACHE = 'vesto-v1'
/** Holds what another app shared until src/shop/shared.ts picks it up. The names must match the ones there. */
const SHARED = 'vesto-shared'
const SHELL = ['/', '/manifest.webmanifest', '/icon.svg']

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== SHARED).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (event.request.method === 'POST' && url.pathname === '/share') {
    event.respondWith(keepShared(event.request))
    return
  }
  if (event.request.method !== 'GET' || url.pathname.startsWith('/api/')) return
  if (url.pathname.startsWith('/media/thumbs/') || url.pathname.startsWith('/media/cutouts/')) {
    event.respondWith(
      caches.open(CACHE).then(async (cache) => {
        const hit = await cache.match(event.request)
        if (hit) return hit
        const res = await fetch(event.request)
        if (res.ok && res.type === 'basic' && (res.headers.get('content-type') || '').startsWith('image/')) {
          cache.put(event.request, res.clone())
        }
        return res
      }),
    )
    return
  }
  event.respondWith(
    fetch(event.request).catch(() => caches.match(event.request).then((r) => r || caches.match('/'))),
  )
})

/** The phone's share sheet sends a form. It stays on the phone: the page reads it and asks before anything is added. */
async function keepShared(request) {
  try {
    const form = await request.formData()
    await caches.delete(SHARED)
    const shelf = await caches.open(SHARED)
    const picture = form.get('picture')
    if (picture instanceof File && picture.size > 0) await shelf.put('/shared/picture', new Response(picture, { headers: { 'Content-Type': picture.type } }))
    const words = ['url', 'text', 'title'].map((name) => form.get(name)).filter((value) => typeof value === 'string').join(' ')
    await shelf.put('/shared/words', new Response(words))
  } catch {
    // The page says that nothing arrived
  }
  return Response.redirect('/?shared', 303)
}
