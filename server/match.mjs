import {
  embeddedRole,
  embeddedTitle,
  embeddedSkills,
  strongEmbeddedSkills,
  embeddedFit,
  embeddedKeywords,
} from './embedded.mjs'

// Only these public job-search terms can leave the resume parser. No names,
// filenames, contact details or free-form text are used as search queries.
const fields = [
  // Role, title cues, related family, search terms, supporting skills.
  [
    'AI产品经理',
    /(?:AI|大模型|智能体|AIGC|人工智能).{0,10}产品(?:经理|助理|专员|策划|负责人)|产品经理.{0,10}(?:AI|大模型|智能体)/i,
    'AI',
    'AI产品 智能体 大模型 产品经理',
    'AI产品 用户研究 需求分析 产品设计',
  ],
  [
    'AI产品运营',
    /(?:AI|大模型|智能体|AIGC|人工智能).{0,8}运营/i,
    'AI',
    'AI运营 产品运营 AI产品 智能体',
    'AI产品 用户运营 内容运营',
  ],
  [
    '计算机视觉工程师',
    /视觉算法|计算机视觉|图像算法|机器视觉|目标检测|Computer Vision/i,
    'AI',
    '计算机视觉 视觉算法 图像处理 目标检测',
    '计算机视觉 YOLO OpenCV 目标检测',
  ],
  [
    '算法工程师',
    /算法(?:工程师|研究|实习|开发|岗)|机器学习工程|模型训练|大模型预训练|算法专家|AI研究|Machine Learning Engineer/i,
    'AI',
    '算法工程师 机器学习 深度学习 大模型',
    '机器学习 深度学习 PyTorch TensorFlow XGBoost',
  ],
  [
    'AI应用工程师',
    /(?:AI|人工智能|大模型|LLM|AIGC)(?:应用|开发|研发|工程|技术|解决方案|平台|落地|开发者|工程师)|智能体|\bAgents?\b|\bRAG\b|大语言模型|AI Engineer/i,
    'AI',
    'AI应用 智能体 大模型 AI产品',
    'Agent RAG Prompt 大模型 工作流 LangChain Dify AI产品 知识库',
  ],
  [
    '数据工程师',
    /数据(?:开发|工程师|仓库|平台|治理工程)|大数据|数仓|Data Engineer/i,
    '数据',
    '数据开发 数据仓库 大数据 数据治理',
    'Spark Hadoop Hive 数据仓库 数据治理',
  ],
  [
    '数据分析师',
    /数据分析|数据科学|商业分析|经营分析|数据挖掘|BI分析|Data (?:Analyst|Scientist)/i,
    '数据',
    '数据分析 商业分析 数据挖掘 BI',
    '数据分析 SQL 数据可视化 PowerBI Tableau',
  ],
  [
    '前端开发工程师',
    /前端|Front.?end/i,
    '开发',
    '前端 Web开发 Vue React',
    'JavaScript TypeScript React Vue CSS HTML',
  ],
  [
    '移动开发工程师',
    /移动(?:端)?开发|Android开发|iOS开发|客户端开发/i,
    '开发',
    '移动开发 客户端 Android iOS',
    'Android Swift Kotlin Flutter',
  ],
  [
    '测试工程师',
    /测试(?:工程|开发|岗)|质量保证|软件测试|测试实习|QA工程/i,
    '开发',
    '测试工程师 软件测试 测试开发 自动化测试',
    '自动化测试 软件测试 Selenium 测试用例',
  ],
  [
    '运维工程师',
    /运维|DevOps|\bSRE\b/i,
    '开发',
    '运维 云计算 DevOps 系统工程师',
    'DevOps Kubernetes Docker Linux Shell',
  ],
  [
    '后端开发工程师',
    /后端|后台开发|服务端|(?:Java|Python|Go|C\+\+|PHP|Golang)(?:开发|工程|研发)|Back.?end/i,
    '开发',
    '后端 后台开发 服务端 软件开发',
    'Java Go SpringBoot Redis MySQL Django',
  ],
  [
    '软件工程师',
    /软件(?:开发|工程师|研发)|程序员|全栈|Software (?:Engineer|Developer)/i,
    '开发',
    '软件开发 软件工程师 全栈 研发工程师',
    'C++ C# Python Git',
  ],
  [
    '产品经理',
    /产品(?:经理|助理|专员|策划|负责人)|Product Manager/i,
    '产品',
    '产品经理 产品助理 产品策划 需求分析',
    '需求分析 原型设计 用户研究 Axure 产品设计',
  ],
  [
    '项目经理',
    /项目(?:经理|管理|助理|专员)|Project Manager/i,
    '产品',
    '项目管理 项目经理 项目助理 项目实施',
    '项目管理 PMP',
  ],
  [
    '新媒体运营',
    /新媒体|内容运营|短视频运营|社媒运营/i,
    '运营',
    '新媒体 内容运营 短视频 自媒体',
    '新媒体 短视频 文案 剪辑 内容运营',
  ],
  [
    '电商运营',
    /电商运营|跨境电商|店铺运营|直播运营/i,
    '运营',
    '电商运营 跨境电商 店铺运营',
    '电商运营 直播 投放',
  ],
  [
    '产品运营',
    /产品运营|用户运营|活动运营|运营(?:助理|专员|经理)|社群运营|增长运营/i,
    '运营',
    '产品运营 用户运营 活动运营 运营专员',
    '用户运营 活动策划 社群运营 用户增长',
  ],
  [
    'UI设计师',
    /UI设计|UX设计|交互设计|用户体验设计|视觉设计|UI\/UX/i,
    '设计',
    'UI设计 交互设计 用户体验 视觉设计',
    'Figma 原型设计 交互设计 Sketch',
  ],
  [
    '平面设计师',
    /平面设计|品牌设计|美术设计|包装设计|美工|Graphic Designer/i,
    '设计',
    '平面设计 视觉设计 品牌设计 美工',
    'Photoshop Illustrator 平面设计',
  ],
  [
    '市场营销',
    /市场(?:营销|推广|专员|经理|策划)|品牌(?:推广|营销|策划)|Marketing/i,
    '营销',
    '市场营销 品牌推广 市场策划 市场专员',
    '市场营销 活动策划 投放',
  ],
  [
    '销售',
    /销售|商务拓展|客户经理|业务员|销售顾问|\bSales\b/i,
    '营销',
    '销售 客户经理 商务拓展',
    '客户开发 商务谈判 CRM',
  ],
  [
    '客服专员',
    /客服(?:专员|经理|主管|代表|顾问)|客户服务/i,
    '客服',
    '客服 客户服务 售后服务',
    '客户服务 售后服务',
  ],
  [
    '人力资源',
    /人力资源|人事|招聘(?:专员|助理|经理)|\bHR(?:BP)?\b/i,
    '人事',
    '人力资源 人事 招聘专员 HRBP',
    '招聘 绩效管理 薪酬',
  ],
  [
    '行政专员',
    /行政(?:专员|助理|管理|经理)|文秘|行政文员/i,
    '人事',
    '行政专员 行政助理 文员',
    '行政管理 公文写作',
  ],
  [
    '财务会计',
    /财务|会计|审计|出纳|税务|Accountant/i,
    '财务',
    '会计 财务 出纳 审计',
    '会计 财务管理 税务 审计 金蝶 用友',
  ],
  ['法务专员', /法务|律师|法律顾问/i, '法务', '法务 律师 法律顾问', '合同审核 法律检索'],
  [
    '教师',
    /教师|教学|教研|老师|讲师|助教|Teacher/i,
    '教育',
    '教师 教研 助教 教学',
    '课程设计 教师资格证 教学',
  ],
  ['护理', /护理|护士|护师/i, '医疗', '护士 护理 护师', '护理 护士资格证'],
  [
    '机械工程师',
    /机械(?:设计|工程|研发)|结构工程师|机械制造/i,
    '工程',
    '机械设计 机械工程师 结构工程师',
    'SolidWorks AutoCAD 机械设计',
  ],
  [
    embeddedRole,
    null,
    '嵌入式',
    '嵌入式 单片机 固件 MCU',
    'STM32 RTOS 嵌入式 单片机 MCU 固件 BSP Bootloader ESP32 AUTOSAR 驱动开发',
  ],
  [
    '硬件工程师',
    /硬件(?:设计|开发|工程)|电子工程师|电路设计/i,
    '工程',
    '硬件工程师 电子工程师 电路设计',
    'PCB 电路设计 硬件设计',
  ],
  [
    '电气工程师',
    /电气(?:设计|工程)|自动化工程师|PLC工程师/i,
    '工程',
    '电气工程师 自动化工程师 PLC',
    'PLC 电气设计',
  ],
  ['物流专员', /物流|供应链|采购|仓储/i, '物流', '物流 供应链 采购 仓储', '物流 供应链 采购 仓储'],
].map(([role, pattern, family, words, skills]) => ({
  role,
  pattern,
  family,
  keywords: words.split(' '),
  skills: skills.split(' '),
}))

