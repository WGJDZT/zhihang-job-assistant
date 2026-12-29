export const standard = {
  minimum: 40,
  salary: 0,
  years: -1,
  degree: '',
  kind: '',
  block: '',
  pending: false,
  hideBlocked: false,
}
export const floors = [0, 5, 6, 8, 10, 12, 15, 20, 25, 30, 40, 50]
export const levels = [-1, 0, 1, 2, 3, 4, 5, 8, 10]
export const degrees = ['', '学历不限', '高中及以下', '大专', '本科', '硕士', '博士', '未注明']
function requiredDegree(value) {
  const text = String(value || '')
  if (/不限|无学历要求/.test(text)) return '学历不限'
  if (/初中|高中|中专|中技|职高/.test(text)) return '高中及以下'
  if (/大专|专科|高职/.test(text)) return '大专'
  if (/本科|学士/.test(text)) return '本科'
  if (/博士/.test(text) && !/硕士/.test(text)) return '博士'
  if (/硕士|研究生/.test(text)) return '硕士'
  return '未注明'
}
export const scores = [0, 40, 50, 60, 70, 75, 80, 85, 90, 95]
export const kinds = ['', '排除实习和兼职', '仅实习', '仅校招或应届', '仅兼职']
export function cleanPrefs(raw) {
  const prefs = { ...standard }
  for (const [key, choices] of Object.entries({
    minimum: scores,
    salary: floors,
    years: levels,
    degree: degrees,
    kind: kinds,
  })) {
    if (choices.includes(raw?.[key])) prefs[key] = raw[key]
  }
  prefs.pending = raw?.pending === true
  prefs.hideBlocked = raw?.hideBlocked === true
  if (typeof raw?.block === 'string') prefs.block = raw.block.trim().slice(0, 180)
  return prefs
}
const clean = (val) =>
  String(val || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s,，]/gu, '')
// Compare lower bounds in thousands of yuan per month. Don't guess working
// days for internships or treat hourly rates and bonus months as base pay.
export function monthlySalary(raw) {
  const text = clean(raw)
  if (
    !text ||
    /面议|日薪|时薪|周薪|每天|每小时|每周|每次|\/(?:天|日|时|小时|周|次|件|单)|以下|以内|不超过/.test(
      text,
    )
  )
    return 0
  const match = text.match(
    /^(?:人民币|月薪|年薪|￥|¥)?(\d+(?:\.\d+)?)([k千万w元]?)(?:[-~至–—](\d+(?:\.\d+)?)([k千万w元]?))?(?:元)?(?:\/?(?:年|月))?(?:以上|起|\+)?(?:[·×*]\d+(?:\.\d+)?薪)?$/u,
  )
  if (!match) return 0
  const unit = match[2] || match[4] || '元'
  if (!match[2] && !match[4] && +match[1] < 1000) return 0
  const mul = { k: 1, 千: 1, 万: 10, w: 10, 元: 0.001 }
  const value = +match[1] * mul[unit]
  if (match[3] && +match[3] * mul[match[4] || unit] < value) return 0
  return /年/.test(text) ? value / 12 : value
}
export function minExperience(input) {
  const s = clean(input)
  if (/不限|无需经验|应届|在校|实习|无经验|校招/.test(s)) return 0
  if (/^\d+年(?:以内|以下)/.test(s)) return 0
  const m = s.match(/(\d+)(?:年)?(?:[-~至–—]\d+)?年/)
  return m ? +m[1] : null
}
export function preferenceTest(prefs, hidden) {
  const exclude = (reason) => {
    hidden?.(reason)
    return false
  }
  const blocks = prefs.block
    .split(/[\n,，、；;]+/)
    .map(clean)
    .filter(Boolean)
  return (job, processed) => {
    if (prefs.pending && processed) return exclude('已有记录')
    if (prefs.hideBlocked && job.blockers?.length) return exclude('门槛不符')
    if (prefs.degree && requiredDegree(job.education) !== prefs.degree) return exclude('岗位学历')
    if (prefs.salary && monthlySalary(job.salary) < prefs.salary) return exclude('薪资条件')
    if (prefs.years >= 0) {
      const min = minExperience(job.experience)
      if (min === null || min > prefs.years) return exclude('经验条件')
    }
    const type = job.title + ' ' + (job.type || '') + ' ' + (job.experience || '')
    if (prefs.kind === kinds[1] && /实习|兼职/.test(type)) return exclude('岗位类型')
    if (prefs.kind === kinds[2] && !/实习/.test(type)) return exclude('岗位类型')
    if (prefs.kind === kinds[3] && !/校招|应届|校园招聘/.test(type)) return exclude('岗位类型')
    if (prefs.kind === kinds[4] && !/兼职/.test(type)) return exclude('岗位类型')
    if (blocks.length) {
      const name = clean(job.title) + '|' + clean(job.company)
      if (blocks.some((word) => name.includes(word))) return exclude('排除词')
    }
    return true
  }
}
