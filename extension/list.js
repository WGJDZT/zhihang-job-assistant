// Isolated content script. It does nothing until the extension asks for a
// snapshot or a single advance. Only the rendered search list is exported.
;(() => {
  const cards =
    '.job-card-wrap, .job-card-wrapper, .job-card-item, .job-list-item, .job-primary, .job-card'
  const lists =
    '.job-list-box, .job-list, .job-list-wrap, .job-list-container, .job-list-content, .job-list-scroll, .rec-job-list, .search-job-list'
  const ignore =
    'header, nav, aside, footer, form, dialog, [role="dialog"], [aria-modal="true"], .job-detail, .job-detail-box, .job-detail-container, .job-detail-panel, .job-detail-right, .chat-wrap, .chat-content, .chat-conversation, .carousel, .swiper, .swiper-container'
  const header = ':is(#header, header, nav, .header, .nav, .user-nav, [role="navigation"])'
  const detail = 'a[href*="/job_detail/"]'
  const candidates = cards + ', .job-card-box, .job-card-body, ' + detail
  const modal =
    'dialog, [role="dialog"], [aria-modal="true"], .dialog-wrap, .dialog-content, .boss-dialog'
  const prompt = '.login-dialog, .dialog-login, .login-mask, .login-modal'
  const verify =
    /安全验证|安全校验|人机验证|访问验证|请(?:先)?完成.{0,8}验证(?!码\s*登录)|点击进行验证|滑[动块]验证|(?:拖动|按住).{0,8}滑块|按顺序点击|请.{0,12}扫码验证|请在.{0,16}完成验证(?!码\s*登录)|^验证码$/
  const limit =
    /(?:访问|操作|请求).{0,8}(?:频繁|受限|被限制|被拒绝|过快|上限)|(?:账号|账户|帐号).{0,6}(?:异常|冻结|封禁|受限)|403 Forbidden|429 Too Many Requests|Access Denied/i
  const signin =
    /请先登录|请重新登录|登录(?:状态)?已失效|(?:扫码|二维码|密码|手机|短信|账号|帐号|验证码)\s*登录|(?:请使用|请用|打开).{0,18}(?:扫码|扫一扫|扫描二维码)|登录后|登录\s*[\/或]\s*注册|登录\s*BOSS/
  const privacy =
    /@|(?:https?:)?\/\/|www\.|1[3-9](?:[\s-]*\d){9}|微信(?:号|[:：])|手机号|联系电话|联系邮箱|身份证|简历附件|<[^<>]+>/i
  const person = /先生|女士|小姐|招聘者|立即沟通|继续沟通|·\s*(?:HR|经理|总监|主管)/i
  const salaryPattern =
    /(?:薪资)?面议|(?<!\d)\d{1,6}(?:\.\d{1,2})?\s*(?:[-~至]\s*\d{1,6}(?:\.\d{1,2})?)?\s*(?:[kK]|千|万|元\/(?:天|时|小时|月))(?:\s*[·×*]\s*\d{1,2}薪)?/
  const degree = /(?:学历不限|本科|专科|大专|博士|硕士|高中|中专|中技|初中)(?:及以上|以上|及以下)?/
  const years =
    /(?:经验不限|不限经验|在校\/应届|在校生|应届(?:毕业)?生|(?<!\d)\d{1,2}\s*(?:[-~至]\s*\d{1,2})?年(?:及以上|以上|以下|以内)?)/

  const all = (root, selector) => Array.from(root.querySelectorAll(selector))
  const clean = (v) =>
    (v || '').replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '').trim()

  // Never reuse a snapshot across requests. A new overlay, list or disabled
  // control must be detected even on an immediate advance after an inspect.
  function snapshot() {
    const blur = new WeakMap()
    const visibility = new WeakMap()
    let nodes
    function blurred(el) {
      if (!el) return false
      if (blur.has(el)) return blur.get(el)
      const result = getComputedStyle(el).filter.includes('blur(') || blurred(el.parentElement)
      blur.set(el, result)
      return result
    }
    function visible(el) {
      if (!el) return false
      if (visibility.has(el)) return visibility.get(el)
      let result = false
      if (
        !el.closest('[hidden], [inert], [aria-hidden="true"]') &&
        el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
      ) {
        const rect = el.getBoundingClientRect()
        result = rect.width > 0 && rect.height > 0 && rect.right > 0 && !blurred(el)
      }
      visibility.set(el, result)
      return result
    }
    function first(node, ...selectors) {
      for (const selector of selectors) {
        for (const el of node.querySelectorAll(selector)) {
          if (!visible(el)) continue
          const text = el.innerText
          if (text?.trim()) return clean(text)
          break
        }
      }
      return ''
    }
    return {
      first,
      visible,
      shown: (selector) => all(document, selector).filter(visible),
      cardNodes: () => (nodes ??= all(document, candidates)),
    }
  }

  function coversCenter(el) {
    for (let layer = el; layer && layer !== document.body; layer = layer.parentElement) {
      if (layer !== el && layer.matches(header + ', aside, main, #app, #root')) break
      if (!['fixed', 'absolute'].includes(getComputedStyle(layer).position)) continue
      const box = layer.getBoundingClientRect()
      if (
        box.left < innerWidth / 2 &&
        box.right > innerWidth / 2 &&
        box.top < innerHeight / 2 &&
        box.bottom > innerHeight / 2
      )
        return true
    }
    return false
  }

  function gate({ shown, visible, cardNodes }) {
    if (
      window !== window.top ||
      location.origin !== 'https://www.zhipin.com' ||
      new URL(location.href).username ||
      new URL(location.href).password ||
      !/^\/(?:web\/geek\/jobs?|c\d{9})\/?$/.test(location.pathname)
    )
      return 'unknown'
    if (!document.body) return 'loading'
    if (
      shown(
        '.geetest_panel,.geetest_holder,.captcha-verify,.security-check,.verify-wrap,#captcha,iframe[src*="captcha"],iframe[src*="verify"],iframe[title*="验证"]:not([title*="验证码登录"])',
      ).length
    )
      return 'verify'
    // A modal can be mounted inside the header. A login link or sidebar
    // invitation alone must not interrupt a public search.
    const side = header + ', aside'
    const dialogs = shown(modal + ', ' + prompt).filter(
      (el) =>
        !el.closest('.chat-wrap, .chat-content, .chat-conversation') &&
        (!el.closest(side) ||
          el.matches('dialog, [role="dialog"], [aria-modal="true"], ' + prompt) ||
          coversCenter(el)),
    )
    const signInBoxes = shown(
      '.login-box, .login-container, .login-form, .login-popup, .login-qrcode, .sign-wrap, iframe[src*="login.zhipin.com"], iframe[src*="/login"], iframe[src*="/web/user/"], iframe[title*="登录"]',
    )
    const blockingLogin = signInBoxes.filter((el) => el.closest(modal) || coversCenter(el))
    const notices = shown(
      '[role="alert"], .toast, .error-content, .error-page, .notice, .notification, .system-tip, body > *, main > *',
    ).filter(
      (el) =>
        !el.closest(ignore + ', ' + header) &&
        !el.querySelector(
          candidates + ', .chat-wrap, .chat-content, .chat-conversation, ' + header,
        ) &&
        !el.matches(candidates),
    )
    const messages = [...dialogs, ...blockingLogin, ...notices].map(
      (el) => el.innerText?.trim().slice(0, 500) || '',
    )
    for (const n of document.body.childNodes)
      if (n.nodeType === Node.TEXT_NODE) messages.push(n.data.trim())
    if (messages.some((s) => verify.test(s))) return 'verify'
    if (messages.some((s) => limit.test(s))) return 'limit'
    if (
      blockingLogin.length ||
      dialogs.some((el) => el.matches(prompt) || signin.test(el.innerText)) ||
      notices.some((el) => signin.test(el.innerText) && coversCenter(el))
    )
      return 'login'
    if (dialogs.length || shown(header + ' a[href*="/web/boss/chat"]').length) return 'unknown'
    if (
      shown(
        '.job-list-loading,.loading-mask,.job-list[aria-busy="true"],.job-list-box[aria-busy="true"]',
      ).length
    )
      return 'loading'
    if (
      shown(
        '.job-list-empty,.job-empty,.no-data,.empty-text,.search-empty,.no-result,.no-results,.empty,.job-list-none,.no-job,.search-no-result,main h3,.job-list-container p',
      ).some(
        (el) =>
          !el.closest(cards + ', ' + ignore) &&
          /(?:没有|未能|没能|未)(?:找到|搜索到|搜到|查到|匹配到)[^。\n]{0,36}(?:职位|岗位|工作|结果)|暂无(?:符合条件的|匹配的|相关)?(?:职位|岗位|搜索结果|相关结果)|没有(?:符合|相关)[^。\n]{0,20}(?:职位|岗位)/.test(
            el.innerText,
          ),
      )
    )
      return 'empty'
    // A passive invitation to log in does not block a public results list.
    if (
      (messages.some((s) => signin.test(s)) || signInBoxes.some((el) => !el.closest(side))) &&
      !cardNodes().some(visible)
    )
      return 'login'
    return ''
  }

  function signedIn({ shown }) {
    const links = shown(
      header + ' :is(a,button,[role="button"],[role="link"],.login-btn,.btn-login)',
    )
    if (
      links.some((el) =>
        /^(?:扫码)?登录(?:\s*[\/或]?\s*注册)?$|^注册\s*\/\s*登录$/.test(el.innerText.trim()),
      )
    )
      return false
    return (
      links.some((el) =>
        /^(消息|个人中心|我的简历|退出登录)(?:\s*\d+\+?)?$/.test(el.innerText.trim()),
      ) ||
      !!shown(
        header +
          ' :is(.user-avatar,.avatar,.nav-figure img,.user-info img,.user-portrait,.user-head img,a[href^="/web/geek/chat"])',
      ).length
    )
  }

  function canonical(anchor) {
    let url
    try {
      url = new URL(anchor.href)
    } catch {
      return ''
    }
    if (
      !/^https:\/\/(?:(?:www|m)\.)?zhipin\.com$/.test(url.origin) ||
      url.username ||
      url.password ||
      !/^\/job_detail\/[A-Za-z0-9_~-]{6,100}\.html$/.test(url.pathname)
    )
      return ''
    return 'https://www.zhipin.com' + url.pathname
  }

  function readCard(card, { visible, first }) {
    if (card.closest(ignore) || !visible(card)) return
    const links = all(card, detail).filter(visible)
    if (card.matches(detail)) links.unshift(card)
    const url = links.length ? canonical(links[0]) : ''
    if (links.length && (!url || links.some((a, i) => i > 0 && canonical(a) !== url))) return
    const title = (
      first(card, '.job-name', '.job-title a,.job-title .name', '.job-title') ||
      clean(links[0]?.innerText)
    )
      .split('\n')[0]
      .replace(salaryPattern, '')
      .trim()
    const company = first(
      card,
      '.company-name,.company-text .name,.company-info .name,.company-title',
      'a[href*="/gongsi/"]',
      '.job-card-footer .boss-name,.company-info .boss-name',
    ).split('\n')[0]
    if (
      !title ||
      !company ||
      title.length > 120 ||
      company.length > 80 ||
      [title, company].some((s) => privacy.test(s) || person.test(s))
    )
      return
    const loc = first(
      card,
      '.company-location,.job-area,.job-location,.job-address,.job-area-wrapper',
    )
      .replace(/^[【\[]|[】\]]$/g, '')
      .replace(/^.{2,5}(?:省|自治区)/, '')
      .split(/[·•・\s/]+/)[0]
    const city =
      loc.match(/^([\p{Script=Han}]{2,8}?)市/u)?.[1] ||
      (/^[\p{Script=Han}]{2,10}$/u.test(loc) && !/[区县]$/.test(loc) ? loc : '未注明')
    const labels = all(
      card,
      '.tag-list li, .tag-list > span, .job-tag-list li, .job-tag, .job-label, .tags span, .job-tags span, .job-limit span',
    )
      .filter(visible)
      .map((el) => clean(el.innerText))
      .filter((s) => s && s.length <= 42 && !privacy.test(s) && !person.test(s))
    const info =
      labels.join(' ') +
      ' ' +
      first(card, '.job-limit,.job-info .tag-list,.job-info,.job-card-left .info')
    const pay = first(card, '.job-salary,.salary,.salary-desc,.salary-text,.red')
    const salary = pay.match(salaryPattern)?.[0] || info.match(salaryPattern)?.[0] || ''
    const education = info.match(degree)?.[0] || ''
    const experience = info.match(years)?.[0] || ''
    const desc = first(card, '.job-sec-text,.job-description,.job-desc,.job-content,.job-intro')
    const description = [
      ...new Set(
        [...labels, desc].filter(
          (s) =>
            s &&
            ![education, experience, salary].includes(s) &&
            !privacy.test(s) &&
            !person.test(s),
        ),
      ),
    ]
      .join(' · ')
      .slice(0, 1400)
    return { title, company, city, url, description, salary, education, experience }
  }

  function read(dom) {
    const state = gate(dom)
    if (state) return { state }
    const entries = new Map()
    const roots = new Set()
    for (const el of dom.cardNodes()) {
      const card = el.closest(cards) || el.closest('.job-card-box,.job-card-body,li,article')
      if (card) roots.add(card)
    }
    for (const card of [...roots].reverse()) {
      const job = readCard(card, dom)
      if (job) entries.set(job.url || JSON.stringify([job.title, job.company, job.city]), job)
      if (entries.size === 50) break
    }
    if (!entries.size) return { state: 'loading' }
    // Infinite scroll keeps older cards mounted. The newest tail is the batch
    // to compare with the last saved page.
    return { state: 'ready', items: [...entries.values()].reverse() }
  }

  function inspect() {
    const dom = snapshot()
    const result = read(dom)
    if (result.state === 'ready') result.loggedIn = signedIn(dom)
    return result
  }

  const pager =
    '.options-pages, .page, .pages, .pagination, .pagination-box, .pager, .job-pagination, .page-box, .el-pagination, .ant-pagination, [aria-label*="分页"]'
  const arrows =
    '.ui-icon-arrow-right, .icon-arrow-right, .icon-page-next, .btn-next, .next, .page-next, .pager-next, .ant-pagination-next, [ka="page-next"], [rel="next"]'
  const buttons = 'a, button, [role="button"]'
  function canAdvance(el, visible) {
    if (
      !(el instanceof HTMLElement) ||
      el.closest(
        ignore +
          ', ' +
          cards +
          ', .job-card-box, .job-card-body, [disabled], [aria-disabled="true"], .disabled, .is-disabled, [class*="-disabled"], [download], [target]:not([target="_self"]), [formaction], [form]',
      ) ||
      !visible(el) ||
      getComputedStyle(el).pointerEvents === 'none' ||
      el.querySelector(buttons)
    )
      return false
    const text = (el.innerText || '').replace(/\s/g, '')
    const label = el.getAttribute('aria-label') || el.getAttribute('title') || ''
    const next =
      /^下一页[>›»→❯]?$/.test(text) ||
      (/^[>›»→❯]?$/.test(text) &&
        (/^(下一页|next(?: page)?)$/i.test(label) ||
          (el.closest(pager) && (text || el.matches(arrows) || el.querySelector(arrows)))))
    const more = /^(?:点击)?(?:加载|查看)更多(?:职位|岗位)?$/.test(text)
    if (!next && !more) return false
    const href = el.closest('a')?.getAttribute('href')?.trim()
    if (!href || /^(?:#|javascript:\s*(?:void\(0\))?;?)$/i.test(href)) return true
    let dest
    try {
      dest = new URL(href, document.baseURI)
    } catch {
      return false
    }
    if (
      dest.origin !== location.origin ||
      dest.username ||
      dest.password ||
      dest.pathname !== location.pathname
    )
      return false
    for (const field of ['city', 'query']) {
      const values = dest.searchParams.getAll(field)
      if (
        values.length > 1 ||
        (values.length && values[0] !== new URL(location.href).searchParams.get(field))
      )
        return false
    }
    return true
  }

  function advance(expectedSignature) {
    const dom = snapshot()
    const { shown, visible, cardNodes } = dom
    const { state, items } = read(dom)
    if (state !== 'ready') return { state: state === 'empty' ? 'end' : state }
    if (arguments.length) {
      // Use the same ordered identifiers as the dashboard, including jobs
      // without detail links. Never act on a list the dashboard didn't save.
      const actual = JSON.stringify(items.map((j) => j.url || [j.title, j.company, j.city]))
      if (actual !== expectedSignature) return { state: 'changed' }
    }
    const choices = new Set()
    for (const node of all(
      document,
      [
        buttons,
        arrows,
        '.load-more,.job-list-more,[aria-label="下一页"],[title="下一页"]',
        ':is(' + pager + ') > span',
      ].join(','),
    )) {
      const el = node.closest(buttons) || node.closest('.next,.page-next,.btn-next') || node
      if (canAdvance(el, visible)) choices.add(el)
    }
    if (choices.size > 1) return { state: 'unknown' }
    if (choices.size === 1) {
      const [el] = choices
      el.click()
      return { state: 'advanced' }
    }
    if (shown(pager).length) return { state: 'end' }
    const roots = shown(lists).filter(
      (el) =>
        !el.closest(ignore) &&
        cardNodes().some((node) => node !== el && el.contains(node) && visible(node)),
    )
    const root = roots.at(-1)
    if (!root) return { state: 'end' }
    if (!roots.every((el) => el.contains(root))) return { state: 'unknown' }
    if (/没有更多|已经?到底|已加载全部|暂无更多/.test(roots[0].innerText.slice(-45)))
      return { state: 'end' }
    for (let el = root; el && el !== document.body; el = el.parentElement) {
      if (/auto|scroll/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight) {
        if (el.scrollTop + el.clientHeight >= el.scrollHeight - 1) return { state: 'end' }
        el.scrollTo(0, el.scrollHeight)
        return { state: 'advanced' }
      }
    }
    if (root.getBoundingClientRect().bottom <= innerHeight) return { state: 'end' }
    root.scrollIntoView({ block: 'end' })
    return { state: 'advanced' }
  }

  globalThis.zhBossList = Object.freeze({ inspect, advance, checkGate: () => gate(snapshot()) })
})()
