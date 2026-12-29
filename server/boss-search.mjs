import { bossSearchUrl } from './boss.mjs'
import { importBoss } from './import-boss.mjs'

// Run in an already open page. Read rendered text and visible job links only.
// Do not click cards, load extra pages, or inspect application state.
function readList() {
  const visible = (node) => {
    if (!node || node.closest('[hidden], [inert], [aria-hidden="true"]')) return false
    for (let el = node; el; el = el.parentElement) {
      if (getComputedStyle(el).filter.includes('blur(')) return false
    }
    const rect = node.getBoundingClientRect()
    return (
      rect.width > 0 &&
      rect.height > 0 &&
      node.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    )
  }
  const texts = (node, selector) =>
    Array.from(node.querySelectorAll(selector))
      .filter(visible)
      .map((el) => el.innerText?.trim())
      .filter(Boolean)
  const first = (node, ...selectors) => {
    for (const selector of selectors) {
      const value = texts(node, selector)[0]
      if (value) return value
    }
    return ''
  }
  const noResults =
    /(?:没有|未能|没能|未)(?:找到|搜索到|搜到|查到|匹配到)[^。\n]{0,36}(?:职位|岗位|工作|结果)|暂无(?:符合条件的|匹配的|相关)?(?:职位|岗位|搜索结果|相关结果)|没有(?:符合|相关)[^。\n]{0,20}(?:职位|岗位)/
  const notices = texts(
    document,
    '.job-list-empty, .job-empty, .no-data, .empty-text, .search-empty, .no-result, [class*="empty-result"], [class*="empty-tip"], .job-list-container p, main h3, .empty, .no-job, .job-list-none, .search-no-result, .no-results',
  )
  if (notices.some((t) => t.length < 180 && noResults.test(t))) return { empty: true, cards: [] }

  const links = 'a[href*="/job_detail/"]'
  const detailCode = (link) => {
    if (!visible(link)) return ''
    const url = new URL(link.href)
    if (!/^https:\/\/(?:(?:www|m)\.)?zhipin\.com$/.test(url.origin) || url.username || url.password)
      return ''
    return url.pathname.match(/^\/job_detail\/([A-Za-z0-9_~-]{6,100})\.html$/)?.[1] || ''
  }
  const detailPanels =
    '.job-detail-box, .job-detail-container, .job-detail-panel, .job-detail-right'
  const descriptions = new Map()
  for (const panel of document.querySelectorAll(detailPanels)) {
    const code = detailCode(
      panel.querySelector('a.job-name[href*="/job_detail/"], .job-title a[href*="/job_detail/"]'),
    )
    const text = first(panel, '.job-sec-text', '.job-description', '.job-detail-content .text')
    if (code && text) descriptions.set(code, text.slice(0, 5000))
  }
  const cards = []
  const seen = new Set()
  for (const link of document.querySelectorAll(links)) {
    if (link.closest(detailPanels + ', aside, nav, footer')) continue
    const code = detailCode(link)
    if (!code || seen.has(code)) continue
    const card =
      link.closest(
        '.job-card-wrap, .job-card-wrapper, .job-card-item, .job-list-item, .job-primary, .job-card',
      ) || link.closest('.job-card-box, .job-card-body, li, article')
    if (!card || !visible(card)) continue
    const title =
      first(card, '.job-name', '.job-title a', '.job-title .name', '.job-title') ||
      link.innerText?.trim().split('\n')[0]
    const company =
      first(
        card,
        '.company-name',
        '.company-text .name',
        '.company-info .name',
        '.company-title',
        'a[href*="/gongsi/"]',
        '.job-card-footer .boss-name',
        '.company-info .boss-name',
      ) ||
      (first(card, '.company-location') && first(card, '.boss-name'))
    if (!title || !company) continue
    const salary = first(card, '.job-salary', '.salary', '.salary-desc', '.salary-text', '.red')
    const location = first(
      card,
      '.company-location',
      '.job-area',
      '.job-location',
      '.job-address',
      '.job-area-wrapper',
    )
    const labels = texts(
      card,
      '.tag-list li, .tag-list > span, .job-tag-list li, .job-tag, .job-label, .tags span, .job-tags span, .job-limit span',
    )
    const description =
      descriptions.get(code) ||
      first(card, '.job-sec-text', '.job-description', '.job-desc', '.job-content', '.job-intro')
    cards.push({
      code,
      title,
      company,
      salary,
      location,
      labels,
      description,
      info: first(card, '.job-limit', '.job-info .tag-list', '.job-info', '.job-card-left .info'),
    })
    seen.add(code)
  }
  return { cards, empty: false }
}

