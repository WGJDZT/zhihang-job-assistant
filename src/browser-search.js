// The dashboard owns the search loop. The extension only performs one bounded
// operation on its own results tab per request. Closing this page ends the loop.
export function extensionRequest(action, data = {}, timeout = 6000) {
  return new Promise((resolve) => {
    const id = crypto.randomUUID()
    const origin = location.origin
    function finish(result) {
      clearTimeout(timer)
      window.removeEventListener('message', receive)
      resolve(result)
    }
    function receive(event) {
      if (event.source !== window || event.origin !== origin) return
      const msg = event.data
      if (
        msg?.source === 'zhihang-extension' &&
        msg.id === id &&
        typeof msg.result?.state === 'string'
      )
        finish(msg.result)
    }
    const timer = setTimeout(() => finish({ state: 'unavailable' }), timeout)
    window.addEventListener('message', receive)
    window.postMessage({ source: 'zhihang-app', id, action, ...data }, origin)
  })
}

const reasons = {
  verify: '官网需要验证。请在职位页自行完成，回到这里点「继续任务」。',
  login: '官网要求登录后才能继续。已保存的岗位可继续筛选，也可以停止搜索。',
  limit: '官网提示访问受限。请停止搜索，等官网恢复后再操作。',
  unknown: '官网暂未显示可识别的职位。请查看职位页，其他平台的结果仍可筛选。',
  changed: '官网页面为空白或已切换。请查看职位页，其他平台的结果仍可筛选。',
  closed: '职位页已关闭，请停止本轮后重新搜索。',
  unavailable: '未收到浏览器扩展的回复。请检查扩展，必要时停止本轮并刷新助手。',
  pause: '搜索已暂停，已同步的岗位仍可筛选。',
}
const signature = (items) => JSON.stringify(items.map((j) => j.url || [j.title, j.company, j.city]))
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const stopped = Symbol('stopped')

export class BrowserSearch {
  constructor({ send = extensionRequest, wait = sleep, progress, save }) {
    Object.assign(this, { send, wait, progress, save })
    this.current = {}
    this.stopped = false
  }
  update(status) {
    this.current = { ...this.current, ...status }
    this.progress(this.current)
  }
  pause(reason = 'pause') {
    if (this.hold || this.stopped) return
    this.hold = new Promise((resolve) => {
      this.wake = resolve
    })
    this.update({
      phase: 'paused',
      running: false,
      reason,
      note: reasons[reason] || reasons.unknown,
    })
  }
  resume() {
    if (!this.hold) return
    this.hold = null
    this.wake()
    this.update({ phase: 'working', running: true, reason: '', note: '正在重新核对当前职位页…' })
  }
  stop() {
    this.stopped = true
    this.wake?.()
    this.update({
      phase: 'stopping',
      running: true,
      reason: '',
      note: '正在结束搜索，保留已保存的岗位…',
    })
  }
  async check() {
    while (this.hold && !this.stopped) await this.hold
    if (this.stopped) throw stopped
  }
  async request(action, payload = {}) {
    await this.check()
    const result = await this.send(action, { run: this.run, ...payload })
    await this.check()
    return result
  }
  async blocked(state) {
    this.pause(state)
    await this.check()
  }
  async open(url) {
    for (let i = 0; ; i++) {
      const { state } = await this.request('open', { url })
      if (state === 'opened') return
      if (state === 'loading' && i < 12) await this.wait(500)
      else {
        await this.blocked(state)
        i = -1
      }
    }
  }
  async collect(previous) {
    let last = '',
      unchanged = 0,
      polls = 0
    while (true) {
      const result = await this.request('read')
      if (result.state === 'ready' || result.state === 'empty') {
        const items = result.state === 'empty' ? [] : result.items
        if (
          !Array.isArray(items) ||
          items.length > 50 ||
          items.some((j) => !j || typeof j.title !== 'string')
        ) {
          await this.blocked('unknown')
          continue
        }
        const key = signature(items)
        if (key === previous) {
          if (++unchanged >= 14) return null
        } else if (key === last) return { items, key }
        else unchanged = 0
        last = key
      } else if (result.state !== 'loading') {
        await this.blocked(result.state)
        last = ''
        polls = unchanged = 0
        continue
      } else last = ''
      if (++polls >= 30) {
        await this.blocked('unknown')
        polls = unchanged = 0
        last = ''
      }
      await this.wait(550)
    }
  }
  async advance(key) {
    while (true) {
      const { state } = await this.request('advance', { signature: key })
      if (state === 'end') return false
      // A new batch may already have appeared while the previous one was saved.
      // In that case read first. Never send another click after a lost reply.
      if (['advanced', 'changed', 'loading'].includes(state)) return true
      await this.blocked(state)
      if (state === 'unavailable') return true
    }
  }
  async execute({ run, plan, maxPages }) {
    this.run = run
    try {
      for (let index = 0; index < plan.length; index++) {
        const { url, keyword, city } = plan[index]
        await this.check()
        this.update({
          phase: 'working',
          running: true,
          reason: '',
          position: index,
          total: plan.length,
          note: '正在打开 ' + city + ' · ' + keyword,
        })
        await this.open(url)
        const seen = new Set()
        let previous = ''
        for (let page = 1; page <= maxPages; page++) {
          await this.check()
          this.update({ note: city + ' · ' + keyword + ' · 第 ' + page + ' 页，正在同步可见岗位…' })
          const result = await this.collect(previous)
          if (!result) break
          const items = result.items.filter((j) => {
            const id = j.url || JSON.stringify([j.title, j.company, j.city])
            if (seen.has(id)) return false
            seen.add(id)
            return true
          })
          if (page > 1 && !items.length) break
          await this.check()
          await this.save({ run, index, page, items })
          if (!items.length || page === maxPages) break
          previous = result.key
          await this.wait(1200)
          if (!(await this.advance(previous))) break
        }
        if (index + 1 < plan.length) await this.wait(1600)
      }
      return !this.stopped
    } catch (e) {
      if (e !== stopped) throw e
      return false
    } finally {
      void Promise.resolve(this.send('close', { run })).catch(() => {})
    }
  }
}
