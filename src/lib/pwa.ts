/** Registra o service worker (só no build de produção, para não atrapalhar o desenvolvimento). */
export function registerServiceWorker() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => { /* sem SW o app continua funcionando online */ })
  })
}
