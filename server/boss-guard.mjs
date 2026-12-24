// Read-only checks for the visible BOSS desktop UI. Never return account data,
// chat text or URL parameters, and never initiate a navigation or click here.
const www = 'https://www.zhipin.com'
const login = 'https://login.zhipin.com'
const detailPath = /^\/job_detail\/([A-Za-z0-9_~-]{6,100})\.html$/
const header = ':is(#header,header,nav,.header,.nav,[role="navigation"],.user-nav)'
const banner =
  ':is(.job-banner,.job-primary,.job-detail-header,.job-detail-head,.job-detail-top,.job-header,.job-basic-info)'
const companyPanel = ':is(.info-company,.sider-company,.company-info,.company-card,.job-company)'
const unrelated =
  ':is(.related-jobs,.job-card-wrap,.job-card-wrapper,.job-list,.job-list-box,.rec-job-list,.job-description,.job-sec-text,[class*="recommend"],[class*="similar"])'
const primary = ':not(' + unrelated + '):not(' + unrelated + ' *)'
const overlay =
  ':is([role="alert"],[role="dialog"],[aria-modal="true"],.dialog-wrap,.dialog-content,.toast,.toast-content,.tip-message,.error-content,.error-page,.message-box,.alert,.boss-dialog,.system-tip,.notice,.notification)'
const unavailable = (note) => ({ state: 'unknown', note })
const blocked = (state, note) => ({ state, note, loggedIn: false })

function trusted(raw) {
  try {
    const url = new URL(raw)
    if (!url.username && !url.password && [www, login].includes(url.origin)) return url
  } catch {}
  return null
}

// Playwright considers opacity:0 visible. Ignore transparent or intentionally
// hidden variants, which often coexist with the active desktop UI.
function shown(nodes) {
  return nodes.some(
    (node) =>
      node.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
      !node.closest('[aria-hidden="true"],[hidden]'),
  )
}
const present = (locator) => locator.filter({ visible: true }).evaluateAll(shown)
const verifyText =
  /安全验证|安全校验|人机验证|访问验证|请(?:先)?完成.{0,8}验证|点击进行验证|滑动验证|拖动.{0,8}滑块|按顺序点击|请.{0,12}扫码验证|请在.{0,16}完成验证|^验证码$/
const limitText =
  /(?:访问|操作|请求|沟通|打招呼|发送消息).{0,8}(?:频繁|受限|被限制|被拒绝|过快)|(?:沟通|打招呼|联系|招呼|消息|次数|名额|额度).{0,24}(?:上限|用完|用尽|耗尽|已满|已达限额)|(?:暂时|暂不|无法|不能|限制|暂停|禁止).{0,6}(?:打招呼|主动沟通|发起沟通|沟通|发送消息)|(?:账号|账户|帐号).{0,6}(?:异常|冻结|封禁|受限)|^403 Forbidden|^429 Too Many Requests|^Access Denied/i
const loginText =
  /^(?:扫码登录|账号登录|密码登录|手机登录|短信登录|验证码登录|手机验证码登录|登录已失效|请先登录|请重新登录)|请(?:先)?登录后|登录后(?:才)?(?:可|可以|才能)沟通|登录状态已失效|打开.{0,12}扫码登录/

