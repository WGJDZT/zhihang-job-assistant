// Public job listings only. Never forward résumé text, identity, cookies or credentials.
const TENCENT = '腾讯招聘'
const NCSS = '国家大学生就业服务平台'
const tcCities = { 深圳: 1, 北京: 2, 上海: 3, 广州: 5, 武汉: 6, 杭州: 7, 成都: 8, 西安: 9 }
const ncssCities = {
  北京: 11,
  天津: 12,
  上海: 31,
  重庆: 50,
  广州: 440100,
  深圳: 440300,
  佛山: 440600,
  东莞: 441900,
  珠海: 440400,
  惠州: 441300,
  中山: 442000,
  江门: 440700,
  汕头: 440500,
  杭州: 330100,
  宁波: 330200,
  温州: 330300,
  成都: 510100,
  郑州: 410100,
  武汉: 420100,
  西安: 610100,
  南京: 320100,
  苏州: 320500,
  无锡: 320200,
  合肥: 340100,
  厦门: 350200,
  福州: 350100,
  长沙: 430100,
  青岛: 370200,
  济南: 370100,
  南昌: 360100,
  南宁: 450100,
  昆明: 530100,
  贵阳: 520100,
  沈阳: 210100,
  大连: 210200,
  石家庄: 130100,
  太原: 140100,
  海口: 460100,
  兰州: 620100,
  长春: 220100,
  哈尔滨: 230100,
  乌鲁木齐: 650100,
}
const unknown = '未注明'
const cache = new Map()

async function request(url, signal, parse, { detail = false, city = '' } = {}) {
  signal.throwIfAborted()
  const key = url + '#' + city
  const saved = cache.get(key)
  if (saved?.expires > Date.now()) return saved.value
  const response = await fetch(url, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(detail ? 2400 : 4000)]),
    redirect: 'error',
  })
  if (!response.ok) throw new Error('HTTP ' + response.status)
  const value = parse(await response.text())
  if (value != null) {
    if (cache.size >= 230) cache.delete(cache.keys().next().value)
    cache.set(key, { value, expires: Date.now() + (detail ? 3600000 : 300000) })
  }
  return value
}

const entities = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
function plain(html) {
  return String(html ?? '')
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\b[^>]*>|<\/(?:p|li|div|h\d|tr)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x[a-f\d]+|#\d+|\w+);/gi, (full, code) => {
      if (code[0] !== '#') return Object.hasOwn(entities, code) ? entities[code] : full
      const value = code[1] === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1))
      return value >= 32 && value <= 0x10ffff ? String.fromCodePoint(value) : ' '
    })
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ *\n\s*/g, '\n')
    .trim()
}

function experience(text) {
  const value = plain(text)
  const digits = { 一: 1, 两: 2, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 }
  return (
    value.replace(/^[一二两三四五六七八九十](?=年)/, (d) => digits[d]).replace(/工作经验$/, '') ||
    unknown
  )
}

function tencentList(keyword, city, signal) {
  const params = new URLSearchParams({ language: 'zh-cn', keyword, pageIndex: 1, pageSize: 20 })
  if (Object.hasOwn(tcCities, city)) params.set('cityId', tcCities[city])
  return request(
    'https://careers.tencent.com/tencentcareer/api/post/Query?' + params,
    signal,
    (text) => {
      const { Code, Data } = JSON.parse(text)
      if (Code !== 200 || !Array.isArray(Data?.Posts)) throw new Error('响应异常')
      return Data.Posts.filter((p) => /^\d+$/.test(p.PostId) && p.IsValid !== false && p.RecruitPostName)
        .filter((p) => !city || p.LocationName?.includes(city))
        .slice(0, 4)
        .map((p) => {
          const title = plain(p.RecruitPostName)
          const date = p.LastUpdateTime?.match(/(\d{4})年(\d{1,2})月(\d{1,2})日/)
          const years = experience(p.RequireWorkYearsName)
          return {
            id: 'tencent-' + p.PostId,
            title,
            company: '腾讯',
            city: plain(p.LocationName) || unknown,
            salary: '面议',
            experience: years,
            education: unknown,
            type: /实习/.test(title) ? '实习' : '社招',
            description: plain(p.Responsibility).slice(0, 3500) || '请在腾讯招聘页面查看岗位要求。',
            url: 'https://careers.tencent.com/jobdesc.html?postId=' + p.PostId,
            source: TENCENT,
            publishedAt: date
              ? [date[1], date[2].padStart(2, '0'), date[3].padStart(2, '0')].join('-')
              : '',
          }
        })
    },
    { city },
  )
}

