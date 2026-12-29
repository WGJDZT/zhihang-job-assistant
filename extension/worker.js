// Session storage survives MV3 worker suspension, but not a browser restart.
// A dashboard document owns one search tab. Never enumerate or adopt user tabs.
const dashboard = 'http://127.0.0.1:4318'
const boss = 'https://www.zhipin.com'
const queues = new Map()
const status = (state) => ({ state })
function address(value) {
  try {
    return new URL(value)
  } catch {
    return null
  }
}

function target(value) {
  if (typeof value !== 'string' || value.length > 750) return
  const url = address(value)
  if (!url) return
  const city = url.searchParams.get('city')
  const query = url.searchParams.get('query')
  if (
    url.origin !== boss ||
    url.username ||
    url.password ||
    url.hash ||
    url.pathname !== '/web/geek/jobs' ||
    [...url.searchParams].length !== 2 ||
    !/^\d{9}$/.test(city) ||
    !query ||
    !/^[\p{Script=Han}a-zA-Z0-9 +#./&()_-]{1,44}$/u.test(query) ||
    !/[\p{Script=Han}a-zA-Z]/u.test(query) ||
    /\/\/|微信|手机号码|电话|邮箱|身份证/.test(query) ||
    query
      .replace(/(?:asp)?\.net|(?:node|vue|react|next|nuxt|express|three)\.js/gi, '')
      .includes('.') ||
    query.replace(/\D/g, '').length >= 5
  )
    return
  return { city, query, url: boss + '/web/geek/jobs?' + new URLSearchParams({ city, query }) }
}

// Never forward the current address, redirects, or query parameters to the app.
function locationState(value) {
  const url = address(value)
  if (!url) return 'changed'
  const { origin, pathname, username, password } = url
  if (username || password || ![boss, 'https://login.zhipin.com'].includes(origin)) return 'changed'
  if (/\/(?:verify|security|captcha|challenge|safety-check)(?:[./_-]|$)/i.test(pathname))
    return 'verify'
  if (/\/(?:access-denied|forbidden|rate-limit)(?:[./]|$)/i.test(pathname)) return 'limit'
  if (
    origin === 'https://login.zhipin.com' ||
    /\/(?:login|signin|web\/user)(?:[./]|$)/i.test(pathname)
  )
    return 'login'
  if (!/^\/(?:web\/geek\/jobs?|c\d{9})\/?$/.test(pathname)) return 'changed'
}

async function handle(message, sender) {
  const { action, run, signature } = message
  if (action === 'ping') return { state: 'connected', version: 1 }
  if (typeof run !== 'string' || !/^[\w:-]{1,128}$/.test(run)) return status('unknown')
  const key = 'dashboard-' + sender.tab.id
  const storage = chrome.storage.session
  const prior = (await storage.get(key))[key]
  const session = prior?.owner === sender.documentId ? prior : null
  const next = action === 'open' && target(message.url)
  if (action === 'open' && !next) return status('unknown')
  if (session && session.run !== run) return status('closed')
  if (action === 'close') {
    if (session) await storage.remove(key)
    return status('closed')
  }
  if (!session) {
    if (!next) return status('closed')
    const tab = await chrome.tabs.create({
      url: next.url,
      active: false,
      windowId: sender.tab.windowId,
    })
    await storage.set({
      [key]: { owner: sender.documentId, run, tabId: tab.id, city: next.city, query: next.query },
    })
    return status('opened')
  }
  const tab = await chrome.tabs.get(session.tabId).catch(() => null)
  if (!tab) {
    await storage.remove(key)
    return status('closed')
  }
  const blocked = locationState(tab.url)
  if (action === 'focus') {
    if (blocked === 'changed' || (tab.pendingUrl && locationState(tab.pendingUrl) === 'changed'))
      return status('changed')
    await chrome.tabs.update(tab.id, { active: true })
    await chrome.windows.update(tab.windowId, { focused: true })
    return status('focused')
  }
  if (tab.status === 'loading' || tab.pendingUrl) return status('loading')
  if (blocked) return status(blocked)
  if (action === 'advance' && (typeof signature !== 'string' || signature.length > 20000))
    return status('changed')
  const page = await chrome.tabs
    .sendMessage(
      tab.id,
      {
        channel: 'zhihang-list',
        action: next ? 'read' : action,
        city: session.city,
        query: session.query,
        signature,
      },
      { frameId: 0 },
    )
    .catch(() => null)
  if (!page) return status('loading')
  if (!next || !['ready', 'empty'].includes(page.state)) return page
  // Reaching the next group must never dismiss a challenge or replace a
  // different page the user navigated to while the request was in flight.
  const current = await chrome.tabs.get(tab.id)
  if (current.url !== tab.url || current.status === 'loading' || current.pendingUrl)
    return status('changed')
  await chrome.tabs.update(tab.id, { url: next.url })
  await storage.set({ [key]: { ...session, city: next.city, query: next.query } })
  return status('opened')
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (
    sender.id !== chrome.runtime.id ||
    !sender.tab ||
    sender.frameId !== 0 ||
    sender.origin !== dashboard ||
    sender.url?.split(/[?#]/)[0] !== dashboard + '/' ||
    !sender.documentId ||
    sender.documentLifecycle !== 'active' ||
    sender.tab.incognito ||
    !['ping', 'open', 'read', 'advance', 'close', 'focus'].includes(message?.action)
  )
    return
  const key = sender.tab.id
  const previous = queues.get(key) || Promise.resolve()
  const task = previous.then(() => handle(message, sender)).catch(() => status('unknown'))
  queues.set(key, task)
  task.then((result) => {
    if (queues.get(key) === task) queues.delete(key)
    respond(result)
  })
  return true
})

chrome.tabs.onRemoved.addListener((tabId) => {
  chrome.storage.session.remove('dashboard-' + tabId)
})
