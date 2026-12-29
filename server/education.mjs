// A word in a posting, a project or a supervisor's title is not evidence
// about the applicant. Identify the owner and context before comparing levels.
export const educationOptions = ['高中', '大专', '本科', '硕士', '博士']

const levels = [
  ['博士', /博士(?:研究生|生)?|(?<![a-z])(?:ph\.?d|doctorate|doctor of)\b/i],
  ['硕士', /硕士(?:研究生|生)?|研究生|(?<![a-z])(?:master(?:['’]s)?|m\.?sc|m\.?eng|m\.s)\b/i],
  ['本科', /本科生?|学士|(?<![a-z])(?:bachelor(?:['’]s)?|b\.?sc|b\.?eng|b\.s)\b/i],
  ['大专', /大专|专科|高职|(?<![a-z])associate['’]?s?\s+degree\b/i],
  ['高中', /中专|高中|职高/],
]
const tokens = new RegExp(levels.map(([, pattern]) => pattern.source).join('|'), 'gi')
const eduHeading =
  /^(?:教育背景|教育经历|教育信息|教育情况|学习经历|学历教育|学历信息|就读经历|教育及培训|education\b|academic background\b)/i
const requirementsHeading =
  /^(?:岗位要求|岗位条件|任职要求|任职资格|招聘要求|招聘条件|报名要求|应聘要求|职位要求|job requirements\b)/i
const otherHeading =
  /^(?:工作(?:经历|经验|履历|背景|内容)|项目(?:经历|经验|背景|描述|名称)|技能|专业技能|实习|荣誉|获奖|证书|校园|在校经历|社会实践|科研|培训|团队|论文|职业规划|个人规划|招聘要求|work experience|employment|projects?|skills?|awards?|publications?)/i
const personalHeading =
  /^(?:基本信息|个人信息|个人资料|个人简介|自我介绍|个人概况|自我评价|求职意向|期望职位|profile\b|summary\b)/i
const field =
  /(最高学历|最高学位|学历(?:层次|水平|学位|\/学位)?|学位|教育程度|文化程度|degree|highesteducation)[:为是]*(?:全日制|非全日制|统招|普通|在职|在读|大学|研究型|专业型|[工理文学医法农教育经济管理艺术]{1,4}学){0,3}$/i
const schoolLabel =
  /(?:毕业院校|就读院校|院校名称|院校|就读于|学校名称|毕业于|教育背景|教育经历|毕业学校|大学名称|学校(?=\s*:))\s*:?\s*/g
const separator = /[|,;。!、•\t]/
const interval =
  /((?:19|20)\d\d)(?:[./年-](\d{1,2})(?!\d)月?)?年?\s*(?:~|至|—|–|--?|到)\s*(?:至?今|现在|present|((?:19|20)\d\d)(?:[./年-](\d{1,2})(?!\d))?)/i
const dateLabel =
  /(?:预计毕业(?:时间)?|毕业时间|毕业日期)\s*:?\s*((?:19|20)\d\d)(?:[./年-](\d{1,2})(?!\d))?/
const compact = (s) => s.replace(/\s+/g, '')

function parseRows(lines, now) {
  let section = 'header',
    group = 0
  return lines.map((raw, index) => {
    // Word table cells can become separate lines and PDFs can space out Han characters.
    const line = raw
      .replace(
        /(?:学\s+历|学\s+位|[本专]\s+科|[学硕博]\s+士|研\s*究\s*生|大\s+专|教\s*育\s*[背经]\s*[景历])/g,
        compact,
      )
      .replace(/^[#•·\s]+/, '')
    if (eduHeading.test(line)) {
      section = 'education'
      group++
    } else if (personalHeading.test(line)) {
      section = 'header'
      group++
    } else if (requirementsHeading.test(line)) {
      section = 'requirements'
      group++
    } else if (otherHeading.test(line)) {
      section = 'other'
      group++
    }
    const school =
      line
        .replace(schoolLabel, ' ')
        .match(/[\p{Script=Han}]{2,24}?(?:大学|学院|高等专科学校|职业技术学校)/u)?.[0] || ''
    const institution = !!school || /\b(?:university|college|institute of technology)\b/i.test(line)
    const dates = line.match(interval)
    const future =
      dates &&
      (+dates[1] > now.getFullYear() ||
        (+dates[1] === now.getFullYear() && +dates[2] > now.getMonth() + 1))
    return {
      line,
      index,
      section,
      group,
      school,
      institution,
      dates,
      future,
      degrees: [],
    }
  })
}

// Keep a preceding person's title across commas ("导师：某某，工学博士")
// but do not let a later annotation erase the candidate's own degree.
const otherPerson =
  /导师|指导|辅导|带教|同事|同学|团队|成员|老师|教师|教授|班主任|负责人|推荐人|同伴|上级|师兄|师姐|父亲|母亲|配偶|supervisor|advisor|mentor|professor/i
const indirect =
  /招聘|招收|招募|要求|资格条件|需具备|应聘者|候选人|面试|协助|配合|合作|培训|负责|参与|带领|聘用|组织|接待|面向|搭建|维护|荣获|竞赛|奖项|team members?|required|preferred/i
const planned =
  /报考|备考|考研|考博|推免|申请|计划|打算|准备|拟(?:于|录取|赴|攻读|就读)|希望|意向|目标|将来|未来|即将|放弃|未(?:获|取得|完成|就读)|没有|并非|不是|非$|applying|plan to|prospective/i
const notDegree =
  /^(?:生?导师|导(?:师|员)|指导|同事|团队|成员|后|招生|入学考试|考试|招考|管理系统|毕业论文|论文|系统|课题|要求|优先|及?以上|及?以下|或以上|起步|名额|招聘|[0-9]+人|[\/或](?:本科|专科|硕士|博士)|(?:学历|学位)(?:要求|优先|及?以上|论文|管理|认证|申请|考试)|[(]?(?:计划|未录取|未入学|拟录取|未就读|意向|申请中|肄业|退学))/
const technical =
  /\b(?:usb|spi|git|i2c|scrum|slave|modbus|msc class|mass storage|uvc)\b|主从|协议|接口|通信|存储|分支|总线|数据库|主机|节点|熟悉|掌握/i

function evidence(row, match, previous) {
  if (row.section === 'requirements' || row.future) return null
  if (previous?.group === row.group && previous.future && !row.dates && !previous.institution)
    return null
  const token = match[0]
  const left = row.line.slice(Math.max(0, match.index - 64), match.index)
  const right = row.line.slice(match.index + token.length, match.index + token.length + 48)
  const before = compact(left.split(separator).at(-1))
  const after = compact(right.split(separator)[0])
  const prior =
    !left.trim() && previous?.group === row.group && previous.line.length <= 20
      ? compact(previous.line)
      : ''
  const prefix = before || (field.test(prior) ? prior : '')
  const labeled = prefix.match(field)?.[1]
  const context = compact(left.split(/[;。!]/).at(-1))
  if (
    otherPerson.test(context) ||
    /(?:导师|指导|指导教师|推荐人|班主任|老师|教授|supervisor|advisor):?$/i.test(prior)
  )
    return null
  if (
    planned.test(before.replace(/^求职意向/, '')) ||
    /(?:计划|报考|申请|目标|拟录取|考研|考博):?$/.test(prior)
  )
    return null
  if (
    notDegree.test(after) ||
    /^(?:助教|助管|课程|宣讲|录取通知|复试|初试)/.test(after) ||
    /^(?:专科学校|本科(?:室|目|教学)|高中低|高职院校)/.test(token + after)
  )
    return null
  if (
    token === '研究生' &&
    /^(?:院|会|产|活|物|命|长|态|理|涯|源|成|意|效|教育|创新|竞赛|数学|支教)/.test(after)
  )
    return null
  const personalField =
    labeled &&
    /^(?:本人|目前|当前|最高|最终|第一|个人|所获|已获)?(?:学历|学位|文化程度|教育程度|degree|highesteducation)/i.test(
      prefix,
    )
  // 管理、设计、开发 can be part of the applicant's major.
  if (
    !personalField &&
    (indirect.test(before) ||
      /^(?:曾|主要|为)?(?:服务|开发|管理|设计|支持)(?:了|过|多名|\d+名)?$/.test(before))
  )
    return null
  if (/[a-z]/i.test(token) && technical.test(left + token + right)) return null
  if (/^master/i.test(token) && /^(?:[/\-]?slave|模式|branch|class|card)/i.test(after)) return null

  const current = /(?:在读|就读中|在校生|正在攻读|现攻读|现就读|currently studying|pursuing)/i.test(
    before + after,
  )
  const earned =
    /(?:取得|获得|已获)(?:[工理文医法农教育经济管理艺术]{1,4}学)?$/.test(before) ||
    /^[(]?已?毕业/.test(after)
  const record = (source, priority) => ({ source, priority, current, earned })
  if (labeled && (row.section !== 'other' || personalField)) {
    if (/^最高/.test(labeled)) return record('学历字段', 4)
    if (!/^第一学历/.test(prefix)) return record('学历字段', row.section === 'education' ? 2 : 3)
  }

  const firstPerson =
    /(?:本人|我是|本人是|已获(?:得)?|取得|获得|现为|正在攻读|现攻读)(?:[工理文医法农教育经济管理艺术]{1,4}学|全日制|在职)?$/.test(
      before,
    )
  const academic =
    /^(?:bachelor|master)['’]?s?\s+(?:of\b|degree\b)/i.test(token + right) ||
    /^(?:bachelor|master)['’]s$/i.test(token)
  const schoolRecord = row.institution && !!row.dates
  if (row.section === 'other' && !firstPerson && !schoolRecord) return null
  // A bare Master, MSC or M.S. can be a tool, title or abbreviation.
  if (
    /^(?:master|[bm]\.?(?:sc?|eng))$/i.test(token) &&
    !academic &&
    row.section !== 'education' &&
    !row.institution
  )
    return null

  const independent =
    !before ||
    /\s$/.test(left) ||
    /(?:全日制|统招|在职|大学|学院|专业|[工理文农医法]学|工程|技术|在读|就读|应届|20\d\d[届年]|[(·:])$/.test(
      before,
    )
  const end = !after || /^[)】\]·:.(]/.test(after)
  const credential =
    /^(?:在读|已?毕业|应届|学位|学历|在校|就读|全日制|在职|统招|非全日制|研究方向|专业|20\d\d)/.test(
      after,
    )
  const structured = row.section === 'education' || row.institution || !!row.dates
  if (
    structured &&
    (independent || row.institution || firstPerson) &&
    (end || credential || academic || /^\s/.test(right) || (!before && row.institution))
  )
    return record('教育经历', 2)
  if (firstPerson || academic || (independent && credential)) return record('简历自述', 2)
  if (
    row.section === 'header' &&
    row.index < 16 &&
    independent &&
    (end || /^\s/.test(right) || /^\d+年/.test(after))
  )
    return record('简历自述', 1)
  return null
}

function degreeDetails(matches, near, now) {
  const institution = near.find((r) => r.school)
  const school = institution?.school || ''
  let major = ''
  for (const r of near) {
    const value = r.line.match(
      /(?:所学专业|主修专业|专业名称|专业)\s*:\s*([\p{Script=Han}A-Za-z]{2,25})/u,
    )?.[1]
    if (value) {
      major = value
      break
    }
  }
  if (!major && school) {
    const rest = institution.line.split(school)[1] || ''
    const first = rest
      .replace(/(?:工|理|文|法|农|教育|经济|管理|艺术|医)学(?:学士|硕士|博士)/g, ' ')
      .replace(tokens, ' ')
      .replace(/(?:学位|学历|专业|全日制|在读|毕业|研究生)|[|/,:·()]/g, ' ')
      .trim()
      .split(/\s+/)[0]
    if (
      /^[\p{Script=Han}A-Za-z]{2,24}$/u.test(first) &&
      !/导师|指导|老师|学士|硕士|博士/.test(first)
    )
      major = first
    else
      major =
        near
          .find(
            (r) =>
              r !== institution &&
              !r.degrees.length &&
              !r.school &&
              !otherPerson.test(r.line) &&
              !/项目|工作|毕业|负责|协助/.test(r.line) &&
              /^[\p{Script=Han}]{2,20}(?:工程|科学|技术|管理|学|设计|专业)$/u.test(r.line),
          )
          ?.line.replace(/专业$/, '') || ''
  }
  const dates = near.find((r) => r.dates)?.dates
  const explicit = near.map((r) => r.line.match(dateLabel)).find(Boolean)
  const batch = near.map((r) => r.line.match(/((?:19|20)\d\d)\s*届/)).find(Boolean)
  const graduationYear = Number(dates?.[3] || explicit?.[1] || batch?.[1]) || null
  const month = Number(dates?.[4] || explicit?.[2])
  let graduated = null
  if (
    (dates && !dates[3]) ||
    matches.some((c) => c.current) ||
    near.some((r) => /^(?:在读|在校生|就读中)$/.test(r.line))
  )
    graduated = false
  else if (graduationYear && (graduationYear !== now.getFullYear() || (month >= 1 && month <= 12)))
    graduated =
      now.getFullYear() === graduationYear
        ? now.getMonth() + 1 >= month
        : now.getFullYear() > graduationYear
  else if (matches.some((c) => c.earned)) graduated = true
  return { school, major, graduationYear, graduated }
}

export function educationInfo(lines, now, manual = '') {
  const rows = parseRows(lines, now)
  const candidates = []
  for (const row of rows) {
    for (const match of row.line.matchAll(tokens)) {
      const proof = evidence(row, match, rows[row.index - 1])
      if (!proof) continue
      const degree = levels.find(([, re]) => re.test(match[0]))[0]
      row.degrees.push(degree)
      candidates.push({ row, degree, ...proof })
    }
  }
  candidates.sort(
    (a, b) =>
      b.priority - a.priority ||
      educationOptions.indexOf(b.degree) - educationOptions.indexOf(a.degree),
  )
  const detectedEducation = candidates[0]?.degree || ''
  const selectedEducation = educationOptions.includes(manual) ? manual : ''
  const education = selectedEducation || detectedEducation
  const educationSource = selectedEducation ? '手动指定' : candidates[0]?.source || ''
  const matches = candidates.filter((c) => c.degree === education)
  const single = new Set(candidates.map((c) => c.degree)).size <= 1
  const anchor =
    matches.find((c) => c.row.institution) || matches.find((c) => c.row.dates) || matches[0]
  const row = anchor?.row
  const near = []
  if (row) {
    near.push(row)
    for (const step of [-1, 1]) {
      for (let dist = 1; dist <= 3; dist++) {
        const next = rows[row.index + dist * step]
        if (
          !next ||
          next.future ||
          next.group !== row.group ||
          next.degrees.some((d) => d !== education)
        )
          break
        if (next.institution && near.some((r) => r.institution)) break
        if (next.dates && near.some((r) => r.dates)) break
        if (next.section !== 'other') near.push(next)
      }
    }
  }
  // A standalone "学历" field and the only education record can be far apart.
  // Never borrow a different degree's school or graduation date on correction.
  if (single && (!detectedEducation || row)) {
    for (const r of rows)
      if (
        !r.future &&
        (r.section === 'header' || r.section === 'education') &&
        (r.institution || dateLabel.test(r.line) || /\d{4}\s*届|专业\s*:/.test(r.line)) &&
        !near.includes(r)
      ) {
        if (r.institution && near.some((s) => s.institution)) continue
        near.push(r)
        if (near.length >= 12) break
      }
  }
  return {
    education,
    detectedEducation,
    selectedEducation,
    educationSource,
    ...degreeDetails(matches, near, now),
  }
}
