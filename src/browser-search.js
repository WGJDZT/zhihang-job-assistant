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
  minimized: '后台同步等待官网更新超时，已保留进度。点「还原并继续」可从当前页接着搜。',
  changed: '职位页与原搜索不一致。请返回原搜索页，或停止后重新搜岗。',
  lostSearch: 'BOSS 返回了默认职位列表。点「恢复原搜索」可回到原城市和关键词，已保存的岗位会保留。',
  closed: '职位页已关闭，请停止本轮后重新搜索。',
  unavailable: '未收到浏览器扩展的回复。请检查扩展，必要时停止本轮并刷新助手。',
  pause: '搜索已暂停，已同步的岗位仍可筛选。',
}
const signature = (items) => JSON.stringify(items.map((j) => j.url || [j.title, j.company, j.city]))
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const stopped = Symbol('stopped')
const lostSearch = Symbol('lostSearch')
const pageInterval = 1200
const groupInterval = 1600
const unchangedTimeout = 7150
const loadTimeout = 16500

export class BrowserSearch {
  constructor({
    send = extensionRequest,
    wait = sleep,
    progress,
    save,
    now = () => performance.now(),
  }) {
    Object.assign(this, { send, wait, progress, save, now })
    this.lastNavigation = -Infinity
    this.resumes = 0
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
    this.resumes++
    this.continued = true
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
    // Preserve the minimum interval between actual navigations. Rendering,
    // validation and saving count towards it, as does a failed end-of-list check.
    if (action === 'open' || action === 'advance' || action === 'restore') {
      const gap = action === 'advance' ? pageInterval : groupInterval
      const remaining = Math.ceil(gap - (this.now() - this.lastNavigation))
      if (remaining > 0) {
        await this.wait(remaining)
        await this.check()
      }
    }
    const result = await this.send(action, { run: this.run, ...payload })
    if (
      ['advanced', 'opened'].includes(result.state) ||
      (action === 'advance' && ['unavailable', 'loading'].includes(result.state))
    )
      this.lastNavigation = this.now()
    await this.check()
    if (result.state === 'lostSearch' && (action === 'read' || action === 'advance'))
      throw lostSearch
    return result
  }
  async blocked(state) {
    this.pause(state)
    await this.check()
  }
  async waitForNavigation(action, payload, delay, retries) {
    let wasMinimized = false,
      resumes = this.resumes,
      started,
      waited = 0
    while (true) {
      const { state, minimized } = await this.request(action, payload)
      if (state !== 'loading') return state
      if (started === undefined || resumes !== this.resumes || (wasMinimized && !minimized)) {
        resumes = this.resumes
        started = this.now()
        waited = 0
      }
      wasMinimized = !!minimized
      if (minimized) {
        if (Math.max(waited, this.now() - started) >= loadTimeout) return 'minimized'
      } else if (waited >= retries * delay) return 'loading'
      await this.wait(delay)
      waited += delay
    }
  }
  async open(url) {
    while (true) {
      const state = await this.waitForNavigation('open', { url }, 500, 12)
      if (state === 'opened') return
      await this.blocked(state)
    }
  }
  async collect(previous) {
    let resumes = this.resumes,
      wasMinimized = false,
      last = '',
      waited = 0,
      start = this.now(),
      unchangedSince = null,
      slow = false
    while (true) {
      if (this.hold) await this.check()
      const beforeRead = this.resumes
      const result = await this.request('read')
      if (beforeRead !== this.resumes) continue
      // A manually restored window may still show the previous list for one
      // frame. Restart the timers but handle any challenge in this very read.
      if (resumes !== this.resumes || (wasMinimized && !result.minimized)) {
        resumes = this.resumes
        last = ''
        start = this.now()
        unchangedSince = null
        waited = 0
        slow = false
      }
      wasMinimized = !!result.minimized
      const elapsed = Math.max(waited, this.now() - start)
      let delay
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
          unchangedSince ??= elapsed
          const sameFor = elapsed - unchangedSince
          const rendering =
            result.minimized === true && result.rendering === true && items.length > 0
          if (sameFor >= unchangedTimeout && (!result.minimized || rendering)) return null
          delay = sameFor < 500 ? 180 : sameFor < 1500 ? 320 : 550
        } else if (key === last) return { items, key }
        else {
          unchangedSince = null
          // Wait longer for an empty or partially populated list.
          delay = items.length < 3 ? 550 : 240
        }
        last = key
      } else if (result.state !== 'loading') {
        await this.blocked(result.state)
        continue
      } else {
        last = ''
        unchangedSince = null
        delay = elapsed < 500 ? 170 : elapsed < 1800 ? 300 : 550
      }
      if (elapsed >= loadTimeout) {
        await this.blocked(result.minimized ? 'minimized' : 'unknown')
        continue
      }
      if (!slow && elapsed >= 3500) {
        slow = true
        this.update({
          note: result.minimized
            ? '正在后台同步，等待官网更新职位。已同步的岗位可先筛选。'
            : unchangedSince !== null
              ? '正在等下一页出现新岗位，列表持续不变时会转到下一组。'
              : '正在等待官网加载职位，已同步的岗位可先筛选。',
        })
      }
      await this.wait(delay)
      waited += delay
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
  async restore(label) {
    if (!this.continued) await this.blocked('lostSearch')
    while (true) {
      await this.check()
      this.update({ note: '正在恢复原搜索 · ' + label })
      const state = await this.waitForNavigation('restore', {}, 550, 29)
      if (state === 'opened') return true
      if (state === 'ready' || state === 'empty') return false
      if (state === 'repeatedReset')
        throw Error('BOSS 再次返回默认列表。已停止本轮搜索，已收录的岗位仍可查看。')
      await this.blocked(state === 'loading' ? 'unknown' : state)
    }
  }
  async group({ run, index, maxPages, label }) {
    const seen = new Set()
    let previous = '',
      page = 1,
      saved = 0,
      restored = false
    while (page <= maxPages) {
      await this.check()
      const replay = page <= saved
      this.update({
        note:
          label + ' · 第 ' + page + (replay ? ' 页，正在恢复翻页进度…' : ' 页，正在同步可见岗位…'),
      })
      let result
      try {
        if (page > 1) {
          if (!(await this.advance(previous))) return
        }
        result = await this.collect(previous)
      } catch (e) {
        if (e !== lostSearch) throw e
        if (restored) throw Error('BOSS 再次返回默认列表。已停止本轮搜索，已收录的岗位仍可查看。')
        if (await this.restore(label)) {
          restored = true
          previous = ''
          page = 1
        }
        continue
      }
      if (!result) return
      const items = result.items.filter((j) => {
        const id = j.url || JSON.stringify([j.title, j.company, j.city])
        if (seen.has(id)) return false
        seen.add(id)
        return true
      })
      // Seeking after login must use fresh page signatures. Never resubmit
      // already committed pages or move the server's cursor backwards.
      if (!replay) {
        if (page > 1 && !items.length) return
        await this.check()
        await this.save({ run, index, page, items })
        saved = page
      }
      if (!result.items.length) return
      previous = result.key
      page++
    }
  }
  async execute({ run, plan, maxPages }) {
    this.run = run
    try {
      for (let index = 0; index < plan.length; index++) {
        const { url, keyword, city } = plan[index]
        this.continued = false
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
        await this.group({ run, index, maxPages, label: city + ' · ' + keyword })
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
