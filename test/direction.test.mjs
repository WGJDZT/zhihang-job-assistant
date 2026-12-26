import assert from 'node:assert/strict'
import { test } from 'node:test'
import { analyzeResume, matchJob } from '../server/match.mjs'
import { expandKeywords, searchTerms } from '../server/expand-keywords.mjs'

const resume = [
  '求职意向：嵌入式软件开发工程师',
  '本科，现居广州，2年工作经验',
  '使用 C语言、C++、STM32F103 和 FreeRTOS 实现单片机温度采集。',
  '工具 Git，通讯 IIC、USART、SPI、CAN 总线。',
].join('\n')
const p = analyzeResume(resume)
const check = (title, description = '', tags = []) =>
  matchJob(p, { title, description, tags, education: '本科', experience: '经验不限', city: '广州' })

test('简历提供技能线索，公开搜索与 BOSS 只使用本方向的固定词', () => {
  assert.equal(p.roleSource, '求职意向')
  assert.deepEqual(p.keywords, ['嵌入式', '单片机', '固件', 'MCU'])
  const words = expandKeywords(p)
  for (const key of ['STM32', 'RTOS', '固件工程师', '嵌入式软件']) assert.ok(words.includes(key))
  assert.ok(!words.includes('ESP32'))
  assert.deepEqual(searchTerms(p, {}), words)
  assert.doesNotMatch(words.join(' '), /全栈|^软件|前端|STM32F103|温度|广州/)
  const driver = analyzeResume('期望岗位：Linux BSP 工程师\n嵌入式 Linux 驱动开发')
  assert.ok(driver.keywords.includes('Linux驱动'))
  assert.ok(driver.keywords.includes('BSP'))
  assert.ok(!driver.keywords.includes('单片机'))
  assert.ok(!expandKeywords(driver).some((term) => /MCU|单片机/.test(term)))
  for (const key of ['STM32', 'RTOS', 'I2C', 'UART', 'CAN', 'SPI', 'C语言', 'C++'])
    assert.ok(p.skills.includes(key), key)
  const letters = analyzeResume('C++ C# JavaScript TypeScript. We can drive a car.')
  assert.ok(!letters.skills.includes('C语言'))
  assert.ok(!letters.skills.includes('CAN'))
})

test('优先推荐专业岗位，普通软件岗仅在职责或标签提供专业证据时纳入', () => {
  const strong = check('MCU 固件工程师', '使用 STM32、FreeRTOS、C语言及 SPI 开发单片机控制器')
  assert.ok(strong.score >= 85)
  for (const title of [
    '嵌入式软件工程师',
    '单片机开发',
    'Firmware Engineer',
    'BSP开发工程师',
    'Linux驱动开发',
    'MCU软件工程师',
  ]) {
    const fit = check(title)
    assert.equal(fit.directionMatch, true, title)
    assert.ok(fit.score >= 50, title)
  }
  for (const fit of [
    check('软件工程师', '负责嵌入式开发和维护'),
    check('研发工程师', '', ['STM32', 'RTOS', 'I2C']),
  ]) {
    assert.equal(fit.directionMatch, true)
    assert.ok(fit.score < strong.score)
    assert.match(fit.reasons[0], /嵌入式/)
  }
})

test('地理位置、学历、C++ 或 Git 不能让无关岗位进入推荐，产品名称不作开发证据', () => {
  for (const [title, desc] of [
    ['全栈工程师', 'Git，C++，Linux'],
    ['软件工程师', 'C/C++，Git，熟悉设计模式'],
    ['AI开发工程师', '图像处理、Git、C++、Python'],
    ['机械工程师', '机械设计、Git'],
    ['单片机销售工程师', '销售 STM32 MCU 及嵌入式开发板'],
    ['现场应用工程师（MCU）', '产品推广和技术支持，要求熟悉 C语言、单片机、I2C、SPI、UART'],
    ['MCU 应用工程师', '负责产品推广和客户支持。任职要求：有固件开发经验。'],
    ['模拟设计工程师（MCU）', '模拟电路设计、芯片验证及仿真'],
    ['工程师', '公司简介：从事嵌入式系统、MCU 和单片机产品销售'],
    ['嵌入式测试工程师', 'STM32 固件测试'],
    ['硬件工程师', 'STM32、PCB、单片机'],
    ['渠道专员', '职位列表信息 · 渠道专员 · 示例嵌入式软件开发公司 · 广州'],
    ['软件开发工程师', '专业要求：嵌入式技术，单片机优先。'],
  ]) {
    const fit = check(title, desc)
    assert.equal(fit.directionMatch, false, title)
    assert.ok(fit.score < 40, title)
    assert.equal(
      fit.score,
      fit.breakdown.reduce((sum, s) => sum + s.value, 0),
    )
  }
})

test('应用工程师负责具体开发时仍可匹配', () => {
  const fit = check(
    'MCU 应用工程师',
    '开发实时嵌入式软件，编写固件代码，协助其他部门提供技术支持。',
  )
  assert.equal(fit.directionMatch, true)
})

test('手动修正只使用已有职业名称，保留简历技能，更换简历恢复自动识别', () => {
  const selected = analyzeResume(resume, '', new Date(), '数据分析师')
  assert.equal(selected.roleSource, '手动指定')
  assert.equal(selected.detectedRole, p.role)
  assert.equal(selected.role, '数据分析师')
  assert.deepEqual([...selected.skills].sort(), [...p.skills].sort())
  assert.equal(analyzeResume(resume).role, p.role)
  assert.equal(analyzeResume(resume, '', new Date(), '自定义输入').role, p.role)
})