const aliases = new Map([
  ['Agent', /\bagents?\b|智能体|多智能体|智能代理/i],
  ['RAG', /\b(?:graph|multi)?rag\b|检索增强(?:生成)?/i],
  ['大模型', /大(?:语言)?模型|\bllms?\b|large language model/i],
  ['Prompt', /prompt(?:ing|s)?\b|提示词|提示工程/i],
  ['工作流', /工作流|workflow/i],
  ['Python', /\bpython(?:3(?:\.\d+)?)?\b/i],
  ['SQL', /\bsql\b|mysql|postgresql|sqlite/i],
  ['AI产品', /(?:AI|人工智能|大模型)\s*产品/i],
  ['CET-4', /\bCET[- ]?4\b|(?:大学)?英语四级/i],
  ['CET-6', /\bCET[- ]?6\b|(?:大学)?英语六级/i],
  ['Stable Diffusion', /\bStable\s*Diffusion\b/i],
  ['Git', /\bgit\b(?!\s*(?:链接|地址|主页))/i],
  ['模型微调', /(?:模型|监督|SFT)微调|\bSFT\b|fine[- ]?tuning/i],
  ['招聘', /人才招聘|员工招聘|招聘渠道|招聘流程|校园招聘管理|人员招聘/],
  ['数据可视化', /数据可视化|可视化(?:分析|图表)|data visuali[zs]ation/i],
  ['数据分析', /数据分析|data analy(?:sis|tics)/i],
  ['自然语言处理', /自然语言处理|\bNLP\b/i],
  ['机器学习', /机器学习|machine learning/i],
  ['深度学习', /深度学习|deep learning/i],
  ['计算机视觉', /计算机视觉|computer vision/i],
  ['YOLO', /\byolo(?:v?\d+\w*)?\b/i],
  ['API', /\bapis?\b|\brestful\b/i],
  ['PyQt', /\bpyqt\d?\b/i],
  ['数据仓库', /数(?:据)?仓(?:库)?/],
  ['JavaScript', /\b(?:javascript|js)\b/i],
  ['TypeScript', /\b(?:typescript|ts)\b/i],
  ['Go', /\bgo(?:lang)?\b/i],
  ['C++', /(?<!\w)c\+\+/i],
  ['C#', /(?<!\w)c#/i],
  ['Vue', /\bvue(?:\.?js|[23])?\b/i],
  ['React', /\breact(?:\.?js)?\b/i],
  ['SpringBoot', /spring\s*boot/i],
  ['HTML', /\bhtml5?\b/i],
  ['CSS', /\bcss3?\b/i],
  ['Kubernetes', /\b(?:kubernetes|k8s)\b/i],
  ['PowerBI', /\bpower\s*bi\b/i],
  ['Photoshop', /\b(?:photoshop|ps)\b/i],
  ['OpenCV', /\bopencv\d?\b/i],
  ...embeddedSkills,
])
const extraSkills =
  '知识库 智能客服 数据治理 多模态 向量数据库 推荐系统 对话系统 图像处理 LangGraph Coze MCP Transformer LoRA DeepSeek Claude Cursor GPT FastAPI Flask NumPy Pandas Scikit-learn Node.js MongoDB PostgreSQL PHP Rust .NET 小程序 OCR XMind Excel Office Markdown SOP'
const vocabulary = new Set([...fields.flatMap((f) => f.skills), ...extraSkills.split(' ')])
for (const word of vocabulary) {
  if (!aliases.has(word)) {
    const escaped = word.replace(/[.*+?^$()|[\]\\]/g, '\\$&')
    aliases.set(
      word,
      /[a-z]/i.test(word) ? new RegExp('(?<!\\w)' + escaped + '(?!\\w)', 'i') : new RegExp(escaped),
    )
  }
}
const extractSkills = (text) =>
  [...aliases].filter(([, pattern]) => pattern.test(text)).map(([skill]) => skill)
const clean = (text) =>
  String(text ?? '')
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .trim()
const compact = (text) => clean(text).replace(/\s+/g, '')
export const roleOptions = fields.map((f) => f.role)
const embedded = fields.find((f) => f.role === embeddedRole)
const fieldFor = (text) => {
  if (!text) return
  const joined = compact(text)
  if (embeddedTitle(text) || embeddedTitle(joined)) return embedded
  return fields.find((f) => f.pattern && (f.pattern.test(text) || f.pattern.test(joined)))
}
const intersection = (a, b) => a.filter((x) => b.includes(x))
const bestBySkills = (skills) => {
  let field,
    best = 0
  for (const candidate of fields) {
    const strength = intersection(candidate.skills, skills).length
    if (strength > best) {
      field = candidate
      best = strength
    }
  }
  return field
}

const cities =
  /北京|上海|天津|重庆|广州|深圳|佛山|东莞|珠海|中山|惠州|江门|湛江|汕头|肇庆|韶关|茂名|揭阳|清远|潮州|阳江|汕尾|梅州|河源|云浮|杭州|南京|苏州|无锡|常州|南通|徐州|扬州|镇江|盐城|宁波|温州|嘉兴|金华|台州|绍兴|湖州|义乌|合肥|芜湖|福州|厦门|泉州|莆田|南昌|赣州|济南|青岛|烟台|潍坊|威海|临沂|淄博|济宁|郑州|洛阳|武汉|宜昌|襄阳|长沙|株洲|湘潭|南宁|桂林|柳州|海口|三亚|成都|绵阳|贵阳|遵义|昆明|拉萨|西安|咸阳|兰州|西宁|银川|乌鲁木齐|石家庄|保定|唐山|廊坊|太原|呼和浩特|沈阳|大连|长春|哈尔滨|香港|澳门|台北/
const degrees = [
  ['博士', /博士|Ph\.?D\b|doctorate/i],
  ['硕士', /硕士|(?<!博士)研究生|master(?:'s)?\b/i],
  ['本科', /本科|学士|bachelor(?:'s)?\b/i],
  ['大专', /专科|大专|高职/],
  ['高中', /高中|中专|职高/],
]
const degreeOf = (text) => degrees.find(([, pattern]) => pattern.test(text))?.[0] || ''
// A candidate's profile uses the highest identified degree. A role open to
// several degrees (e.g. 本科 / 硕士) uses the lowest accepted level.
const minimumDegree = (text) => degrees.findLast(([, pattern]) => pattern.test(text))?.[0] || ''
const degreeRank = (name) =>
  name ? degrees.length - degrees.findIndex(([degree]) => degree === name) : 0
function explicit(lines, pattern) {
  for (const line of lines) {
    const value = line.match(pattern)?.[1]
    if (value) return value
  }
}

function findCity(lines) {
  const desired = explicit(
    lines,
    /(?:意向城市|求职城市|期望城市|目标城市|期望地点|工作地点|意向地点|求职地点|期望地区|意向地区|期望工作地点?)\s*:?\s*(.+)/,
  )
  const current = explicit(lines, /(?:现居(?:地)?|所在城市|所在地|居住地|地址|城市)\s*:?\s*(.+)/)
  if (desired && /全国|不限/.test(desired)) return ''
  for (const line of [desired, current, ...lines.slice(0, 8)]) {
    if (!line || line.match(/公司|(?:大学|学院|学校)|工作经历|教育背景/)) continue
    const city = compact(line).match(cities)?.[0]
    if (city) return city
  }
  return ''
}

function findName(lines, filename) {
  const label = explicit(
    lines,
    /姓\s*名\s*:?\s*([\u4e00-\u9fa5]{2,4}|[\u4e00-\u9fa5](?:\s+[\u4e00-\u9fa5]){1,3})(?![\u4e00-\u9fa5])/,
  )
  if (label) return compact(label)
  const english = explicit(lines, /^name\s*:\s*([a-z'-]+(?: [a-z'-]+){0,3})/i)
  if (english) return english
  const nameLike = (s) =>
    /^[\u4e00-\u9fa5]{2,4}$/.test(s) &&
    !/简历|求职|工作|背景|教育|经历|项目|信息|个人|资料|技能|专业|证书|应聘|优势|经验|介绍|基本|关于我|人才|联系|姓名|实习|工程|运营|性别|应届|管理|开发|设计|技术|意向|大学|学院|在职|离职|地点|城市|现居|地址|荣誉|获奖|简述|自我|中国|院校/.test(
      s,
    ) &&
    !cities.test(s) &&
    !degreeOf(s) &&
    !fieldFor(s)
  const fileParts = String(filename)
    .split(/[\\/]/)
    .pop()
    .replace(/\.[^.]*$/, '')
    .replace(/个人简历|简历|求职/g, '')
    .split(/[^\u4e00-\u9fa5]/)
  const header = lines
    .slice(0, 12)
    .map((s) => compact(s.split(/[|｜\t]/)[0]))
    .filter(nameLike)
  return header.find((s) => fileParts.includes(s)) || header[0] || fileParts.find(nameLike) || ''
}

function educationInfo(lines, now) {
  const education = degreeOf(lines.join('\n'))
  const schools = lines
    .map((line, i) => {
      const school = line
        .replace(/(?:毕业院校|就读院校|院校|学校|毕业于|教育背景|毕业学校|大学名称)\s*:?\s*/g, ' ')
        .match(/[\u4e00-\u9fa5]{2,20}?(?:大学|学院|高等专科学校|职业技术学校)/)?.[0]
      return school && { school, line, i }
    })
    .filter(Boolean)
  const row = schools.find((s) => degreeOf(s.line) === education) || schools[0]
  const labeled = explicit(
    lines,
    /(?:所学专业|主修专业|专业名称|专业)\s*:\s*([\u4e00-\u9fa5A-Za-z]{2,25})/,
  )
  let major = labeled || ''
  if (!major && row) {
    const remainder = row.line.split(row.school)[1]
    const token = remainder
      .replace(/(?:本科|硕士|博士|学士|专科|研究生|大专)(?:学位)?|专业|[|/,:]/g, ' ')
      .trim()
      .split(/\s+/)[0]
    if (/^[\u4e00-\u9fa5A-Za-z]{2,24}$/.test(token)) major = token
    else if (
      /^[\u4e00-\u9fa5]{2,20}(工程|科学|技术|管理|学|设计|专业)$/.test(lines[row.i + 1] || '')
    )
      major = lines[row.i + 1].replace(/专业$/, '')
  }
  const educationDate =
    row?.line.match(
      /(?:19|20)\d\d[./年-]\d{1,2}月?\s*(?:~|至|—|–|--?|到)\s*((?:19|20)\d\d)[./年-](\d{1,2})/,
    ) ||
    lines.join('\n').match(/(?:预计毕业|毕业时间|毕业日期)\s*:?\s*((?:19|20)\d\d)[./年-](\d{1,2})/)
  const graduationYear =
    Number(educationDate?.[1] || explicit(lines, /((?:19|20)\d\d)\s*届/)) || null
  const graduated = educationDate
    ? now.getFullYear() * 12 + now.getMonth() >= graduationYear * 12 + Number(educationDate[2]) - 1
    : row && /在读|至今/.test(row.line)
      ? false
      : null
  return { education, school: row?.school || '', major, graduationYear, graduated }
}

// Union overlapping date intervals. Skip education, project and publication
// periods so a portfolio spanning several years does not imply employment.
function experienceYears(lines, now) {
  const number =
    explicit(
      lines,
      /(\d{1,2}(?:\.\d)?)\s*年(?:以上)?(?:相关|行业|全职)?(?:工作|从业|开发|职场)?经验/,
    ) || explicit(lines, /(?:工作年限|工作经验|工龄|从业年限)\s*:?\s*(\d{1,2}(?:\.\d)?)\s*年/)
  if (number !== undefined) return Number(number)
  const ranges = []
  const today = now.getFullYear() * 12 + now.getMonth()
  const interval =
    /((?:19|20)\d{2})[.\/年-](\d{1,2})(?!\d)(?:[.\/月-]\d{1,2}日?)?月?(?:~|～|至|—|–|--?|到)(?:至?今|现在|目前|在职|present|now|((?:19|20)\d{2})[.\/年-](\d{1,2})(?!\d))/i
  let work = false
  for (const raw of lines) {
    const line = compact(raw)
    if (
      /^(?:工作经历|职业经历|工作经验|工作履历|工作背景|从业经历|任职经历|workexperience|employment)/i.test(
        line,
      )
    )
      work = true
    if (
      /^(?:项目|专业技能|实习|教育|学术|在校|技能|个人作品|证书|自我评价|projects|education)/i.test(
        line,
      )
    )
      work = false
    if (
      (!work && !/公司|集团|事务所|工作室|研究院/.test(line)) ||
      /项目|实习|在读|大学|学院|论文/.test(line)
    )
      continue
    const m = line.match(interval)
    if (!m || +m[2] < 1 || +m[2] > 12 || (m[4] && (+m[4] < 1 || +m[4] > 12))) continue
    const start = Number(m[1]) * 12 + Number(m[2]) - 1
    const end = m[3] ? Math.min(today, Number(m[3]) * 12 + Number(m[4]) - 1) : today
    if (end >= start) ranges.push([start, end])
  }
  if (!ranges.length)
    return lines.some((s) => /应届(?:生|毕业生)|暂无工作经验|无工作经验/.test(s)) ? 0 : null
  let last = 0,
    total = 0
  for (const [start, end] of ranges.sort((a, b) => a[0] - b[0])) {
    total += Math.max(0, end - Math.max(last, start))
    last = Math.max(end, last)
  }
  return Math.floor((total * 10) / 12) / 10
}

function intentText(lines) {
  const label =
    /(?:求职意向|求职方向|意向岗位|期望职位|意向职位|应聘岗位|应聘职位|目标岗位|期望岗位|求职岗位|目标职位|意向工作|应聘方向|期望方向|意向职位名称|desired (?:role|position)|target (?:role|position)|job objective)\s*[:：]?\s*(.*)/i
  for (const [i, line] of lines.entries()) {
    const match = line.match(label) || compact(line).match(label)
    if (!match) continue
    const text = (match[1] || lines[i + 1] || '').slice(0, 100)
    for (const part of text.split(/[|,;，、]/)) {
      if (fieldFor(part)) return part
    }
  }
  return ''
}

export function analyzeResume(text, filename = '', now = new Date(), selectedRole = '') {
  const source = clean(text)
  const lines = source
    .split(/[\r\n]+/)
    .map((s) => s.trim())
    .filter(Boolean)
  const skills = extractSkills(source)
  const intent = intentText(lines)
  const title = lines.find(
    (s) =>
      s.length <= 100 &&
      !/课程|大学|学院|学历|学位|项目描述|工作内容|职责|熟悉|精通|掌握/.test(s) &&
      /经理|工程师|分析师|设计师|(?:运营|开发|设计|助理|销售|专员|教师|会计|护士|律师|实习生)$|engineer|developer|analyst|designer/i.test(
        s,
      ) &&
      fieldFor(s),
  )
  const intended = fieldFor(intent)
  const prior = fieldFor(title)
  // An explicit career change wins over work history. Generic historical
  // software titles alone must not erase evidence in the project section.
  const specialist =
    !intended &&
    (!prior || prior.role === '软件工程师') &&
    strongEmbeddedSkills(
      extractSkills(lines.filter((line) => !/课程|选修|主修/.test(line)).join('\n')),
    )
  const detected = intended || (specialist && embedded) || prior || bestBySkills(skills)
  const override = fields.find((f) => f.role === selectedRole)
  const field = override || detected
  const keywords =
    field === embedded
      ? embeddedKeywords(skills, override ? '' : intent || title || '')
      : field
        ? [...field.keywords]
        : []
  if (field === embedded) {
    const order = [...embedded.skills, 'C语言', 'C++', 'Linux', 'ARM', 'SPI', 'I2C', 'UART', 'CAN']
    const rank = (s) => (order.includes(s) ? order.indexOf(s) : order.length)
    skills.sort((a, b) => rank(a) - rank(b))
  }
  if (field?.role === '后端开发工程师') {
    const languages = skills.filter((s) => ['Java', 'Python', 'Go', 'PHP', 'C++'].includes(s))
    const language =
      languages.find((s) => aliases.get(s).test(intent || title || '')) || languages[0]
    if (language) keywords.unshift(language + '开发')
  }
  return {
    name: findName(lines, filename),
    city: findCity(lines),
    ...educationInfo(lines, now),
    role: field?.role || '',
    detectedRole: detected?.role || '',
    roleSource: override
      ? '手动指定'
      : intended
        ? '求职意向'
        : !specialist && prior
          ? '职位经历'
          : field
            ? '技能与项目'
            : '',
    skills,
    keywords: keywords.slice(0, 4),
    years: experienceYears(lines, now),
  }
}

const optional =
  /优先(?!级)|加分|更佳|为佳|最好|可选|非必|非强制|非硬性|无需|不要求|不强求|不强制|可放宽|不限于/
const unrestricted = /^(?:不限|无要求|不要求|无硬性要求)$/
const unknown = /^(?:未注明|未说明|未披露|未知|暂无|-+)?$/

// Keep preferences local to their clause. "本科及以上，硕士优先" still
// requires a bachelor's degree. A card may repeat a truncated fragment of
// the original text ("硕士", "3年") that lost its "优先" qualifier.
function clauses(text) {
  return text
    .split(/[,;。!！·\n]|(?=\([^()]{1,24}(?:优先|加分|为佳))/)
    .map((s) => s.trim())
    .filter(Boolean)
}

function firmField(value, original, firm) {
  return clauses(clean(value))
    .filter((s) => !optional.test(s))
    .map(compact)
    .filter((s) => !original.includes(s) || firm.includes(s))
    .join('\n')
}

function minimumYears(text, structured = false) {
  const years = text
    .replace(/两/g, '二')
    .replace(/[零一二三四五六七八九十](?=[年+~至到—–-])/g, (c) =>
      '零一二三四五六七八九十'.indexOf(c),
    )
  const range = /(?<![\d.])(\d{1,2}(?:\.\d)?)(?:年?[-~到至—–]\d{1,2})?\+?年/g
  const minimums = []
  for (const match of years.matchAll(range)) {
    const before = years.slice(Math.max(0, match.index - 12), match.index)
    const after = years.slice(match.index + match[0].length, match.index + match[0].length + 20)
    if (
      !structured &&
      !/(?:工作经验|工作年限|从业年限)(?:要求)?:?(?:至少|不低于)?$/.test(before) &&
      !/^(?:及?以上)?(?:或|\/)?(?:\d{1,2}(?:[-~]\d{1,2})?年)?[^\d\n]{0,14}(?:经验|工作经历)/.test(
        after,
      )
    )
      continue
    if (/^(?:及?以下|以内|内)/.test(after) || /(?:不超过|最多|至多)$/.test(before)) return 0
    if (minimums.length && /其中/.test(before)) continue
    minimums.push(Number(match[1]))
  }
  // Alternatives such as "1-3年或3-5年" mustn't take the stricter limit.
  return minimums.length ? Math.min(...minimums) : null
}

// "Python、Java 或 Go" describes alternatives, not three mandatory skills.
function alternativeSkills(desc, skills) {
  const accepted = new Set()
  const list =
    /\b[A-Za-z][A-Za-z0-9.#+-]{0,18}(?:\s*(?:、|\/|或(?:者)?)\s*[A-Za-z][A-Za-z0-9.#+-]{0,18})+(?:\s*等?(?:至少|任意|任|其中)?一[种门项个])?/g
  for (const [group] of desc.matchAll(list)) {
    if (!/或|一[种门项个]/.test(group)) continue
    const options = extractSkills(group)
    if (options.some((s) => skills.includes(s))) options.forEach((s) => accepted.add(s))
  }
  return accepted
}

function graduationBatches(head, description) {
  const batches = new Set()
  const list = /(?<!\d)(?:20)?\d{2}(?:届?[\/、\-~—–或至到和](?:20)?\d{2})*届/g
  const targeted = description.filter((s) =>
    /仅招|仅限|(?<!不)限(?:招|于|为|\d)|只招|须|要求|面向|招聘对象|毕业届别|毕业年份/.test(s),
  )
  const text = [head, ...targeted].join('\n')
  if (/不限届|届别不限|届及?以[前后]|届起/.test(text)) return []
  for (const [group] of text.matchAll(list)) {
    let previous
    for (const [, separator, number] of group.matchAll(/([-~—–至到]?)(?:20)?(\d{2})/g)) {
      const year = 2000 + Number(number)
      if (separator && previous) {
        for (let i = previous + 1; i < year; i++) batches.add(i)
      }
      batches.add(year)
      previous = year
    }
  }
  return [...batches]
}

function experienceRequirement(experience, original, firm) {
  if (
    unrestricted.test(experience) ||
    (/应届|无经验|实习|在校生/.test(experience) && !/不(?:接受|招|考虑)应届/.test(original)) ||
    /(?:经验|年限)(?:要求)?:?(?:不限|无要求|无硬性要求)|(?:不限|无需|不要求)(?:工作)?经验|(?<!不)(?:接受|欢迎|可招)(?:优秀)?应届|应届(?:毕业)?生(?:也|亦)?可/.test(
      original,
    )
  )
    return 0
  const listed = minimumYears(experience, true)
  if (listed == null) return minimumYears(firm)
  // A pasted listing can expose only the first of two acceptable ranges.
  if (/年[^\n]{0,16}[或/][^\n]{0,12}年/.test(firm))
    return Math.min(listed, minimumYears(firm) ?? listed)
  return listed
}

function jobRequirements(job, title, desc) {
  const firmParts = clauses(desc).filter((s) => !optional.test(s))
  const details = firmParts.map(compact)
  const firmTitle = clauses(title).filter((s) => !optional.test(s))
  const original = [title, desc].map(compact).join('\n')
  const firm = [...firmTitle.map(compact), ...details].join('\n')
  const experience = firmField(job.experience, original, firm)
  const education = firmField(job.education, original, firm)
  const head = [
    ...firmTitle.map(compact),
    experience,
    education,
    firmField(job.type, original, firm),
  ].join('\n')
  const requirements = [head, ...details].join('\n')
  const neededYears = experienceRequirement(
    experience,
    [compact(job.experience), original].join('\n'),
    firm,
  )
  const openDegree =
    unrestricted.test(education) ||
    /(?:学历|学位)(?:要求)?:?(?:不限|无要求|无硬性要求)|(?:不限|不要求|不限制)(?:学历|学位)|无(?:学历|学位)要求/.test(
      [compact(job.education), original].join('\n'),
    )
  const degreeStatements = details.filter((s) =>
    /(?:博士|硕士|研究生|本科|大专|专科|中专|高中)(?:毕业|及?以上|学历|学位)|(?:学历(?:要求)?|要求|仅限|至少|须为):?(?:全日制)?(?:博士|硕士|研究生|本科|大专|专科|中专|高中)/.test(
      s,
    ),
  )
  const required =
    openDegree || /以下|以内/.test(education)
      ? ''
      : minimumDegree([education, ...degreeStatements].join('\n'))

  const batches = graduationBatches(head, details)
  const acceptsGraduates =
    /(?:在校|在读)(?:生|学生)?[、/或和及](?:应届|已毕业|毕业生)|(?<!不)(?:接受|欢迎|可招)(?:已毕业|往届|应届)|(?:已毕业|往届生?|毕业生)(?:者|人员)?(?:也|亦|均)?可/.test(
      requirements,
    )
  const studentsOnly =
    !acceptsGraduates &&
    (/^(?:在校生|在校学生|在读|(?:本科|硕士|博士|研究生)在读)$/.test(experience) ||
      /(?:只招|仅招|(?<!不)限|须|要求|需为|招聘对象)[:为是]?(?:(?:20)?\d\d届)?(?:全日制)?(?:在校(?:生|大?学生)|在读|(?:本科|硕士|博士|研究生|本硕博)在读)/.test(
        requirements,
      ))
  // University postings sometimes only contain "专业要求：数据分析".
  // A field of study alone is not evidence of a required practical skill.
  const skillsText = [...firmTitle, ...firmParts]
    .filter((s) => !/专业要求:|(?:相关|等)专业|专业毕业|专业$|公司简介|主营业务|主营产品/.test(s))
    .join('\n')
  return { neededYears, required, openDegree, batches, acceptsGraduates, studentsOnly, skillsText }
}

export function matchJob(profile, job) {
  const title = clean(job.title),
    // The fallback card repeats title, company and location as "description".
    // Company names must not count as evidence of the work being advertised.
    desc = /^职位列表信息\s*·/.test(job.description) ? '' : clean(job.description)
  const tags = Array.isArray(job.tags) ? job.tags.filter((s) => !optional.test(s)) : []
  const skills = Array.isArray(profile.skills) ? profile.skills : []
  const keywords = Array.isArray(profile.keywords) ? profile.keywords : []
  const { neededYears, required, openDegree, batches, acceptsGraduates, studentsOnly, skillsText } =
    jobRequirements(job, title, desc)
  const accepted = alternativeSkills(skillsText, skills)
  const jobText = [skillsText, ...tags].join('\n')
  const requested = [
    ...new Set([...extractSkills(jobText), ...tags.filter((s) => skills.includes(s))]),
  ].filter((s) => !accepted.has(s) || skills.includes(s))
  const covered = (s) => skills.includes(s) || (s === 'CET-4' && skills.includes('CET-6'))
  // Order visible skill badges by the wording of this posting, including
  // aliases such as "智能体" for Agent. Tag-only skills come last.
  const matched = requested.filter(covered)
  const firstMention = new Map(
    matched.map((s) => [s, aliases.get(s)?.exec(jobText)?.index ?? jobText.indexOf(s)]),
  )
  matched.sort((a, b) => firstMention.get(a) - firstMention.get(b))
  const missing = requested.filter((s) => !covered(s))
  const target =
    fields.find((f) => f.role === profile.role) || fieldFor(profile.role) || bestBySkills(skills)
  const namedPosition = fieldFor(title)
  const position = namedPosition || bestBySkills(requested)
  const terms = keywords.filter(
    (s) => s && compact(title).toLowerCase().includes(compact(s).toLowerCase()),
  )
  const hasTerm = terms.length > 0
  const direct =
    !!profile.role && compact(title).toLowerCase().includes(compact(profile.role).toLowerCase())
  const agreement = direct || (target && namedPosition && target === namedPosition)
  const related = target && position && target.family === position.family
  const common = position ? intersection(position.skills, skills).length : 0
  const evidence = target === embedded ? embeddedFit(title, desc, requested) : ''
  // The general salary/location/qualification points and one shared tool
  // should never be enough to recommend a job in an unrelated occupation.
  const directionMatch =
    !target ||
    (target === embedded
      ? evidence !== 'other'
      : !!(
          agreement ||
          hasTerm ||
          related ||
          (!namedPosition && intersection(target.skills, requested).length >= 2)
        ))
  const titleScore =
    direct || (agreement && terms.includes(keywords[0]))
      ? 35
      : agreement
        ? Math.min(35, 31 + 2 * terms.length)
        : hasTerm && related
          ? 27
          : hasTerm
            ? 23
            : related
              ? 19
              : common
                ? 13
                : matched.length
                  ? 5
                  : 0
  let direction = agreement ? titleScore : Math.min(30, titleScore + Math.min(6, common * 2))
  if (evidence === 'title') direction = 35
  if (evidence === 'description') direction = 26
  if (!directionMatch) direction = 0

  // Two signals reward coverage and depth separately. One shared tag alone
  // cannot give a perfect skill score. An empty posting supplies no evidence.
  const coverage = requested.length
    ? Math.round((20 * matched.length) / requested.length + 4 * Math.min(matched.length, 5))
    : 0
  const skillScore = directionMatch ? coverage : Math.min(8, coverage)
  const years = Number.isFinite(profile.years) && profile.years >= 0 ? profile.years : null
  const expScore =
    neededYears == null
      ? 6
      : neededYears === 0
        ? 10
        : years == null
          ? 5
          : years >= neededYears
            ? 10
            : Math.floor((6 * years) / neededYears)
  const degree = degreeOf(profile.education || '')
  const eduScore = openDegree
    ? 10
    : !required
      ? 6
      : !degree
        ? 5
        : degreeRank(degree) >= degreeRank(required)
          ? 10
          : 0
  const location = clean(job.city)
  const preferences = Array.isArray(profile.preferredCities)
    ? profile.preferredCities.map((city) => compact(city).replace(/市$/, '')).filter(Boolean)
    : []
  const locations = preferences.length
    ? preferences
    : [compact(profile.city).replace(/市$/, '')].filter(Boolean)
  const cityMatch = locations.find((city) => location.includes(city))
  const locationScore =
    cityMatch || /远程|全国|不限|remote/i.test(location)
      ? 5
      : !locations.length || unknown.test(location)
        ? 2
        : 0

  // A title can be technically similar while actual eligibility is poor.
  // Deduct known barriers in the job-fit component; never assume unknowns.
  const gaps = []
  const blockers = []
  const cautions = []
  if (required && eduScore < 10) {
    gaps.push('岗位要求' + required + (degree ? '，简历为' + degree : '，简历学历待核实'))
    if (degree) {
      blockers.push('需' + required + '学历')
      direction -= 14 + 8 * (degreeRank(required) - degreeRank(degree) - 1)
    } else cautions.push('学历待核实')
  }
  if (neededYears > 0 && expScore < 10) {
    gaps.push(
      '岗位要求至少' +
        neededYears +
        '年经验' +
        (years == null ? '，简历年限待核实' : '，简历约' + years + '年'),
    )
    if (years != null) {
      blockers.push('需 ' + neededYears + ' 年经验')
      direction -= Math.min(24, Math.ceil(6 + 6 * (neededYears - years)))
    } else cautions.push('经验年限待核实')
  }
  const graduationYear = /^(?:19|20)\d\d$/.test(profile.graduationYear)
    ? Number(profile.graduationYear)
    : null
  const wrongBatch = batches.length && graduationYear && !batches.includes(graduationYear)
  if (wrongBatch) {
    blockers.push('限 ' + batches.join('、') + ' 届')
    gaps.push('岗位面向' + batches.join('、') + '届，简历为' + graduationYear + '届')
    direction -= 31
  } else if (batches.length && !graduationYear) {
    cautions.push('毕业届别待核实')
    gaps.push('岗位面向' + batches.join('、') + '届，简历毕业届别待核实')
  }
  if (studentsOnly) {
    if (profile.graduated === true) {
      blockers.push('限在校生')
      gaps.push('岗位面向在读学生，简历显示已毕业')
      if (!wrongBatch) direction -= 29
    } else if (profile.graduated !== false) {
      cautions.push('在读状态待核实')
      gaps.push('岗位面向在读学生，简历在读状态待核实')
    }
  } else if (
    profile.graduated === true &&
    !acceptsGraduates &&
    /实习/.test(title + job.type) &&
    !/全职|正式/.test(job.type)
  ) {
    cautions.push('实习资格待确认')
    gaps.push('实习岗位，需确认是否接受已毕业人员')
  }
  if (
    missing.includes('CET-6') &&
    /(?:通过|具备|要求)[^，。；\n]{0,6}(?:CET[- ]?6|英语六级)|(?:CET[- ]?6|英语六级).{0,6}以上/i.test(
      jobText,
    )
  ) {
    direction -= 10
  }
  if (!locationScore) {
    if (/省$|自治区$/.test(location)) gaps.push('招聘信息仅注明' + location + '，具体城市待确认')
    else gaps.push(preferences.length ? '工作地点不在优先城市范围内' : '岗位地点与简历城市不同')
  }
  if (missing.length) gaps.push('简历未提及' + missing.slice(0, 4).join('、'))

  const breakdown = [
    { label: '岗位适配', value: Math.max(0, direction), max: 35 },
    { label: '技能匹配', value: skillScore, max: 40 },
    { label: '工作经验', value: expScore, max: 10 },
    { label: '学历要求', value: eduScore, max: 10 },
    { label: '工作地点', value: locationScore, max: 5 },
  ]
  const reasons = [
    !directionMatch
      ? '岗位与' + target.role + '方向关联较弱，仅凭通用技能或工作地点不计入方向匹配'
      : evidence === 'description'
        ? '职位名称较宽泛，岗位职责或技术标签指向嵌入式开发'
        : evidence === 'title' || agreement
          ? '岗位与简历中的职业方向一致'
          : hasTerm
            ? '岗位名称包含求职关键词'
            : related
              ? '岗位与简历方向相关，职责侧重有所不同'
              : '岗位方向与简历的直接关联较少',
    matched.length
      ? '匹配技能有' + matched.slice(0, 5).join('、')
      : requested.length
        ? '简历中未识别到相同技能'
        : '岗位未提供可识别的具体技能',
  ]
  if (gaps.length) reasons.push(gaps.join('。'))
  const positives = []
  if (neededYears > 0 && expScore === 10) positives.push('年限符合要求')
  if (required && eduScore === 10) positives.push('学历符合要求')
  if (cityMatch)
    positives.push(preferences.length ? cityMatch + '是你优先考虑的城市' : '工作地点与简历城市一致')
  if (positives.length) reasons.push(positives.join('，'))
  return {
    score: breakdown.reduce((sum, item) => sum + item.value, 0),
    directionMatch,
    ...(evidence === 'description' && { directionNote: '嵌入式职责' }),
    matched,
    missing,
    blockers,
    cautions,
    reasons,
    breakdown,
  }
}
