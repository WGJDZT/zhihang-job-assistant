import assert from 'node:assert/strict'
import test from 'node:test'
import { analyzeResume, matchJob } from '../server/match.mjs'

const now = new Date(2026, 1, 1)
const read = (...lines) => analyzeResume(lines.join('\n'), '示例简历.docx', now)
const bachelor = '2019.09-2023.06 星桥示例大学 电子信息工程 本科'
const afterCollege = (...lines) => read('教育经历', bachelor, ...lines)

test('教育经历里的硕士生导师与博士导师均不是本人学历', () => {
  for (const note of ['指导教师：硕士研究生导师', '项目导师：工学博士']) {
    assert.equal(afterCollege(note).education, '本科', note)
  }
})

test('研究生考试和招生系统项目不提升本人学历', () => {
  for (const detail of ['参加全国硕士研究生招生考试', '负责研究生招生管理平台开发']) {
    assert.equal(afterCollege('校园经历', detail).education, '本科', detail)
  }
})

test('同事、合作伙伴和带教对象的学位不计入本人学历', () => {
  for (const detail of [
    '与两名硕士同事合作开发固件',
    '带教研究生完成实习任务',
    '团队成员：博士 2 人，硕士 5 人',
  ]) {
    assert.equal(afterCollege('工作经历', detail).education, '本科', detail)
  }
})

test('最高学历字段与紧随其后的招聘要求分开解读', () => {
  const result = read('最高学历：本科', '工作经历', '撰写职位说明，招聘要求：硕士及以上学历')
  assert.equal(result.education, '本科')
})

test('考研或未来攻读学位的计划不等同于已经入学', () => {
  for (const goal of ['计划报考硕士研究生', '拟于明年攻读硕士学位', '未取得硕士学位']) {
    const result = afterCollege('个人规划', goal)
    assert.equal(result.education, '本科', goal)
    assert.equal(result.graduated, true)
  }
})

test('荣誉奖项和学生活动中的研究生字样不能替代学位', () => {
  const result = afterCollege(
    '获奖经历',
    '研究生院主办的创新竞赛二等奖',
    '研究生招生宣讲会优秀志愿者',
  )
  assert.equal(result.education, '本科')
})

test('教育表格中分行的学历字段保留本科学位', () => {
  const result = read(
    '基本信息',
    '学历',
    '本科',
    '教育经历',
    '星桥示例大学',
    '电子信息工程',
    '项目经历',
    '硕士论文管理系统',
  )
  assert.equal(result.education, '本科')
})

test('学士学位与同一行附注中的导师学位分开识别', () => {
  const result = read('教育背景', '星桥示例大学 | 自动化 | 工学学士 | 指导老师：硕士生导师')
  assert.equal(result.education, '本科')
})

test('英文简历的 Scrum Master 职务不会提升 Bachelor 学位', () => {
  const result = read('Education', 'Bachelor of Engineering', 'Work Experience', 'Scrum Master')
  assert.equal(result.education, '本科')
})

test('只有他人学历及招聘要求时，简历学历仍应待核实', () => {
  const result = read('工作经历', '参与招聘硕士研究生，协助博士导师整理资料')
  assert.equal(result.education, '')
  const fit = matchJob(result, { title: '研发工程师', education: '硕士及以上' })
  assert.ok(fit.cautions.includes('学历待核实'))
})

test('本科与硕士毕业经历顺序不影响本人最高学历和对应毕业年份', () => {
  const master = '2023.09-2025.06 松林示例大学 控制工程 硕士研究生'
  for (const entries of [
    [bachelor, master],
    [master, bachelor],
  ]) {
    const result = read('教育经历', ...entries)
    assert.equal(result.education, '硕士')
    assert.equal(result.school, '松林示例大学')
    assert.equal(result.graduationYear, 2025)
    assert.equal(result.graduated, true)
  }
})

test('本人硕士在读与已毕业的本科经历区分，研究生导师不抬高学位', () => {
  const result = afterCollege('2025.09-至今 松林示例大学 控制工程 硕士在读', '导师：工学博士')
  assert.equal(result.education, '硕士')
  assert.equal(result.school, '松林示例大学')
  assert.equal(result.graduated, false)
})

