/*
 * Service worker do BOM NEGÓCIO.
 * Regra de segurança: só guarda arquivos PÚBLICOS do próprio site (o app em si:
 * HTML, JS, CSS, ícones). Nada vindo do Supabase ou de outra origem é guardado,
 * então nenhum dado financeiro de um usuário fica no aparelho para o próximo.
 */
const VERSION = 'bn-v1'
const SHELL = `${VERSION}-shell`
const ASSETS = `${VERSION}-assets`
const MAX_ASSETS = 80

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL).then((c) => c.addAll(['/', '/manifest.webmanifest', '/favicon.svg'])).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (!key.startsWith(VERSION)) await caches.delete(key)
    await self.clients.claim()
  })())
})

async function trim(cache) {
  const keys = await cache.keys()
  for (const k of keys.slice(0, Math.max(0, keys.length - MAX_ASSETS))) await cache.delete(k)
}

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return // Supabase, Asaas, analytics: sempre rede.

  // Páginas: rede primeiro (versão nova assim que publicada); sem internet, o app salvo.
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const res = await fetch(req)
        if (res.ok) (await caches.open(SHELL)).put('/', res.clone())
        return res
      } catch {
        return (await caches.match('/')) ?? Response.error()
      }
    })())
    return
  }

  // Arquivos com hash no nome nunca mudam: cache primeiro.
  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icons/')) {
    event.respondWith((async () => {
      const cached = await caches.match(req)
      if (cached) return cached
      const res = await fetch(req)
      if (res.ok) {
        const cache = await caches.open(ASSETS)
        await cache.put(req, res.clone())
        trim(cache)
      }
      return res
    })())
  }
})
