import { BossWindow, Pause } from './boss-window.mjs'
import { assertInput, InputError } from './resume.mjs'
import { bossSearchUrl } from './boss.mjs'
import { searchTerms } from './expand-keywords.mjs'
import { defaults, moreCities, preferred, searchPlan } from '../shared/search-plan.mjs'
import { readProgress, toProgress } from './search-progress.mjs'

const delay = (ms) => new Promise((r) => setTimeout(r, ms))
const watchInterval = 10 * 60000
const readyToCheck = (r) => ['greeted', 'waiting', 'existing', 'resumeReview'].includes(r?.status)
const liveJob = (j) =>
  j?.source === 'BOSS 直聘' &&
  !j.referenceOnly &&
  !j.email &&
  j.url === 'https://www.zhipin.com/job_detail/' + j.id.slice(5) + '.html'

export class BossPilot {
  constructor({
    window = new BossWindow(),
    getResume,
    lookup,
    saveJobs,
    getRecord,
    writeRecord,
    checkpoint,
  }) {
    Object.assign(this, { window, getResume, lookup, saveJobs, getRecord, writeRecord })
    this.phase = 'offline'
    this.note = '在本机独立窗口先搜索公开职位，官网要求登录或准备沟通时再扫码。'
    this.reason = ''
    this.revision = 0
    this.changes = []
    this.results = new Set()
    this.newIds = new Set()
    this.checkpoint = checkpoint
    this.saved = readProgress(checkpoint, getResume())?.stats || null
    this.checkpointError = false
    this.searched = false
    this.imported = false
    this.searchStats = null
    this.loggedIn = false
    this.watch = new Map()
    this.nextCheck = 0
    this.task = null
    this.running = false
    this.stop = ''
    this.heartbeat = Date.now()
    this.window.interrupt = () => {
      if (this.stop) throw new Pause(this.stop, '已暂停，未处理的岗位可以继续。')
      if (this.task?.version !== this.getResume()?.version)
        throw new Pause('version', '简历已变更，任务已停止。')
    }
    this.timer = setInterval(() => this.tick(), 3000)
    this.timer.unref()
  }
  get locked() {
    return !!this.task || this.watch.size > 0 || this.running
  }
  setPhase(phase, note, reason = '') {
    this.phase = phase
    this.note = note
    this.reason = reason
  }
  status() {
    this.heartbeat = Date.now()
    const t = this.task
    return {
      phase: this.phase,
      note: this.note,
      reason: this.reason,
      connected: this.window.open,
      loggedIn: this.loggedIn && this.window.open,
      revision: this.revision,
      running: this.running,
      operation: t?.operation || '',
      position: t?.cursor || 0,
      total: t?.items.length || 0,
      activeId: t?.items[t.cursor]?.id || '',
      ids: [...this.results],
      newIds: [...this.newIds],
      recovery:
        !this.task && this.saved
          ? { completed: this.saved.completed, groups: this.saved.groups, pages: this.saved.pages }
          : null,
      checkpointError: this.checkpointError,
      searched: this.searched,
      imported: this.imported,
      searchStats: this.searchStats && { ...this.searchStats },
      watchIds: [...this.watch.keys()],
      nextCheck: this.nextCheck,
      locked: this.locked,
    }
  }
  changed(ids, records = false) {
    this.changes.push({ revision: ++this.revision, ids, records })
    if (this.changes.length > 64) this.changes.shift()
  }
  changesSince(since) {
    if (
      !Number.isInteger(since) ||
      since < this.revision - this.changes.length ||
      since > this.revision
    )
      return null
    const rows = this.changes.slice(since - (this.revision - this.changes.length))
    return {
      jobs: [...new Set(rows.flatMap((entry) => entry.ids))],
      records: rows.some((entry) => entry.records),
    }
  }
  saveProgress(task) {
    if (!this.checkpoint) return
    const data = task ? toProgress(this, task) : null
    if (!data && !this.saved && !this.checkpointError) return
    try {
      this.checkpoint.write(data)
      this.saved = data?.stats || null
      this.checkpointError = false
    } catch {
      this.checkpointError = true
    }
  }
  resetWatch() {
    this.watch.clear()
    this.nextCheck = 0
  }
  clearResults() {
    this.saveProgress(null)
    this.results.clear()
    this.newIds.clear()
    this.searched = false
    this.imported = false
    this.searchStats = null
  }
  importListings(jobs) {
    const interrupted =
      this.phase === 'paused' && this.reason === 'blank' && this.task?.operation === 'search'
    assertInput(
      !this.locked || (interrupted && !this.running && !this.watch.size),
      '请先完成或停止当前 BOSS 任务。',
    )
    const added = jobs.filter((job) => !this.lookup(job.id)).map((job) => job.id)
    this.saveJobs(jobs)
    // Only replace the displayed round after the library write succeeds.
    this.task = null
    this.results = new Set(jobs.map((j) => j.id))
    this.newIds = new Set(added)
    this.searchStats = null
    this.searched = true
    this.imported = true
    this.changed([...this.results])
    this.setPhase(
      this.window.open ? 'idle' : 'offline',
      '本次导入 ' +
        jobs.length +
        ' 个岗位，新增 ' +
        added.length +
        ' 个。无详情链接的岗位仅供查看。',
    )
  }
  tick() {
    if (this.running) return
    if (!this.window.open) {
      if (this.loggedIn || this.watch.size || this.task) {
        this.resetWatch()
        this.loggedIn = false
        this.task = null
        this.setPhase('offline', '专用窗口已关闭，未完成的操作已停止。')
      }
      return
    }
    // Only check while the local dashboard is present and the approved queue is active.
    if (
      !this.task &&
      this.watch.size &&
      this.nextCheck &&
      Date.now() >= this.nextCheck &&
      Date.now() - this.heartbeat < 30000
    ) {
      this.start('attach', [...this.watch.values()], { automatic: true })
    }
  }
  start(operation, items, extras = {}) {
    this.task = { operation, items, cursor: 0, version: this.getResume().version, ...extras }
    this.execute()
  }
  async command(input) {
    const { action } = input
    if (action === 'focus') {
      await this.window.focus()
      return this.status()
    }
    if (action === 'pause' || action === 'stop') {
      if (action === 'stop') {
        this.resetWatch()
        if (this.task?.operation === 'search') this.saveProgress(null)
      }
      if (this.running) {
        this.stop = action
        this.setPhase('stopping', action === 'stop' ? '正在停止任务…' : '正在暂停…')
      } else if (action === 'stop') {
        this.task = null
        this.setPhase(this.window.open ? 'idle' : 'offline', '剩余操作已取消，自动检查已关闭。')
      }
      return this.status()
    }
    if (action === 'unwatch') {
      this.resetWatch()
      if (this.task?.operation === 'greet') this.task.watch = false
      if (this.task?.automatic) {
        if (this.running) this.stop = 'stop'
        else {
          this.task = null
          this.setPhase('idle', '已关闭自动检查。')
        }
      }
      return this.status()
    }
    assertInput(!this.running, '当前操作仍在进行。')
    if (action === 'disconnect') {
      if (this.task?.operation === 'search') this.saveProgress(null)
      this.task = null
      this.resetWatch()
      this.loggedIn = false
      this.running = true
      try {
        await this.window.close()
      } finally {
        this.running = false
      }
      this.setPhase('offline', '已断开专用浏览器。')
      return this.status()
    }
    const resume = this.getResume()
    assertInput(resume && resume.version === input.version, '简历已更换，请刷新后重试。')
    if (action === 'resume') {
      assertInput(this.task && this.phase === 'paused', '没有可恢复的任务。')
      this.execute()
      return this.status()
    }
    assertInput(!this.task, '请先继续或结束已暂停的操作。')
    if (action === 'discard-search') {
      this.saveProgress(null)
      return this.status()
    }
    if (action === 'recover-search') {
      const data = readProgress(this.checkpoint, resume)
      assertInput(this.saved && data, '没有与当前简历相符的搜索进度，请重新搜岗。')
      this.results = new Set(data.ids.filter((id) => this.lookup(id)))
      this.newIds = new Set(data.newIds.filter((id) => this.results.has(id)))
      this.searched = true
      this.imported = false
      this.searchStats = data.stats
      this.start('search', data.items, { cursor: data.cursor })
      return this.status()
    }
    if (action === 'login') {
      this.start('login', [])
      return this.status()
    }
    if (action === 'connect' || action === 'search' || action === 'sync') {
      const city = input.city ?? preferred
      assertInput(
        typeof city === 'string' && /^[\p{Script=Han}]{0,10}$/u.test(city),
        '请选择城市。',
      )
      const sync = action === 'sync'
      const maxPages = sync ? 1 : (input.maxPages ?? defaults.maxPages)
      assertInput(
        Number.isInteger(maxPages) && maxPages >= 1 && maxPages <= 10,
        '每组搜索页数应在 1 到 10 页之间。',
      )
      const extraCities = input.extraCities ?? defaults.extraCities
      assertInput(
        Array.isArray(extraCities) && extraCities.every((c) => moreCities.includes(c)),
        '请选择支持的扩展城市。',
      )
      const plan = sync
        ? [{ sync: true, city: city === preferred ? '' : city }]
        : searchPlan({ words: searchTerms(resume.profile, input), city, extraCities })
      if (action === 'sync') assertInput(this.window.open, '请先连接专用浏览器。')
      assertInput(plan.length, '请在搜索框输入职位关键词。')
      this.clearResults()
      this.searchStats = {
        pages: 0,
        added: 0,
        duplicates: 0,
        completed: 0,
        groups: plan.length,
        maxPages,
        city: '',
        keyword: '',
        page: 0,
      }
      this.start('search', plan)
    } else {
      const { ids, confirm } = input
      assertInput(this.window.open && this.loggedIn, '请先扫码登录 BOSS 直聘。')
      assertInput(
        Array.isArray(ids) && ids.length && ids.every((id) => typeof id === 'string'),
        '请勾选职位。',
      )
      const batch = [...new Set(ids)].map((id) => {
        const job = this.lookup(id)
        assertInput(liveJob(job), '职位已失效，请更新后再试。')
        return { ...job }
      })
      if (action === 'greet') {
        const watch = input.watch === true
        assertInput(
          confirm === (watch ? 'greet-then-send-approved' : 'greet-only'),
          '请确认打招呼的岗位和附件选项。',
        )
        assertInput(
          batch.every((j) => !this.getRecord(j.id)),
          '部分岗位已有记录，刷新后可跳过它们。',
        )
        this.start(action, batch, { watch })
      } else if (action === 'attach') {
        assertInput(confirm === 'send-approved-resume', '请确认是否发送已获同意的附件。')
        assertInput(
          batch.every((j) => readyToCheck(this.getRecord(j.id))),
          '仅能检查已经建立沟通的岗位。',
        )
        assertInput(input.current !== true || batch.length === 1, '手动核对只支持一个会话。')
        this.start(action, batch, { current: input.current === true })
      } else throw new InputError('未知操作。')
    }
    return this.status()
  }
  async login() {
    const t = this.task
    const interactive = t.operation === 'login' || t.needsLogin
    if (interactive) await this.window.connect()
    else if (!this.window.open) throw new Pause('disconnected', '浏览器已断开，原投递任务已停止。')
    while (true) {
      this.window.interrupt()
      const info = interactive ? await this.window.loginState() : await this.window.inspect()
      if (info.state === 'ready' && info.loggedIn) {
        this.loggedIn = true
        t.needsLogin = false
        return
      }
      if (['verify', 'limit', 'unknown'].includes(info.state))
        throw new Pause(info.state, info.note)
      this.loggedIn = false
      if (!interactive) throw new Pause('login', '登录已失效，请在专用窗口重新登录后继续。')
      this.resetWatch()
      this.setPhase(
        'login',
        t.operation === 'search'
          ? '请在 BOSS 窗口扫码，登录求职者账号后将继续搜索。'
          : '请在 BOSS 窗口扫码。登录后保留勾选，确认前不会打招呼。',
      )
      await delay(1200)
    }
  }
  write(job, status, note) {
    this.writeRecord(job, status, note)
    this.changed([], true)
  }
  async searchGroup(item) {
    const stats = this.searchStats
    const area = new URL(bossSearchUrl(item.keyword, item.city)).pathname.includes('c100010000')
      ? '全国'
      : item.city
    stats.city = item.sync ? '当前页' : area
    stats.keyword = item.keyword || ''
    // Restoring a paused group starts from its first visible page. Replay
    // previous pages without counting or storing them a second time.
    const savedPages = (item.savedPages ??= [])
    const visited = new Set()
    let previousIds
    for (let page = 1; page <= stats.maxPages; page++) {
      this.window.interrupt()
      stats.page = page
      const replay = page <= savedPages.length
      this.setPhase(
        'working',
        item.sync
          ? '正在读取当前可见职位…'
          : (replay ? '正在恢复 ' : '正在搜索 ') +
              area +
              ' · ' +
              item.keyword +
              ' · 第 ' +
              page +
              ' 页',
      )
      const list = await this.window.search(
        { city: item.city, keyword: item.keyword, sync: item.sync },
        previousIds,
        {
          start: this.task.starting,
          session: (signed) => {
            if (!signed) this.resetWatch()
            this.loggedIn = signed
          },
        },
      )
      this.task.starting = false
      this.window.interrupt()
      if (list == null || (page > 1 && !list.length)) break
      previousIds = list.map((j) => j.id)
      const signature = [...new Set(previousIds)].sort().join('|')
      if (visited.has(signature)) break
      visited.add(signature)
      const saved = savedPages[page - 1] || new Set()
      const incoming = replay ? list.filter((j) => !saved.has(j.id)) : list
      if (!replay || incoming.length) {
        let counts
        const fresh = incoming.filter((j) => !this.results.has(j.id) && !this.lookup?.(j.id))
        if (incoming.length) {
          try {
            counts = this.saveJobs(incoming.map((job) => ({ ...job, fromSearch: true })))
          } catch {
            throw new Pause('save', '岗位保存失败，请检查本机存储空间，处理后继续。')
          }
        }
        if (!replay) stats.pages++
        for (const job of fresh) this.newIds.add(job.id)
        const added =
          counts?.added ??
          new Set(incoming.filter((j) => !this.results.has(j.id)).map((j) => j.id)).size
        stats.added += added
        stats.duplicates += counts?.duplicates ?? incoming.length - added
        for (const job of incoming) {
          this.results.add(job.id)
          saved.add(job.id)
        }
        savedPages[page - 1] = saved
        this.searched = true
        this.changed(incoming.map((j) => j.id))
        this.saveProgress(this.task)
      }
      if (!list.length || item.sync) break
    }
    delete item.savedPages
    stats.completed++
  }
  async process(t, item) {
    if (t.operation === 'search') return this.searchGroup(item)
    const job = item,
      prior = this.getRecord(job.id),
      greeting = t.operation === 'greet'
    if (greeting && prior) return
    if (!greeting && !readyToCheck(prior)) {
      this.watch.delete(job.id)
      return
    }
    const resume = this.getResume()
    if (!greeting && prior.filename !== resume.filename)
      throw new Pause('version', '附件名称与开聊时不一致，请在原站手动核对。')
    this.setPhase(
      'working',
      (greeting ? '正在发起沟通' : '正在核对同意状态') + ' · ' + job.company + ' · ' + job.title,
    )
    const beforeSend = () => {
      this.window.interrupt()
      if (t.committed) throw new Pause('review', '重复操作已拦截。')
      t.committed = true
      this.write(
        job,
        greeting ? 'opening' : 'sendingResume',
        greeting ? '正在发起沟通。' : '已核对同意信息，正在发送附件。',
      )
    }
    const result = greeting
      ? await this.window.greet(job, beforeSend)
      : await this.window.attach(job, resume.filename, beforeSend, t.current)
    const status =
      result.status === 'review' && !greeting && !t.committed ? 'resumeReview' : result.status
    this.write(job, status, result.note)
    if (greeting && status === 'greeted' && t.watch && this.stop !== 'stop') {
      this.watch.set(job.id, job)
    } else if (!greeting && status !== 'waiting') this.watch.delete(job.id)
    if (result.status === 'review') {
      t.committed = false
      t.cursor++
      throw new Pause('review', result.note)
    }
  }
  async execute() {
    const t = this.task
    this.running = true
    this.stop = ''
    this.setPhase('working', this.window.open ? '正在检查官网页面…' : '正在打开专用浏览器…')
    try {
      if (t.operation !== 'search' || t.needsLogin) await this.login()
      t.starting = true
      while (t.cursor < t.items.length) {
        this.window.interrupt()
        t.committed = false
        await this.process(t, t.items[t.cursor])
        t.committed = false
        t.cursor++
        if (t.operation === 'search') this.saveProgress(t)
      }
      const message =
        t.operation === 'search'
          ? '本次搜索找到 ' +
            this.results.size +
            ' 个不同岗位。' +
            (this.loggedIn ? '' : '可以先勾选岗位，准备沟通时再扫码登录。')
          : t.operation === 'login'
            ? '已登录求职者账号，请核对勾选的岗位后再确认沟通。'
            : t.operation === 'greet'
              ? '已处理 ' + t.cursor + ' 个岗位，请在投递记录查看结果。'
              : '本轮已核对 ' + t.cursor + ' 个岗位，未获得同意的不会发送。'
      this.task = null
      this.setPhase('idle', message)
    } catch (e) {
      const reason = this.stop || e.reason || (this.window.blank ? 'blank' : 'review')
      let message =
        e instanceof Pause || e instanceof InputError
          ? e.message
          : reason === 'blank'
            ? 'BOSS 页面跳回空白，任务已暂停。请重试或在原站搜索。'
            : '无法可靠识别当前页面，请核对浏览器中的登录状态、职位或聊天窗口。'
      if (t.committed) {
        const item = t.items[t.cursor]
        this.watch.delete(item.id)
        this.write(
          item,
          'review',
          t.operation === 'greet'
            ? '沟通结果未确认，请在原站核实，已阻止自动重试。'
            : '附件发送结果未确认，请在原站核实，已阻止自动重发。',
        )
        t.committed = false
        t.cursor++
        message += ' 本次点击的结果请手动核对，不会自动重试。'
      }
      if (reason === 'login' || reason === 'blank' || reason === 'unknown') {
        this.loggedIn = false
        const hadAuthorization = this.watch.size || t.watch
        this.resetWatch()
        if (t.operation === 'greet') t.watch = false
        if (t.automatic) t.cursor = t.items.length
        if (t.operation === 'search' && reason === 'login') {
          t.needsLogin = true
          message = 'BOSS 要求登录才能继续，已保存的岗位仍可查看。请扫码继续搜索。'
        }
        if (reason === 'blank') {
          if (t.operation === 'search') {
            message = t.items[t.cursor]?.sync
              ? '专用窗口为空白页。请在原窗口打开可见职位列表后重试，或直接使用「粘贴整页」。'
              : '专用窗口返回空白页。可点「原站搜索」复制职位列表，回到这里点「粘贴整页」。'
          } else if (t.operation === 'login') {
            message = '扫码页返回空白。可重试打开，或停止后在日常浏览器手动沟通。勾选会保留。'
          } else {
            message = '沟通页面已变为空白，已暂停。请停止任务并在原站核实记录，避免重复联系。'
          }
        }
        if (hadAuthorization) message += ' 自动发附件已关闭，请重新核对账号后在投递记录中处理。'
      }
      if (!this.window.open || reason === 'stop' || reason === 'version') {
        this.task = null
        this.resetWatch()
        if (!this.window.open) this.loggedIn = false
        this.setPhase(
          this.window.open ? 'idle' : 'offline',
          reason === 'stop' ? '已停止任务及自动检查。' : message,
        )
      } else {
        this.setPhase(
          'paused',
          reason === 'pause'
            ? t.operation === 'search'
              ? '搜索已暂停，已保存的页面不会重复计数。'
              : '已暂停，继续后从未处理的岗位开始。'
            : message,
          reason,
        )
      }
    } finally {
      this.running = false
      if (this.stop === 'stop') {
        if (t.operation === 'search') this.saveProgress(null)
        this.task = null
        this.resetWatch()
        this.setPhase(this.window.open ? 'idle' : 'offline', '已停止任务及自动检查。')
      }
      this.nextCheck = this.watch.size ? Date.now() + watchInterval : 0
      this.stop = ''
    }
  }
}
