// Clipboard data is untrusted. Only return a small set of plain job fields.
const detail =
  /^(?:(?:https:)?\/\/(?:(?:www|m)\.)?zhipin\.com)?\/job_detail\/([a-zA-Z0-9_~-]{6,100})\.html(?:[?#].*)?$/
const pay =
  /(?:薪资)?面议|(?<!\d)\d{1,6}(?:\.\d{1,2})?\s*(?:[-~至]\s*\d{1,6}(?:\.\d{1,2})?)?\s*(?:[kK]|千|万|元\/(?:天|时|小时|月))(?:\s*[·×*]\s*\d{1,2}薪)?/
const degree = /(?:学历不限|本科|专科|大专|博士|硕士|高中|中专|中技|初中)(?:及以上|以上|及以下)?/
const years =
  /(?:经验不限|不限经验|在校\/应届|在校生|应届(?:毕业)?生|(?<!\d)\d{1,2}\s*(?:[-~至]\s*\d{1,2})?年(?:及以上|以上|以下|以内)?)/
const privateInfo =
  /@|(?:https?:)?\/\/|www\.|1[3-9](?:[\s-]*\d){9}|微信(?:号|[:：])|手机号|联系电话|联系邮箱|身份证|简历附件|<[^<>]+>/i
const person =
  /先生|女士|小姐|人事专员|招聘专员|人力资源部|在线沟通|立即沟通|继续沟通|刚刚活跃|今日活跃|招聘者|·\s*(?:HR|经理|总监|主管)/i
const navigation =
  /^(?:首页|职位|搜索|公司|消息|我的|登录|注册|我的简历|扫码登录|切换城市|职位推荐|推荐职位|热门职位|职位详情|岗位职责|职位描述|任职要求|相关推荐|查看更多|安全验证|BOSS直聘|下一页|上一页|不限|全部|筛选|收藏|举报|投递简历)$/
const cityNames =
  /^(广州|深圳|东莞|佛山|珠海|中山|惠州|江门|汕头|北京|上海|天津|重庆|杭州|宁波|成都|武汉|西安|南京|苏州|长沙|郑州|无锡|合肥|厦门|福州|青岛|济南|南昌|南宁|昆明|贵阳|沈阳|大连|石家庄|太原|海口|兰州|长春|哈尔滨|乌鲁木齐|远程)(?:市)?(?:$|[·•・\s]|[\u4e00-\u9fa5]{1,6}区)/
const companyHint =
  /公司|科技|集团|工作室|研究院|电子|智能|信息技术|股份|软件|实业|通信|半导体|汽车|机器人|医疗|网络|实验室|有限责任|企业/
const clean = (s) =>
  String(s || '')
    .replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
const official = (raw) => {
  const code = raw?.trim().match(detail)?.[1]
  return code ? 'https://www.zhipin.com/job_detail/' + code + '.html' : ''
}
function cityOf(s, explicit = false) {
  const value = clean(s)
    .replace(/^[【[]|[】\]]$/g, '')
    .replace(/^.{2,5}(?:省|自治区)/, '')
  const name =
    value.match(cityNames)?.[1] ||
    value.match(/^([\p{Script=Han}]{2,8}?)(?:市(?:$|[^\s]{1,5}区)|[·•・][^\s]*区.*)$/u)?.[1]
  if (name) return name
  if (!explicit || /^(?:广深优先|全部城市|全国|不限)$/.test(value)) return ''
  const head = value.split(/[·•・\s/]/)[0].replace(/市$/, '')
  return /^[\p{Script=Han}]{2,10}$/u.test(head) ? head : ''
}

function readFields(lines, known, fallback) {
  const all = lines.join('\n')
  const salary = known.salary?.match(pay)?.[0] || all.match(pay)?.[0] || ''
  const title = clean(known.title?.replace(pay, '').replace(/\s*[【[][^】\]]+[】\]]$/, ''))
  const city =
    cityOf(known.place, true) ||
    lines.map((s) => cityOf(s)).find(Boolean) ||
    cityOf(fallback, true) ||
    '未注明'
  const pieces = lines.filter(
    (s) => s !== title && s !== known.place && !person.test(s) && !navigation.test(s) && !cityOf(s),
  )
  const candidates = pieces.filter(
    (s) =>
      !pay.test(s) &&
      !degree.test(s) &&
      !years.test(s) &&
      !/\d+人|融资|上市|轮$|工程师|实习生/.test(s),
  )
  const company = clean(
    known.company ||
      candidates.find((s) => companyHint.test(s)) ||
      candidates.findLast(
        (s) =>
          /[\p{Script=Han}]{2}/u.test(s) && !/嵌入式|单片机|开发|设计|编程|技术栈|驱动/.test(s),
      ),
  )
  if (
    !title ||
    !company ||
    title === company ||
    title.length > 120 ||
    company.length > 80 ||
    [title, company].some(
      (s) =>
        s.length < 2 ||
        navigation.test(s) ||
        privateInfo.test(s) ||
        person.test(s) ||
        !/[\p{L}]/u.test(s),
    )
  )
    return
  const education = all.match(degree)?.[0] || ''
  const experience = all.match(years)?.[0] || ''
  const description = [
    ...new Set(
      pieces.filter(
        (s) => ![salary, company, education, experience].includes(s) && !privateInfo.test(s),
      ),
    ),
  ]
    .join(' · ')
    .slice(0, 1400)
  return { title, company, city, url: known.url || '', description, salary, education, experience }
}

function readText(lines, city, add) {
  const starts = []
  for (const [i, line] of lines.entries()) {
    if (line.length > 180) continue
    const salary = line.match(pay)
    if (!salary) continue
    let title = line.slice(0, salary.index).trim()
    let start = i
    if (!title || cityOf(title)) {
      start--
      if (start >= 0 && cityOf(lines[start])) start--
      title = lines[start]
    }
    if (title) starts.push({ start, title, salary: salary[0] })
  }
  for (const [index, entry] of starts.entries()) {
    const block = lines.slice(
      entry.start,
      Math.min(starts[index + 1]?.start ?? lines.length, entry.start + 18),
    )
    if (block.some((s) => privateInfo.test(s) && !official(s))) continue
    const urls = [...new Set(block.map(official).filter(Boolean))]
    if (urls.length > 1) continue
    const content = block.filter((s) => !official(s))
    const body = content.join('\n')
    if (!years.test(body) && !degree.test(body) && !content.some((s) => cityOf(s))) continue
    add(readFields(content, { ...entry, url: urls[0] }, city))
  }
}

const cards =
  '.job-card-wrap,.job-card-wrapper,.job-card-item,.job-list-item,.job-primary,.job-card'
const links = 'a[href*="/job_detail/"]'
const cardInfo =
  '.company-name,.company-text .name,.company-info .name,.company-title,a[href*="/gongsi/"]'
function linesOf(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const lines = []
  while (walker.nextNode()) {
    for (const s of walker.currentNode.data.split(/[\n\r\t]+/).map(clean)) if (s) lines.push(s)
  }
  return lines
}
function readHTML(html, city, add) {
  // A template's contents stay in an inert document. Never attach any nodes,
  // resolve browser properties such as .href, or copy markup to the dashboard.
  const template = document.createElement('template')
  template.innerHTML = html
  const root = template.content
  for (const node of root.querySelectorAll(
    'script,style,noscript,iframe,object,embed,svg,form,template,nav,header,footer,aside,dialog,[role="navigation"],[role="dialog"],[hidden],[inert],[aria-hidden="true"],.hidden,.hide,[class*="blur"],.chat-wrap,.job-detail-panel,.job-detail-container,.job-detail-box,.job-detail-right',
  ))
    node.remove()
  for (const node of root.querySelectorAll('[style]')) {
    const style = node.style
    if (
      style.display === 'none' ||
      style.contentVisibility === 'hidden' ||
      /hidden|collapse/.test(style.visibility) ||
      (style.opacity && Number(style.opacity) === 0) ||
      /blur\(/.test(style.filter)
    )
      node.remove()
  }
  const groups = new Set()
  for (const a of root.querySelectorAll(links)) {
    let card = a.closest(cards) || a.closest('.job-card-box,.job-card-body,li,article')
    if (!card) {
      for (let el = a; el; el = el.parentNode) {
        if (el.querySelectorAll(links).length > 1) break
        if (el.querySelector(cardInfo) || (pay.test(el.textContent) && linesOf(el).length >= 4)) {
          card = el
          break
        }
      }
    }
    if (card) groups.add(card)
    else a.remove()
  }
  // Also handle cards that have no link. An invalid link must never be
  // downgraded to a reference-only result by the text fallback.
  for (const node of root.querySelectorAll(cards + ',.job-card-box,.job-card-body,article,li')) {
    if (
      node.closest(cards) === node ||
      (!node.parentElement?.closest(cards) && node.querySelector('.job-name,.job-title'))
    )
      groups.add(node)
  }
  for (const card of groups) {
    if (!root.contains(card)) continue
    if (card !== root) card.remove()
    const anchors = card.matches?.(links) ? [card] : [...card.querySelectorAll(links)]
    const url = official(anchors[0]?.getAttribute('href'))
    if (anchors.some((a) => !url || official(a.getAttribute('href')) !== url)) continue
    if ([...card.querySelectorAll('a[href]')].some((a) => !safeLink(a))) continue
    const first = (selector) => clean(card.querySelector(selector)?.textContent)
    const data = {
      title:
        first('.job-name,.job-title .name') ||
        linesOf(anchors[0] || card.querySelector('.job-title') || card)[0],
      company: first(cardInfo) || first('.job-card-footer .boss-name,.company-info .boss-name'),
      place: first('.company-location,.job-area,.job-location,.job-address,.job-area-wrapper'),
      salary: first('.job-salary,.salary,.salary-desc,.salary-text,.red'),
      url,
    }
    const lines = linesOf(card)
    if (lines.some((s) => privateInfo.test(s)) || (!url && !pay.test(lines.join('\n')))) continue
    add(readFields(lines, data, city))
  }
  if (groups.has(root)) return
  for (const a of root.querySelectorAll('a[href]')) if (!safeLink(a)) a.remove()
  readText(linesOf(root), city, add)
}

function safeLink(a) {
  return /^(?:\/(?!\/)|#|(?:https:)?\/\/(?:(?:www|m)\.)?zhipin\.com\/)/.test(
    a.getAttribute('href').trim(),
  )
}

export function parseBossPaste({ html = '', text = '', city = '' } = {}) {
  const jobs = []
  const seen = new Set()
  const add = (job) => {
    if (!job || jobs.length >= 50) return
    const key =
      job.url || JSON.stringify([job.title, job.company, job.city]).normalize('NFKC').toLowerCase()
    if (seen.has(key)) return
    seen.add(key)
    jobs.push(job)
  }
  if (typeof html === 'string' && html.trim()) {
    if (html.length <= 2000000) readHTML(html, city, add)
  } else if (typeof text === 'string' && text.length <= 200000) {
    readText(
      text
        .split(/[\r\n\t]+/)
        .map(clean)
        .filter(Boolean),
      city,
      add,
    )
  }
  return jobs
}
