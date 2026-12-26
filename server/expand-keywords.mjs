import { assertNoName, resolveTerms } from '../shared/job-terms.mjs'
import { InputError } from './resume.mjs'
import { embeddedRole } from './embedded.mjs'

// Keys correspond to the directions identified by analyzeResume. These terms
// broaden searches only. They are not treated as skills or scoring evidence.
const related = new Map([
  ['AI应用工程师', 'AIGC AI运营 AI产品助理 提示词工程师 AI训练师 智能体开发'],
  ['AI产品经理', 'AI产品助理 大模型产品经理 AI产品策划 AIGC产品 AI产品运营'],
  ['AI产品运营', 'AI产品运营 智能体运营 大模型运营 AI内容运营 AIGC运营'],
  ['计算机视觉工程师', '图像算法 机器视觉 视觉工程师'],
  ['算法工程师', '机器学习工程师 算法开发 算法研究员'],
  ['数据工程师', '数仓开发 数据平台 ETL开发 数据工程师'],
  ['数据分析师', '经营分析 业务分析 数据可视化 BI分析'],
  ['前端开发工程师', '前端工程师 Web前端 前端开发'],
  ['移动开发工程师', '移动端开发 客户端开发 APP开发'],
  ['测试工程师', '功能测试 QA工程师 测试开发工程师'],
  ['运维工程师', 'SRE 系统运维 运维开发 云运维'],
  ['后端开发工程师', '后端开发 服务端开发 后端工程师'],
  ['软件工程师', '软件研发 软件开发工程师 全栈开发'],
  ['产品经理', '产品专员 产品设计 需求分析师'],
  ['项目经理', '项目专员 项目协调 项目管理专员'],
  ['新媒体运营', '新媒体运营 内容策划 社媒运营 短视频运营'],
  ['电商运营', '电商运营助理 电商运营专员 平台运营'],
  ['产品运营', '运营助理 社群运营 用户增长'],
  ['UI设计师', 'UX设计 UI设计师 用户体验设计'],
  ['平面设计师', '平面设计师 视觉设计师 品牌设计师'],
  ['市场营销', '市场推广 品牌营销 营销策划'],
  ['销售', '销售代表 销售顾问 客户开发'],
  ['客服专员', '客服代表 在线客服 售后客服'],
  ['人力资源', '人事专员 人力资源专员 招聘助理'],
  ['行政专员', '行政文员 行政管理 文秘'],
  ['财务会计', '会计助理 财务专员 总账会计'],
  ['法务专员', '法务助理 合规专员 法务专员'],
  ['教师', '老师 课程研发 教研员'],
  ['护理', '护理人员 临床护理'],
  ['机械工程师', '机械研发 机械设计工程师 结构设计'],
  [embeddedRole, '嵌入式开发 单片机开发 MCU开发 BSP开发'],
  ['硬件工程师', '硬件开发 硬件设计 电子研发'],
  ['电气工程师', '电气设计 电气自动化 PLC工程师'],
  ['物流专员', '物流管理 供应链专员 物流专员'],
])

export function expandKeywords(profile) {
  const terms = new Map()
  const add = (raw) => {
    if (typeof raw !== 'string' || terms.size >= 10) return
    const term = raw.normalize('NFKC').trim()
    // The parser supplies public job terms. Reject contact details even when
    // a malformed profile is passed in place of the parser's output.
    if (!/^(?:[\p{Script=Han}A-Za-z+#]{1,24}|STM32|ESP32)$/u.test(term) || term === profile.name)
      return
    const key = term.toLowerCase()
    if (!terms.has(key)) terms.set(key, term)
  }
  if (!Array.isArray(profile?.keywords)) return []
  profile.keywords.forEach(add)
  if (!terms.size) return []

  const appProfile = ['ai应用', '智能体', '大模型', 'ai产品'].every((word) => terms.has(word))
  const role = profile.role || (appProfile && 'AI应用工程师')
  if (role === embeddedRole) {
    add('嵌入式软件')
    add('固件工程师')
    if (terms.has('嵌入式linux')) {
      for (const word of ['BSP开发', 'Linux内核', '嵌入式驱动', '嵌入式开发']) add(word)
    }
    for (const skill of ['STM32', 'ESP32', 'RTOS', 'BSP', 'AUTOSAR', 'Bootloader']) {
      if (profile.skills?.includes(skill)) add(skill)
    }
    if (profile.skills?.includes('Linux')) add('嵌入式Linux')
  }
  related.get(role)?.split(' ').forEach(add)
  return [...terms.values()]
}

export function searchTerms(profile, { query = '', keywords, customKeywords }) {
  if (typeof query !== 'string') throw new InputError('请输入简短的职位词。')
  try {
    const words = query.trim()
      ? resolveTerms([], [], [query])
      : resolveTerms(expandKeywords(profile), keywords, customKeywords)
    return assertNoName(words, profile.name)
  } catch (error) {
    throw new InputError(error.message)
  }
}