function salary(low, high) {
  if (!(high > 0 && low > 0 && high >= low)) return '面议'
  return (low === high ? high : low + '-' + high) + 'K'
}

function ncssList(keyword, city, signal) {
  const params = new URLSearchParams({ jobName: keyword, offset: 1, limit: 30 })
  if (Object.hasOwn(ncssCities, city)) params.set('areaCode', ncssCities[city])
  return request(
    'https://www.ncss.cn/student/jobs/jobslist/ajax/?' + params,
    signal,
    (text) => {
      const { flag, data } = JSON.parse(text)
      if (!flag || !Array.isArray(data?.list)) throw new Error('响应异常')
      return data.list
        .filter((p) => p.jobName && p.recName && /^[a-z\d-]+$/i.test(p.jobId))
        .filter((p) => p.jobName.length <= 80 && String(p.recruitType) !== '1')
        .filter((p) => {
          const requiredCity = p.jobName.match(/工作地点\s*[:：]\s*([\u4e00-\u9fa5]{2,8})[）)]/)?.[1]
          return !requiredCity || !city || requiredCity.includes(city)
        })
        .map((p) => {
          const title = plain(p.jobName)
          const published = Number(p.publishDate || p.updateDate)
          const cityLabel = Object.hasOwn(ncssCities, city) ? city : plain(p.areaCodeName)
          return {
            id: 'ncss-' + p.jobId,
            title,
            company: plain(p.recName),
            city: cityLabel || unknown,
            salary: salary(p.lowMonthPay, p.highMonthPay),
            education: plain(p.degreeName) || unknown,
            type: /实习/.test(title) ? '实习' : unknown,
            experience: /应届/.test(title) ? '应届生' : unknown,
            description: p.major ? '专业要求：' + plain(p.major) : '请在职位原页查看岗位要求。',
            url: 'https://www.ncss.cn/student/jobs/' + p.jobId + '/detail.html',
            source: NCSS,
            publishedAt:
              published > 0 && published < 1e13
                ? new Date(published + 8 * 3600000).toISOString().slice(0, 10)
                : '',
          }
        })
        .sort((a, b) => {
          // Prefer a direct title match with published pay over incidental mentions.
          const term = keyword.toLowerCase().replace(/\s/g, '')
          const weight = (job) =>
            Number(job.title.toLowerCase().replace(/\s/g, '').startsWith(term)) * 2 +
            Number(job.salary !== '面议')
          return weight(b) - weight(a)
        })
    },
    { city },
  )
}

