import assert from 'node:assert/strict'
import test from 'node:test'
import { analyzeResume } from '../server/match.mjs'

const projects = [
  '项目经历',
  '温度记录仪：使用 STM32F407、FreeRTOS 和 SPI 实现多路采集。',
  '单片机控制板：编写嵌入式驱动，调试串口，参与 PCB 设计。',
  '其他技能：Git、C++、Python。',
].join('\n')

function expectEmbedded(text) {
  const profile = analyzeResume(text)
  assert.equal(profile.role, '嵌入式工程师', text)
  assert.match(profile.keywords.join(' '), /嵌入式|单片机|固件|MCU/i)
  for (const word of ['全栈', '后端', '软件工程师', '软件开发', '研发工程师', 'AI应用']) {
    assert.ok(!profile.keywords.includes(word), word)
  }
}

test('中英文嵌入式及固件职位优先于泛软件或编程语言匹配', () => {
  for (const text of [
    '求职意向：嵌入式软件工程师',
    '期望职位：嵌入式 C++ 开发工程师',
    '目标岗位：MCU 软件开发工程师',
    '应聘岗位：固件工程师',
    'Embedded Software Engineer',
    'Firmware Engineer',
  ])
    expectEmbedded(text)
})

test('无明确意向时，项目中的专业技能可以细化笼统的过往软件职位', () => {
  expectEmbedded(projects)
  expectEmbedded('工作经历\n示例公司 软件工程师\n' + projects)
})

test('显式转岗意向优先于过往嵌入式项目，单门课程或通用工具不决定方向', () => {
  for (const role of ['前端开发工程师', '后端开发工程师', '硬件工程师', '数据分析师']) {
    const profile = analyzeResume(projects + '\n求职意向：' + role)
    assert.equal(profile.role, role)
    assert.doesNotMatch(profile.keywords.join(' '), /嵌入式|单片机|固件|MCU/i)
  }
  const web = analyzeResume('课程：单片机原理\n项目技能：TypeScript、React、HTML、CSS、Git')
  assert.equal(web.role, '前端开发工程师')
  assert.notEqual(analyzeResume('技能：C++、Git、Linux').role, '嵌入式工程师')
})