test('本科简历遇到硕士硬门槛会提示不符，硕士优先仍按本科判定', () => {
  const profile = afterCollege('项目经历', '配合硕士研究生完成硬件联调')
  const check = (education) => matchJob(profile, { title: '嵌入式工程师', education })
  const strict = check('硕士及以上')
  const optional = check('本科及以上，硕士优先')
  assert.ok(strict.blockers.includes('需硕士学历'))
  assert.deepEqual(optional.blockers, [])
  assert.ok(strict.score < optional.score)
})

test('嵌入式协议、英文角色和中文跨词片段都不能作为学位', () => {
  for (const line of [
    'SPI Master/Slave 模式',
    'Git master 分支',
    '熟悉 USB MSC',
    'Scrum Master',
    '研究生产流程',
    '研究生物传感器',
    '研究生活用水安全',
    '研究生成式模型',
  ]) {
    assert.equal(read(line).education, '', line)
    assert.equal(afterCollege(line).education, '本科', line)
  }
})

test('区分中英文导师、跨行指导信息及独立岗位要求', () => {
  for (const lines of [
    ['项目指导', '硕士研究生'],
    ['导师：示例老师，工学博士，副教授'],
    ['Supervisor: Example, PhD'],
    ['任职要求', '学历：硕士'],
    ['岗位要求', '学历', '博士'],
  ]) {
    assert.equal(afterCollege(...lines).education, '本科', lines.join(' '))
    assert.equal(read(...lines).education, '', lines.join(' '))
  }
})

test('识别分散排版和包含设计、管理的专业', () => {
  const spaced = read('求职意向：硬件开发', '学 历：本 科（全日制）', '技能：熟悉 I2C Master')
  assert.equal(spaced.education, '本科')
  assert.equal(spaced.educationSource, '学历字段')
  assert.equal(read('2023年应届本科毕业生').education, '本科')
  for (const major of ['旅游管理', '机械设计制造及其自动化', '健康服务与管理', '虚拟现实技术']) {
    const result = read('教育经历', '星桥示例大学 ' + major + ' 本科')
    assert.equal(result.education, '本科', major)
    assert.equal(result.major, major)
  }
})

test('保留真实英文学位和跨行本硕记录，未来入学记录不算已入学', () => {
  assert.equal(
    read('Education', 'B.Sc. Computer Science', 'M.Sc. Electrical Engineering').education,
    '硕士',
  )
  assert.equal(read('Education', 'Master of Engineering').education, '硕士')
  const lines = ['教育经历', '2019.09-2023.06', '星桥示例大学', '本科']
  const result = read(...lines, '2023.09-2025.06', '松林示例大学', '硕士')
  assert.equal(result.education, '硕士')
  assert.equal(result.school, '松林示例大学')
  assert.equal(result.graduationYear, 2025)
  for (const entry of [
    ['2026.09-2029.06 松林示例大学 硕士'],
    ['2026.09-2029.06', '松林示例大学 硕士'],
  ]) {
    const future = read(...lines, ...entry)
    assert.equal(future.education, '本科')
    assert.equal(future.graduationYear, 2023)
  }
})

test('在读与毕业的评分不同，明确招实习生时不额外提醒毕业要求', () => {
  assert.equal(read('学历：本科在读', '教育经历', '星桥示例大学 本科').graduated, false)
  const profile = afterCollege('2025.09-至今 松林示例大学 硕士在读')
  const job = { title: '软件工程师', education: '硕士' }
  const check = matchJob(profile, job)
  assert.ok(check.cautions.includes('毕业要求待核实'))
  assert.deepEqual(check.blockers, [])
  assert.ok(
    !matchJob(profile, { ...job, title: '软件工程师实习生' }).cautions.includes('毕业要求待核实'),
  )
  const graduate = read('学历：硕士（已毕业）')
  assert.equal(graduate.graduated, true)
  assert.ok(check.score < matchJob(graduate, job).score)
})

test('人工纠正会同步切换对应学校与毕业时间，找不到记录时不借用其他学历', () => {
  const lines = ['教育经历', bachelor, '2025.09-至今 松林示例大学 硕士在读']
  const manual = (degree) => analyzeResume(lines.join('\n'), '', now, '', degree)
  const result = manual('本科')
  assert.equal(result.education, '本科')
  assert.equal(result.detectedEducation, '硕士')
  assert.equal(result.educationSource, '手动指定')
  assert.equal(result.graduationYear, 2023)
  assert.equal(result.graduated, true)
  assert.equal(result.school, '星桥示例大学')
  assert.equal(manual('大专').graduationYear, null)
  assert.equal(manual('大专').school, '')
  assert.equal(manual('').education, '硕士')
})