function address(location, requestedCity) {
  const value = location.replace(/^[【\[\s]+|[】\]\s]+$/g, '').replace(/^.{2,5}(?:省|自治区)/, '')
  const [head, ...rest] = value.split(/[·•・\s/]+/)
  const label = String(requestedCity || '')
    .trim()
    .replace(/市$/, '')
    .replace(/^(?:全部城市|全国|不限)$/, '')
  const requested = /^[\p{Script=Han}]{2,10}$/u.test(label) ? label : ''
  const cityPart =
    head.match(/^([\p{Script=Han}]{2,8}?)市(?:.+)?$/u)?.[1] ||
    (requested && head.startsWith(requested) ? requested : '')
  const city =
    cityPart || (/^[\p{Script=Han}]{2,10}$/u.test(head) && !/[区县]$/.test(head) ? head : requested)
  const area = city && head.startsWith(city) ? head.slice(city.length).replace(/^市/, '') : head
  const district = [area, ...rest].filter(Boolean).join('·')
  return { city: city || '未注明', district }
}

const salaryPattern =
  /(?:面议|薪资面议|\d+(?:\.\d+)?\s*(?:[-~至]\s*\d+(?:\.\d+)?)?\s*(?:[kK]|千|万|元\/(?:天|时|小时|月))(?:\s*[·×*]\s*\d+薪)?)/
const educationPattern =
  /(?:学历不限|本科|专科|大专|博士|硕士|高中|中专|中技|初中)(?:及以上|以上|及以下)?/
const experiencePattern =
  /(?:经验不限|不限经验|在校\/应届|在校生|应届(?:毕业)?生|\d+\s*(?:[-~至]\s*\d+)?年(?:及以上|以上|以下|以内)?)/

function toJob(card, city) {
  const place = address(card.location, city)
  const salary = card.salary.match(salaryPattern)?.[0] || card.info.match(salaryPattern)?.[0]
  const title = card.title
    .replace(salary || '', '')
    .split('\n')[0]
    .trim()
  const company = card.company.split('\n')[0].trim()
  const basics = [...card.labels, card.info].join(' ')
  const education = basics.match(educationPattern)?.[0]
  const experience = basics.match(experiencePattern)?.[0]
  const tags = [
    ...new Set(
      card.labels.filter(
        (s) =>
          s.length <= 40 &&
          !educationPattern.test(s) &&
          !experiencePattern.test(s) &&
          !salaryPattern.test(s),
      ),
    ),
  ]
  // Some listings display only a title, company, location and tags. Do not invent a JD.
  const description =
    card.description.length >= 8
      ? card.description
      : [
          '职位列表信息',
          title,
          company,
          card.location,
          salary,
          experience,
          education,
          ...tags,
          card.description,
        ]
          .filter(Boolean)
          .join(' · ')
  const job = importBoss({
    url: 'https://www.zhipin.com/job_detail/' + card.code + '.html',
    title,
    company,
    city: place.city,
    description,
  })
  return {
    ...job,
    district: place.district,
    tags,
    salary: salary || job.salary,
    education: education || job.education,
    experience: experience || job.experience,
    type: [title, ...tags].join(' ').match(/实习|全职|兼职|校招|社招/)?.[0] || job.type,
  }
}

export async function readVisibleJobs(page, { city = '', guard, timeoutMs = 9500 } = {}) {
  const until = Date.now() + timeoutMs
  let previous = null
  do {
    await guard?.(page)
    const url = new URL(page.url())
    if (
      url.origin !== 'https://www.zhipin.com' ||
      !/^\/(?:web\/geek\/jobs?|c\d+|zhaopin\/[\w~-]+)\/?$/.test(url.pathname)
    )
      throw new Error('请在 BOSS 直聘官网打开职位搜索结果。')
    const { cards, empty } = await page.evaluate(readList)
    if (empty || cards.length) {
      // Allow page rendering to settle and recheck for a verification overlay.
      const key = empty ? 'empty' : cards.map((c) => c.code).join(',')
      if (previous === key) {
        await guard?.(page)
        return cards.map((card) => toJob(card, city))
      }
      previous = key
    } else previous = null
    await page.waitForTimeout(300)
  } while (Date.now() < until)
  await guard?.(page)
  throw new Error('未能识别 BOSS 直聘职位列表。请检查搜索页是否已加载，或打开职位详情手动导入。')
}