export async function inspectPage(page) {
  try {
    const initial = page.url()
    const url = trusted(initial)
    if (!url) return blocked('unknown', '当前页面不是受支持的 BOSS 直聘官网页面。')
    const path = url.pathname
    const visible = (selector) => present(page.locator(selector))
    // Restrict checks on account pages to banners and dialogs. Do not read
    // private conversations, form fields, cookies or stored account state.
    const chat = await visible('.chat-wrap,.chat-content,.chat-conversation')
    const accountPage = chat || /^\/web\/(?:geek\/(?:chat|resume|user)|boss)(?:\/|$)/i.test(path)
    const visibleNotice = (pattern) =>
      accountPage
        ? present(page.locator(overlay).filter({ hasText: pattern }))
        : present(page.getByText(pattern))
    if (
      /\/(?:captcha|verify|challenge|security-check|safety-check|security-verify)(?:[./_-]|$)/i.test(
        path,
      ) ||
      (await visible(
        '.geetest_panel,.geetest_holder,.captcha-verify,.security-check,.verify-wrap,#captcha,iframe[src*="captcha"],iframe[src*="verify"],iframe[title*="验证"]',
      )) ||
      (await visibleNotice(verifyText))
    ) {
      return blocked('verify', 'BOSS 直聘要求安全验证，请在官网手动完成后再继续。')
    }
    if (
      /\/(?:access-denied|forbidden|rate-limit)(?:[./]|$)/i.test(path) ||
      (await visibleNotice(limitText))
    ) {
      return blocked('limit', 'BOSS 直聘提示访问或沟通受限，已暂停操作。请查看官网提示。')
    }
    if (
      url.origin === login ||
      /\/(?:login|signin|sign-in)(?:[./]|$)/i.test(path) ||
      (await visible(
        '.login-dialog,.dialog-login,.login-mask,.login-box:not(' +
          header +
          ' *),.login-container:not(' +
          header +
          ' *),.sign-wrap,.login-form,iframe[src*="login.zhipin.com"],iframe[src*="/login"]',
      )) ||
      (await visibleNotice(loginText)) ||
      (await present(page.locator(overlay).filter({ hasText: /登录\s*[\/或]\s*注册|登录BOSS直聘/ })))
    ) {
      return blocked('login', '请先在 BOSS 直聘官网登录求职者账号。')
    }
    if (
      /^\/web\/boss(?:\/|$)/i.test(path) ||
      (await visible(header + ' a[href*="/web/boss/chat"]')) ||
      (await present(page.locator(header).getByText(/切换为求职者|切换求职身份/)))
    ) {
      return blocked('unknown', '当前页面可能是招聘者视图，请切换为求职者身份。')
    }
    const guest = await present(
      page.locator(header + ' :is(a,button,[role="button"],.btn-login,.login-btn)').filter({
        hasText: /^\s*(?:登录(?:\s*[\/或]?\s*注册)?|注册\s*\/\s*登录)\s*$/,
      }),
    )
    const signed =
      !guest &&
      ((chat && /^\/web\/geek\/chat(?:\/|$)/i.test(path)) ||
        (await visible(
          header +
            ' :is(.nav-figure img,.user-avatar,.avatar,.user-info img,.user-portrait,.user-head img)',
        )) ||
        (await present(
          page
            .locator(header + ' :is(a,[role="link"])')
            .filter({ hasText: /^\s*(?:消息|个人中心|我的简历|退出登录)(?:\s*\d+\+?)?\s*$/ }),
        )) ||
        (await visible(
          header +
            ' a[href^="/web/geek/chat"],' +
            header +
            ' a[href^="https://www.zhipin.com/web/geek/chat"]',
        )))
    if (!signed && /^\/web\/user\/?$/i.test(path))
      return blocked('login', '请先在 BOSS 直聘官网登录求职者账号。')
    const normal =
      guest ||
      signed ||
      (await visible(
        header +
          ',' +
          banner +
          ',.job-list-box,.job-list,.job-detail,.job-card-wrapper,.job-card-wrap,.search-box,.search-job',
      ))
    if (!normal || page.url() !== initial)
      return blocked('unknown', '暂时无法确认官网页面状态，请检查当前页面。')
    return {
      state: 'ready',
      loggedIn: signed,
      note: signed ? '已识别求职者登录状态。' : '官网页面可查看，尚未确认登录。',
    }
  } catch {
    return blocked('unknown', '页面已关闭或正在跳转，暂时无法确认登录状态。')
  }
}

const normalized = (s) =>
  String(s || '')
    .normalize('NFKC')
    .replace(/[\s\u200B-\u200D\uFEFF]/g, '')
    .toLowerCase()
async function labels(page, selector) {
  // Read only visible public title/company labels in the primary job header.
  const values = await page
    .locator(selector + primary)
    .filter({ visible: true })
    .evaluateAll((nodes) =>
      nodes
        .filter(
          (node) =>
            node.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
            !node.closest('[aria-hidden="true"],[hidden]'),
        )
        .map((node) => node.innerText.trim())
        .filter(Boolean),
    )
  return [...new Set(values.map(normalized))]
}

