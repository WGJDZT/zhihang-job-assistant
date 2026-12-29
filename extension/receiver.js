;(() => {
  if (window !== top || location.origin !== 'https://www.zhipin.com') return
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id || sender.tab || message?.channel !== 'zhihang-list') return
    const { action, city, query, signature } = message
    if (!['read', 'advance'].includes(action)) return
    const { pathname, searchParams } = new URL(location.href)
    const area = pathname.match(/^\/c(\d{9})\/?$/)?.[1]
    const cities = searchParams.getAll('city')
    const queries = searchParams.getAll('query')
    if (
      (!area && !/^\/web\/geek\/jobs?\/?$/.test(pathname)) ||
      (area && area !== city) ||
      (!area && !cities.length) ||
      cities.length > 1 ||
      (cities.length && cities[0] !== city) ||
      queries.length !== 1 ||
      queries[0] !== query
    )
      return respond({ state: 'changed' })
    try {
      const page = globalThis.zhBossList.inspect()
      if (action === 'read' || page.state !== 'ready') return respond(page)
      // If a page appended rows by itself, let the dashboard sync them first.
      const actual = JSON.stringify(page.items.map((j) => j.url || [j.title, j.company, j.city]))
      if (actual !== signature) return respond({ state: 'changed' })
      respond(globalThis.zhBossList.advance())
    } catch {
      respond({ state: 'unknown' })
    }
  })
})()