export async function searchVisibleJobs(page, { keyword, city = '', guard }) {
  const source = new URL(bossSearchUrl(keyword, city))
  const query = source.searchParams.get('query')
  if (!query) throw new Error('请输入简短的职位关键词，请勿包含联系方式。')
  const target = new URL('https://www.zhipin.com/web/geek/jobs')
  target.searchParams.set('city', source.pathname.slice(2, -1))
  target.searchParams.set('query', query)
  if (typeof guard !== 'function') throw new Error('缺少登录与验证检查，已暂停搜索。')
  try {
    await page.goto(target.href, { waitUntil: 'domcontentloaded', timeout: 15000 })
  } catch {
    await guard(page)
    throw new Error('BOSS 直聘搜索页未能打开，请检查网络或手动打开职位列表。')
  }
  await guard(page)
  return readVisibleJobs(page, { city, guard })
}

// Only use the controls rendered by the search page. A "next" icon in a job
// preview, a carousel or a dialog is not a pagination control.
function findAdvance() {
  const visible = (el) =>
    el.getBoundingClientRect().width > 0 &&
    el.getBoundingClientRect().height > 0 &&
    !el.closest('[hidden], [inert], [aria-hidden="true"]') &&
    el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
  const excluded =
    'header, aside, footer, form, dialog, [role="dialog"], .job-card, .job-card-wrap, .job-card-item, .job-card-box, .job-list-item, .job-card-wrapper, .job-primary, .job-detail, .job-detail-box, .job-detail-container, .job-detail-panel, .job-detail-right, .chat-wrap, .carousel, .swiper, .swiper-container'
  const pager =
    '.options-pages, .page, .pages, .pagination, .pagination-box, .pager, .job-pagination, .page-box, .el-pagination, .ant-pagination, [aria-label*="分页"]'
  const list =
    '.job-list-box, .job-list, .job-list-wrap, .job-list-container, .job-list-content, .job-list-scroll, .rec-job-list, .search-job-list'
  const arrow =
    '.ui-icon-arrow-right, .icon-arrow-right, .icon-page-next, .btn-next, .next, .page-next, .pager-next, .ant-pagination-next, [ka="page-next"], [rel="next"]'
  const buttons = 'a, button, [role="button"]'
  const nodes = document.querySelectorAll(
    buttons +
      ', ' +
      arrow +
      ', .load-more, .job-list-more, [aria-label="下一页"], [title="下一页"], :is(' +
      pager +
      ') > span',
  )
  const choices = new Map()
  for (const node of nodes) {
    const el = node.closest(buttons) || node.closest('.next, .page-next, .btn-next') || node
    if (choices.has(el) || !visible(el) || el.closest(excluded)) continue
    const text = el.innerText?.replace(/\s/g, '') || ''
    const label = el.getAttribute('aria-label') || el.getAttribute('title') || ''
    const inPager = el.closest(pager + ', [ka="page-next"], [rel="next"]')
    const glyph = /^[>›»→❯]?$/.test(text)
    const next =
      /^下一页[>›»→❯]?$/.test(text) ||
      (glyph &&
        (/^(?:下一页|next(?: page)?)$/i.test(label) ||
          (inPager && (text || el.closest(arrow) || el.querySelector(arrow)))))
    const more = /^(?:点击)?(?:加载|查看)更多(?:职位|岗位)?$/.test(text)
    if (!next && !more) continue
    if (
      el.closest(
        '[disabled], [aria-disabled="true"], .disabled, .is-disabled, [class*="-disabled"]',
      ) ||
      getComputedStyle(el).pointerEvents === 'none' ||
      el.closest('a[download], [target]:not([target="_self"]), [formaction], [form]') ||
      el.querySelector('a[href], button, [role="button"]')
    )
      continue
    const href = el.closest('a')?.getAttribute('href')?.trim()
    if (href && !/^(?:#|javascript:\s*(?:void\(0\))?;?)$/i.test(href)) {
      if (!URL.canParse(href, document.baseURI)) continue
      const dest = new URL(href, document.baseURI)
      if (
        dest.origin !== location.origin ||
        dest.username ||
        dest.password ||
        dest.pathname !== location.pathname
      )
        continue
    }
    choices.set(el, next ? 'next' : 'more')
  }
  if (choices.size === 1) {
    const [[element, kind]] = choices
    return { kind, element }
  }
  // Never scroll past a disabled last page or choose among ambiguous controls.
  if (choices.size || Array.from(document.querySelectorAll(pager)).some(visible)) return null
  const lists = Array.from(document.querySelectorAll(list)).filter(
    (el) =>
      visible(el) &&
      !el.closest(excluded) &&
      Array.from(el.querySelectorAll('a[href*="/job_detail/"]')).some(visible),
  )
  const root = lists.at(-1)
  if (!root || !lists.every((el) => el.contains(root))) return null
  if (/(没有更多|已(?:经)?到底|已加载全部|暂无更多)/.test(lists[0].innerText.slice(-40)))
    return null
  for (let el = root; el && el !== document.body; el = el.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight)
      return el.scrollTop + el.clientHeight >= el.scrollHeight - 1
        ? null
        : { kind: 'scroll', element: el }
  }
  return root.getBoundingClientRect().bottom > innerHeight
    ? { kind: 'window', element: root }
    : null
}

