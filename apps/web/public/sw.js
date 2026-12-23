// Opens the app from its saved copy, with or without a connection. Usage data is never cached here; the page stores its own copy.
const CACHE = 'gauge-v2'

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  )
})

/** Saves a page only after every script and style it needs is saved, so an offline start is never missing one. */
async function savePage(response) {
  const html = await response.clone().text()
  const cache = await caches.open(CACHE)
  const files = new Set(html.match(/\/_next\/static\/[^"'\\\s<>]+/g))
  await Promise.all([...files].map(async (file) => (await cache.match(file)) ?? cache.add(file)))
  await cache.put('/', response)
}

/** The saved page right away. A new deployment is fetched behind it and shows the next time the app opens. */
async function openPage(event) {
  const fresh = fetch(event.request)
  event.waitUntil(fresh.then((response) => (response.ok ? savePage(response.clone()) : undefined)).catch(() => {}))
  return (await caches.match('/')) ?? fresh
}

async function cacheFirst(request) {
  const hit = await caches.match(request)
  if (hit) return hit
  const response = await fetch(request)
  if (response.ok) await (await caches.open(CACHE)).put(request, response.clone())
  return response
}

async function networkFirst(request) {
  try {
    const response = await fetch(request)
    if (response.ok) await (await caches.open(CACHE)).put(request, response.clone())
    return response
  } catch {
    return (await caches.match(request)) ?? Response.error()
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return
  if (request.mode === 'navigate') {
    if (url.pathname === '/') event.respondWith(openPage(event))
  } else if (url.pathname.startsWith('/_next/static/')) event.respondWith(cacheFirst(request)) // names change with the content
  else event.respondWith(networkFirst(request))
})
