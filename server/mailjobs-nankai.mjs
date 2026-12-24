// Only the university's structured "职位投递邮箱" field can supply an address.
// Never take an address or URL from the body of an advert.
export const university = '南开大学就业网'
const base = 'https://career.nankai.edu.cn/correcruit/'
const detailUrl = (id) => base + 'content/id/' + id + '.html'
const day = 86400000
const cityGroups = [
  ['北京', 1],
  ['天津', 2],
  ['重庆', 3],
  ['上海', 4],
  ['南京 苏州 无锡 常州 南通', 10],
  ['杭州 绍兴 宁波 温州 嘉兴', 11],
  ['合肥', 12],
  ['福州 厦门', 13],
  ['济南 青岛', 15],
  ['武汉', 17],
  ['长沙', 18],
  ['广州 深圳 珠海 中山 佛山 东莞 惠州 广东', 19],
  ['成都', 21],
  ['西安', 24],
]

export function plain(html = '') {
  return html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;|&#39;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/[ \t\r\n\u0000-\u001f\u200b\uFEFF]+/g, ' ')
    .trim()
}

const normalize = (value) => value.replace(/\s/g, '').toLowerCase()
const knownDate = (value) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value

function salaryOf(raw) {
  const range = raw.match(/^(\d+)-(\d+)元$/)
  if (range) return Number(range[1]) / 1000 + '-' + Number(range[2]) / 1000 + 'K'
  const min = raw.match(/^(\d+)元以上$/)
  if (min) return Number(min[1]) / 1000 + 'K+'
  return raw || '面议'
}

function readList(html, keyword, today) {
  const ids = []
  for (const [, block] of html.matchAll(/<li>\s*<div class="date">([\s\S]*?)<\/li>/gi)) {
    const [, id, title] =
      block.match(/href="\/correcruit\/content\/id\/(\d+)\.html"[^>]*>([^<]+)<\/a>/i) || []
    if (!id || title.length > 38 || !normalize(title).includes(normalize(keyword))) continue
    if (/招聘公告|招聘简章|招聘启事|招聘会|校园招聘|岗位合集|已截止/.test(title)) continue
    const [, d, ym] = block.match(/class="day">(\d{1,2})<[\s\S]*?class="year">(\d{4}\.\d{2})</) || []
    const date = ym?.replace('.', '-') + '-' + d?.padStart(2, '0')
    if (!knownDate(date) || date > today || Date.parse(today) - Date.parse(date) > 90 * day) continue
    ids.push(id)
  }
  return ids
}

function deadlineOf(description) {
  const formats = /(?:截止|截至|有效期至|报名时间|投递时间)/
  const text = description.replace(/\s/g, '')
  if (!formats.test(text)) return undefined
  const date = text.match(/(?:截止|截至|有效期至)[^\d。]{0,8}(20\d{2})[年./-](\d{1,2})[月./-](\d{1,2})/)
  if (!date) return null // Unclear date range, don't infer availability.
  const value = date[1] + '-' + date[2].padStart(2, '0') + '-' + date[3].padStart(2, '0')
  return knownDate(value) ? value : null
}

export function parsePosting(html, id, today) {
  const header = html.match(/<div class="title1">([\s\S]*?)发布时间：(\d{4}-\d{2}-\d{2})/)
  if (!header || !/^\d+$/.test(id)) return null
  const [, fields, publishedAt] = header
  if (!knownDate(publishedAt) || publishedAt > today) return null
  const title = plain(fields.match(/<a\b[^>]*>([^<]+)<\/a>/)?.[1])
  const company = plain(fields.match(/<div class="company">([\s\S]*?)<\/div>/)?.[1])
  const salary = salaryOf(plain(fields.match(/<p\b[^>]*>([^<]*)<\/p>/)?.[1]))
  const email = fields.match(
    /<span>职位投递邮箱：<\/span>\s*([A-Za-z0-9_.+-]+@[\w.-]+\.[a-zA-Z]{2,})\s*<\/div>/,
  )?.[1]
  const region = plain(fields.match(/工作地域：<\/span>([^<]+)/)?.[1])
  const education =
    plain(fields.match(/学历要求：<\/span>([^<]+)/)?.[1]).replace(/(硕士|博士)研究生/g, '$1') || '未注明'
  if (!title || title.length > 50 || !company || !email || email.length > 254 || !region) return null
  const content = html.split('<div class="zpnr">')[1]?.split(/<div class="(?:bottom|footer)"/)[0]
  const description = plain(content)
    .replace(/\s*\*\s*职位描述：\s*/, '\n')
    .replace(/^\* /, '')
    .trim()
  if (description.length < 40 || description.length > 6000) return null
  const normalized = normalize(description)
  // Do not offer automatic submission when another channel, supporting
  // documents, or a special subject / filename format might be required.
  if (
    /已结束|已截止|暂停招聘|已过期|已招满|已停招|停止招聘|网申|扫码|不接收|不接受邮件|不接受简历|邮件.{0,6}(标题|主题)|命名|简历.{0,4}格式|附件|报名表|成绩单|证明材料|作品集|身份证|扫描件|仅供咨询|仅作咨询/.test(
      normalized,
    )
  )
    return null
  if (normalized.match(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/g)?.some((addr) => addr !== email.toLowerCase()))
    return null
  const deadline = deadlineOf(description)
  if (deadline === null || (deadline && deadline < today)) return null
  const place = description.match(/工作(?:地点|城市)[:：]\s*([\u4e00-\u9fa5]{2,5})(?:\s|。|$)/)?.[1]
  const city = /远程/.test(title) ? '远程' : place?.replace(/市$/, '') || region.replaceAll('市', '')
  const cohort = (title + normalized).match(/20\d{2}(?:届|年毕业)/)?.[0]?.replace('年毕业', '届')
  const years = normalized.match(/\d{1,2}年以上.{0,8}(?=经验)/)?.[0]
  const type = /实习/.test(title) ? '实习' : description.includes('全职') ? '全职' : '未注明'
  return {
    id: 'mail-nk-' + id,
    title,
    company,
    salary,
    city,
    experience: cohort || years || '未注明',
    education,
    type,
    description,
    url: detailUrl(id),
    email,
    source: university,
    publishedAt,
    verifiedAt: today,
    ...(deadline ? { deadline } : {}),
  }
}

export async function searchUniversity({ keywords, city, read, today, existing }) {
  const terms = [...new Set(keywords)].slice(0, 2)
  const area = cityGroups.find(([cities]) => cities.split(' ').includes(city))?.[1]
  let failures = 0
  const lists = await Promise.all(
    terms.map(async (keyword) => {
      const query = new URLSearchParams({ keywords: keyword })
      if (area) query.set('sel_area', String(area))
      try {
        const html = await read(base + 'index.html?' + query)
        if (!html.includes('招聘信息') || !html.includes('name="keywords"')) throw new Error()
        return readList(html, keyword, today).filter((id) => !existing.has('mail-nk-' + id))
      } catch {
        failures++
        return []
      }
    }),
  )
  // Alternate terms so that a broad search cannot displace a more specific one.
  const ids = new Set()
  for (let i = 0; i < 20; ++i) for (const list of lists) if (list[i]) ids.add(list[i])
  const jobs = []
  const picks = [...ids].slice(0, 8)
  for (let index = 0; index < picks.length; index += 3) {
    const results = await Promise.all(
      picks.slice(index, index + 3).map(async (id) => {
        try {
          return parsePosting(await read(detailUrl(id)), id, today)
        } catch {
          failures++
          return null
        }
      }),
    )
    jobs.push(...results.filter(Boolean))
  }
  return { jobs, failures }
}