export async function nextVisibleJobs(
  page,
  { city = '', guard, previousIds = [], timeoutMs = 6000 } = {},
) {
  if (typeof guard !== 'function') throw new Error('缺少登录与验证检查，已暂停翻页。')
  const check = async () => {
    await guard(page)
    const url = new URL(page.url())
    if (
      url.origin !== 'https://www.zhipin.com' ||
      !/^\/(?:web\/geek\/jobs|c\d+)\/?$/.test(url.pathname)
    )
      throw new Error('请在 BOSS 直聘职位搜索页继续翻页。')
  }
  await check()
  const initial = await page.evaluate(readList)
  const before = initial.cards.length
    ? initial.cards.map((c) => 'boss-' + c.code)
    : (await readVisibleJobs(page, { city, guard: check, timeoutMs })).map((j) => j.id)
  if (!before.length) return null
  const seen = new Set(before)
  if (previousIds.length) {
    if (!previousIds.some((id) => seen.has(id))) throw new Error('职位列表已切换，请重新搜索。')
    // The site can append rows on its own while the previous batch is being
    // saved. Count a confirmed tail as the next batch without clicking again.
    const start = before.indexOf(previousIds[0])
    const end = start + previousIds.length
    if (
      start >= 0 &&
      end < before.length &&
      previousIds.every((id, i) => before[start + i] === id)
    ) {
      const settled = await readVisibleJobs(page, { city, guard: check, timeoutMs })
      if (!before.every((id, i) => settled[i]?.id === id))
        throw new Error('职位列表已切换，请重新搜索。')
      return settled.slice(end)
    }
  }
  const choice = await page.evaluateHandle(findAdvance)
  let kind, element
  try {
    kind = await choice.evaluate((value) => value?.kind)
    if (!kind) {
      await check()
      return null
    }
    element = await choice.getProperty('element')
    await check()
    if (kind === 'scroll') await element.evaluate((el) => el.scrollTo(0, el.scrollHeight))
    else if (kind === 'window') await element.evaluate((el) => el.scrollIntoView({ block: 'end' }))
    else {
      try {
        await element.asElement().click({ timeout: 3500 })
      } catch (error) {
        await check()
        throw error
      }
    }
  } finally {
    await element?.dispose()
    await choice.dispose()
  }
  // A page can keep displaying its old cards while a new batch is loading.
  // Require a stable change and check for a challenge throughout the wait.
  const until = Date.now() + timeoutMs
  let previous
  do {
    await check()
    const { cards, empty } = await page.evaluate(readList)
    const added = cards.filter((c) => !seen.has('boss-' + c.code))
    const key = empty ? 'empty' : cards.map((c) => c.code).join(',')
    if ((empty || added.length) && previous === key) {
      await check()
      if (empty) return null
      const replaced = kind === 'next' && cards.length - added.length < seen.size
      return (replaced ? cards : added).map((c) => toJob(c, city))
    }
    previous = key
    await page.waitForTimeout(250)
  } while (Date.now() < until)
  await check()
  if (!previous) throw new Error('职位列表未加载完成，请核对页面后继续。')
  return null
}
