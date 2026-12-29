import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { assertInput, InputError } from './resume.mjs'

// Reuse the same visible-card reader as the optional extension, in a local
// scope. Never accept code, selectors, or navigation targets from the page.
const reader = readFileSync(new URL('../extension/list.js', import.meta.url), 'utf8')

export function listOperation(target, signature) {
  const url = new URL(target)
  const city = url.searchParams.get('city')
  const query = url.searchParams.get('query')
  assertInput(
    url.origin === 'https://www.zhipin.com' &&
      url.pathname === '/web/geek/jobs' &&
      !url.username &&
      !url.password &&
      !url.hash &&
      [...url.searchParams].length === 2 &&
      /^\d{9}$/.test(city) &&
      !!query,
    '请重新选择搜索城市和职位词。',
  )
  return (
    '((globalThis,city,query,key)=>{\n' +
    reader +
    String.raw`
    const url = new URL(location.href)
    const area = /^\/c(\d{9})\/?$/.exec(url.pathname)?.[1]
    const params = url.searchParams
    // BOSS can land on the current location's default feed after QR login.
    // Report only a signal, never its unrelated cards or a link to follow.
    if (url.href==='https://www.zhipin.com/web/geek/jobs' ||
        url.href==='https://www.zhipin.com/web/geek/jobs/') {
      const current = globalThis.zhBossList.inspect()
      if (current.state==='ready' && current.items.length) return {state:'lostSearch'}
      return {state:current.state==='empty' ? 'changed' : current.state}
    }
    if(url.origin !== 'https://www.zhipin.com'||url.username||url.password||
       (!area && !/^\/web\/geek\/jobs?\/?$/.test(url.pathname)))
      return {state:'changed'}
    const list = globalThis.zhBossList
    if((area && area!==city) || (!area && !params.has('city')) ||
       (params.has('city') && params.get('city')!==city) ||
       params.getAll('city').length>1 || params.getAll('query').length!==1 || params.get('query')!==query) {
      // A login redirect can strip the search terms while a prompt is visible.
      // Check the gate only. Do not read or advance another city's jobs.
      const state = list.checkGate()
      return {state:['login','verify','limit'].includes(state) ? state : 'changed'}
    }
    return key===null ? list.inspect() : list.advance(key)
  })({},${JSON.stringify(city)},${JSON.stringify(query)},${JSON.stringify(signature ?? null)})`
  )
}

// One child process per active search, bound to stdin/stdout. No TCP debugging
// port, no access to daily browser profiles, no navigation outside BOSS.
export async function openView(priv, prepare) {
  let exe
  try {
    const build = prepare || (await import('./webview-build.mjs')).prepareJobView
    exe = await build(priv)
  } catch (e) {
    throw new InputError(e.message || '内置窗口准备失败，请检查网络后再试。')
  }
  const child = spawn(exe, [resolve(priv, 'job-view-profile')], {
    cwd: resolve(priv),
    stdio: ['pipe', 'pipe', 'ignore'],
    windowsHide: false,
  })
  const stream = createInterface({ input: child.stdout, crlfDelay: Infinity })
  let waiting,
    closed = false
  function close() {
    if (closed) return
    closed = true
    waiting?.({ state: 'closed' })
    if (child.stdin.writable) child.stdin.end('{"action":"close"}\n')
    const force = setTimeout(() => {
      if (child.exitCode === null) child.kill()
    }, 4000)
    force.unref()
    child.once('exit', () => clearTimeout(force))
  }
  child.once('error', close)
  child.once('exit', close)
  child.stdin.on('error', close)
  stream.on('line', (line) => {
    if (!waiting || line.length > 400000) return close()
    try {
      const result = JSON.parse(line)
      if (!result || typeof result.state !== 'string') return close()
      waiting(result)
    } catch {
      close()
    }
  })
  function request(data) {
    if (closed) return Promise.resolve({ state: 'closed' })
    if (waiting) return Promise.resolve({ state: 'loading' })
    return new Promise((resolve) => {
      const timer = setTimeout(close, data ? 9000 : 24000)
      waiting = (result) => {
        waiting = null
        clearTimeout(timer)
        resolve(result)
      }
      if (data) child.stdin.write(JSON.stringify(data) + '\n')
    })
  }
  const ready = await request()
  if (ready.state !== 'connected') {
    close()
    throw new InputError('内置窗口启动失败，请检查 Microsoft Edge WebView2 运行时。')
  }
  return { request, close }
}

// Navigation prechecks must not pass unrelated list items to the dashboard.
function navigationState({ state, minimized }) {
  return minimized === true ? { state, minimized } : { state }
}

export class JobView {
  constructor(priv, plan, launch = openView) {
    Object.assign(this, { priv, plan, launch })
    this.closed = false
    this.index = -1
  }
  close() {
    this.closed = true
    this.wake?.()
    this.host?.close()
  }
  async command({ op, url, signature, ms }) {
    if (this.closed) return { state: 'closed' }
    if (op === 'focus') return this.host?.request({ action: 'focus' }) || { state: 'loading' }
    assertInput(['open', 'read', 'advance', 'restore', 'wait'].includes(op), '无效的窗口操作。')
    assertInput(!this.busy, '请等待当前页面读取完成。')
    this.busy = true
    try {
      // A background dashboard can have its short JavaScript timers
      // suspended. This wait runs on the local service and never touches BOSS.
      if (op === 'wait') {
        assertInput(Number.isInteger(ms) && ms > 0 && ms <= 1600, '等待时间超出范围。')
        await new Promise((resolve) => {
          const timer = setTimeout(resolve, ms)
          this.wake = () => {
            clearTimeout(timer)
            resolve()
          }
        })
        this.wake = null
        return { state: this.closed ? 'closed' : 'elapsed' }
      }
      if (op === 'open') {
        const next = this.plan[this.index + 1]
        assertInput(next && next.url === url, '职位页与本次搜索计划不一致。')
        listOperation(next.url)
        if (!this.host) {
          this.host = await this.launch(this.priv)
          if (this.closed) {
            this.host.close()
            return { state: 'closed' }
          }
        } else if (this.index >= 0) {
          const page = await this.read()
          if (!['ready', 'empty', 'lostSearch'].includes(page.state)) return navigationState(page)
        }
        if (this.closed) return { state: 'closed' }
        const result = await this.host.request({ action: 'open', url: next.url })
        if (result.state === 'opened') this.index++
        return result
      }
      assertInput(this.index >= 0, '请先打开职位页。')
      if (op === 'restore') {
        // Check the page again immediately before navigating. A challenge
        // may have appeared since the dashboard first detected the redirect.
        const current = await this.read()
        if (this.closed) return { state: 'closed' }
        if (current.state !== 'lostSearch') return navigationState(current)
        if (this.restoredIndex === this.index) return { state: 'repeatedReset' }
        const result = await this.host.request({ action: 'open', url: this.plan[this.index].url })
        if (result.state === 'opened') this.restoredIndex = this.index
        return result
      }
      if (op === 'advance')
        assertInput(
          typeof signature === 'string' && signature.length <= 20000,
          '无法核对当前列表。',
        )
      return await this.read(op === 'advance' ? signature : undefined)
    } finally {
      this.busy = false
    }
  }
  read(key) {
    return this.host.request({
      action: key === undefined ? 'read' : 'advance',
      script: listOperation(this.plan[this.index].url, key),
    })
  }
}