function ncssDetail(html) {
  const block = html
    .split(/<div\s+class="jobdetail-box"[^>]*>/i)[1]
    ?.split(/<div\s+class="con-right\b/i)[0]
  if (!block) return null
  const description = plain(block).slice(0, 3500)
  const type = html.match(/\[\s*<span>(全职|实习|兼职)<\/span>\s*\]/)?.[1]
  const locations = [...html.matchAll(/class="site-tag">([^<]+)<\/div>/g)].map((m) => plain(m[1]))
  const update = { locations }
  if (description) update.description = description
  if (type) update.type = type
  // Only use an address explicitly identified for receiving CVs. A generic contact is insufficient.
  const address = description.match(
    /(?:简历(?:投递|接收|投送)?(?:邮箱|电子邮箱)|招聘邮箱|投递邮箱|简历(?:请)?(?:发送|投递|投|发)(?:至|到))\s*[:：]?\s*([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})/i,
  )
  if (
    address &&
    description.split('@').length === 2 &&
    !/请勿|不要投|不收取|不接收|不接受|停止接收/.test(description)
  )
    update.email = address[1]
  return update
}

function locationName(location) {
  const district = location.replace(/^.*?(?:省|自治区)/, '')
  return district.match(/^(.{2,8}?)市/)?.[1] || district
}

// Group identical university repostings and interleave keywords so a common term
// does not consume the whole detail request budget.
function combine(batches, limit) {
  const unique = new Map()
  for (let i = 0; i < Math.max(0, ...batches.map((list) => list.length)); i++) {
    for (const batch of batches) {
      const job = batch[i]
      if (!job) continue
      const key = [job.company, job.title, job.city].join('|').replace(/\s/g, '').toLowerCase()
      if (!unique.has(key)) unique.set(key, job)
    }
  }
  return Array.from(unique.values()).slice(0, limit)
}

async function enrich(jobs, city, signal) {
  const result = jobs.slice()
  let next = 0
  async function worker() {
    while (next < jobs.length && !signal.aborted) {
      const index = next++
      const job = jobs[index]
      let detail
      try {
        detail = await request(job.url, signal, ncssDetail, { detail: true })
      } catch {
        // Keep the original query record and its official URL on detail timeout.
      }
      if (!detail) continue
      const { locations, ...fields } = detail
      const places = locations.map(locationName)
      if (city && places.length && !places.some((place) => place.includes(city) || place === '全国')) {
        result[index] = null
        continue
      }
      if (/实习生/.test(job.title)) fields.type = '实习'
      // Detailed requirements occasionally conflict with the broad listing filter.
      if (
        /本科|不限|未注明/.test(job.education) &&
        /硕士及以上学历/.test(fields.description) &&
        !/本科|硕士及以上学历优先/.test(fields.description)
      )
        fields.education = '硕士及以上'
      else if (/不限|未注明/.test(job.education) && /要求本科及以上学历/.test(fields.description)) {
        fields.education = '本科及以上'
      }
      result[index] = { ...job, ...fields, city: city || places[0] || job.city }
    }
  }
  await Promise.all(Array.from({ length: 3 }, worker))
  return result.filter((j) => j && (!city || j.city.includes(city)))
}

async function searchSource(name, keywords, city, signal) {
  const lookup = name === NCSS ? ncssList : tencentList
  const responses = await Promise.allSettled(keywords.map((word) => lookup(word, city, signal)))
  const available = responses.filter((r) => r.status === 'fulfilled').map((r) => r.value)
  let jobs = combine(available, name === NCSS ? 14 : 10)
  if (name === NCSS) jobs = await enrich(jobs, city, signal)
  const source = { name, count: jobs.length }
  if (!available.length) source.error = '暂时无法获取岗位，请稍后重试。'
  else if (available.length < keywords.length) source.error = '部分关键词检索失败。'
  return { jobs, source }
}

export async function fetchLiveJobs({ keywords = [], city = '', signal } = {}) {
  const terms = [
    ...new Set(
      keywords
        .filter((word) => typeof word === 'string')
        .map((word) => word.trim())
        .filter((word) => word && word.length <= 40 && !/[@\r\n]|\d{6}/.test(word)),
    ),
  ].slice(0, 4)
  if (!terms.length) return { jobs: [], sources: [] }
  const target = city
    .trim()
    .replace(/市$/, '')
    .replace(/^(全国|不限)$/, '')
  const deadline = AbortSignal.timeout(7500)
  const combined = signal ? AbortSignal.any([deadline, signal]) : deadline
  const results = await Promise.all(
    [NCSS, TENCENT].map((name) => searchSource(name, terms, target, combined)),
  )
  return { jobs: results.flatMap((r) => r.jobs), sources: results.map((r) => r.source) }
}