export async function inspectDetail(page, job) {
  try {
    const initial = page.url()
    const session = await inspectPage(page)
    if (session.state !== 'ready') return unavailable(session.note)
    const actual = trusted(initial)
    const expected = trusted(job?.url)
    const code = actual?.pathname.match(detailPath)?.[1]
    if (
      !code ||
      actual.origin !== www ||
      expected?.origin !== www ||
      expected.pathname !== actual.pathname ||
      (job.id && job.id !== 'boss-' + code && job.id !== code)
    ) {
      return unavailable('官网详情页的职位编号与所选岗位不一致。')
    }
    let titles = await labels(page, ':is(' + banner + ' h1,.job-detail h1,h1.job-name,h1.job-title)')
    if (!titles.length) titles = await labels(page, '#main h1')
    if (!titles.length) titles = await labels(page, banner + ' :is(.job-title,.job-name,.name)')
    let companies = await labels(
      page,
      ':is(' +
        banner +
        ' :is(.company-name,.company-title,.company-link),' +
        banner +
        ' a[href*="/gongsi/"],' +
        companyPanel +
        ' :is(.company-name,.name a,h3 a,a[href*="/gongsi/"]),.sider-company .company-info a,.job-detail .company-name)',
    )
    if (!companies.length)
      companies = await labels(
        page,
        ':is(' + companyPanel + ' :is(h3,.name,.company-title),' + companyPanel + ' > a)',
      )
    if (titles.length !== 1 || !normalized(job.title) || titles[0] !== normalized(job.title)) {
      return unavailable('无法确认官网当前岗位名称与所选岗位完全一致。')
    }
    if (companies.length !== 1 || !normalized(job.company) || companies[0] !== normalized(job.company)) {
      return unavailable('无法确认官网当前公司与所选公司完全一致。')
    }
    const closed =
      /(?:职位|岗位).{0,5}(?:关闭|下线|失效|过期|停止招聘|暂停招聘|已结束|不存在|已取消|已撤销)|^(?:已关闭|已下线|停止招聘|暂停招聘|已失效)$/
    const primaryArea =
      ':is(' + banner + ',.job-op,.job-status,.job-closed,.job-offline,.error-page,' + overlay + ')'
    const notice = page.locator(':is(' + primaryArea + ',' + primaryArea + ' *)' + primary)
    if (await present(page.getByText(closed).and(notice))) {
      return { state: 'closed', note: '该岗位已关闭、暂停招聘或下线。' }
    }
    if (!session.loggedIn) return unavailable('未确认求职者登录状态，请在官网登录后再试。')
    const actions = page
      .locator(
        ':is(' +
          banner +
          ',.job-op,.job-detail-action,.job-btn-container,.job-detail-header) ' +
          ':is(a,button,[role="button"],.btn-startchat,.btn-chat)' +
          primary,
      )
      .filter({ visible: true, hasText: /^\s*(?:立即沟通|继续沟通)\s*$/ })
    const action = await actions.evaluateAll((nodes) => {
      if (nodes.length !== 1) return null
      const el = nodes[0]
      if (
        !el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) ||
        el.closest(
          '[disabled],[aria-disabled="true"],[aria-hidden="true"],[inert],.disabled,.is-disabled,.btn-disabled',
        ) ||
        getComputedStyle(el).pointerEvents === 'none'
      )
        return null
      const rect = el.getBoundingClientRect()
      const x = rect.x + rect.width / 2,
        y = rect.y + rect.height / 2
      if (
        x >= 0 &&
        y >= 0 &&
        x < innerWidth &&
        y < innerHeight &&
        !el.contains(document.elementFromPoint(x, y))
      )
        return null
      const href = el.getAttribute('href')?.trim()
      if (href && !/^(?:#|javascript:\s*(?:void\(0\))?;?)$/i.test(href)) {
        const target = new URL(href, location.href)
        if (
          target.origin !== location.origin ||
          target.username ||
          target.password ||
          !/^\/web\/geek\/chat(?:\/|$)/.test(target.pathname)
        )
          return null
      }
      return el.innerText.trim()
    })
    if (!action) return unavailable('没有找到唯一、可用的官网沟通按钮，请手动核对。')
    const final = await inspectPage(page)
    if (page.url() !== initial || !final.loggedIn || final.state !== 'ready') {
      return unavailable(final.state === 'ready' ? '核对期间官网页面发生变化，请重新检查。' : final.note)
    }
    if (action === '继续沟通')
      return {
        state: 'existing',
        note: '该岗位已有沟通记录。',
        button: actions.filter({ hasText: /^\s*继续沟通\s*$/ }),
      }
    if (action === '立即沟通')
      return {
        state: 'new',
        note: '职位编号、岗位和公司均已核对。',
        button: actions.filter({ hasText: /^\s*立即沟通\s*$/ }),
      }
    return unavailable('无法确认当前岗位的沟通状态。')
  } catch {
    return unavailable('官网页面已变化或无法读取，未执行任何操作。')
  }
}
