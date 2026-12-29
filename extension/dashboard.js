// The local page keeps its own authenticated API connection. No local keys,
// cookies, resume, or other page data are sent to the service worker.
;(() => {
  const origin = 'http://127.0.0.1:4318'
  if (window !== top || location.origin !== origin || location.pathname !== '/') return
  const actions = new Set(['ping', 'open', 'read', 'advance', 'focus', 'close'])
  window.addEventListener('message', async (event) => {
    if (event.source !== window || event.origin !== origin || event.data?.source !== 'zhihang-app')
      return
    if (!document.getElementById('root') || !document.querySelector('meta[name="zh-csrf"]')) return
    const { id, action, run, url, signature } = event.data
    if (typeof id !== 'string' || !/^[\w:-]{1,128}$/.test(id) || !actions.has(action)) return
    const request = { action, run }
    if (action === 'open') request.url = url
    if (action === 'advance') request.signature = signature
    try {
      const result = await chrome.runtime.sendMessage(request)
      window.postMessage({ source: 'zhihang-extension', id, result }, origin)
    } catch {
      // The extension may have been reloaded while this tab was open.
      if (action !== 'ping')
        window.postMessage({ source: 'zhihang-extension', id, result: { state: 'closed' } }, origin)
    }
  })
})()
