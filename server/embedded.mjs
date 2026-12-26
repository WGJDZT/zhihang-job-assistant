// Disambiguate the type of work before crediting platform or language overlap.
// Sales of MCU products, for example, does not imply firmware development.
export const embeddedRole = '嵌入式工程师'
const platform =
  /嵌入式|单片机|微控制器|固件|embedded|firmware|\b(?:mcu|bsp|(?:free)?rtos|rt[- ]?thread|stm32\w*|esp32\w*|bootloader|autosar)\b|(?:linux|内核|底层|设备|外设|板级).{0,4}驱动|linux内核/i
const otherWork =
  /销售|客服|售前|售后|市场营销|商务|运营|产品(?:经理|助理|专员)|项目(?:经理|管理)|教师|老师|讲师|培训师|测试|验证工程|质量工程|硬件(?:研发|开发|设计|工程)|电路设计|电子工程师|机械|结构工程|电气工程|前端|后端|全栈|上位机|算法工程师|技术支持|现场应用|应用支持|(?:模拟|数字|芯片|IC|版图)(?:IC|电路)?设计|field applications?|\b(?:sales|tester|testing|test|hardware|support|marketing|qa|fae)\b/i

export const embeddedSkills = [
  ['STM32', /\bstm32\w*/i],
  ['MCU', /\bmcu(?:s)?\b|微控制器/i],
  ['单片机', /单片机/],
  ['嵌入式', /嵌入式|\bembedded\b/i],
  ['固件', /固件|\bfirmware\b/i],
  ['RTOS', /\b(?:free[- ]?rtos|rtos|rt[- ]?thread|ucos[- ]?(?:ii|iii|[23])?)\b|实时操作系统/i],
  ['BSP', /\bbsp\b|板级支持包/i],
  ['Bootloader', /\bboot[- ]?loader\b/i],
  ['C语言', /(?<![a-z0-9_])c(?![a-z0-9_+#级端盘座类])(?:\s*语言)?|(?<!\w)c(?:89|99|11|17)\b/i],
  ['ARM', /\b(?:arm(?:32|64|v\d\w*)?|cortex[- ]?[amr]\d+\w*)\b/i],
  ['ESP32', /\besp32\w*/i],
  ['I2C', /\b(?:i[²2]c|iic)\b/i],
  ['SPI', /\b(?:q?spi)\d*\b/i],
  ['UART', /\bus?art\d*\b|串口通信/i],
  ['CAN', /\bCAN(?:[- ]?FD|open)?\b|\bcan(?:总线|通信|协议|接口|报文)/],
  ['Modbus', /\bmodbus\b/i],
  ['LVGL', /\blvgl\b/i],
  ['驱动开发', /(?:设备|底层|外设|linux|内核|板级)驱动|驱动(?:开发|编写|移植)|device driver/i],
  ['AUTOSAR', /\bautosar\b/i],
  ['PWM', /\bpwm\b/i],
  ['ADC', /\badc\b/i],
  ['DMA', /\bdma\b/i],
]
const core = new Set([
  'STM32',
  'MCU',
  '单片机',
  '嵌入式',
  '固件',
  'RTOS',
  'BSP',
  'Bootloader',
  'ESP32',
  'AUTOSAR',
])
const peripherals = new Set([
  'ARM',
  'I2C',
  'SPI',
  'UART',
  'CAN',
  'LVGL',
  '驱动开发',
  'PWM',
  'ADC',
  'DMA',
])

export function strongEmbeddedSkills(skills) {
  const main = skills.filter((s) => core.has(s)).length
  const extra = skills.filter((s) => peripherals.has(s)).length
  return main >= 2 || (main === 1 && (extra >= 2 || (extra && skills.includes('C语言'))))
}

export function embeddedTitle(text) {
  return platform.test(text) && !otherWork.test(text)
}

export function embeddedFit(title, description, requested) {
  if (otherWork.test(title)) return 'other'
  // Application engineering can mean writing firmware or supporting customers.
  // Treat the latter as a different occupation even when the chip is named.
  const duties = description.split(/任职资格|任职要求|岗位要求|技能要求/)[0]
  if (
    /应用工程师|application engineer/i.test(title) &&
    /客诉|售前|售后|技术支持|客户支持|产品.{0,5}推广/.test(duties) &&
    !/(?:嵌入式|单片机|mcu|固件).{0,10}(?:开发|编写|设计|移植)|(?:开发|编写|设计|移植).{0,12}(?:嵌入式|软件|代码|固件)/i.test(
      duties,
    )
  )
    return 'other'
  if (embeddedTitle(title)) return 'title'
  // A broad title needs concrete engineering tasks or a combination of
  // specialist tags. Ignore company names, course lists and optional perks.
  const work = description
    .split(/[\n,;。!！]/)
    .filter(
      (part) =>
        !/专业要求|相关专业|专业毕业|课程|优先(?!级)|加分|公司简介|主营|产品销售|面向客户/.test(
          part,
        ),
    )
  if (
    work.some(
      (part) =>
        platform.test(part) &&
        /开发|编写|设计|调试|移植|维护|研发|编程|实现|底层|development|programming/i.test(part),
    )
  )
    return 'description'
  if (strongEmbeddedSkills(requested)) return 'description'
  return 'other'
}

// Search terms are fixed public vocabulary. Never interpolate raw CV text.
export function embeddedKeywords(skills, context) {
  const linux =
    /linux|bsp|内核/i.test(context) ||
    (skills.includes('Linux') &&
      !skills.some((s) => ['STM32', '单片机', 'MCU', 'ESP32'].includes(s)))
  return linux ? ['嵌入式', '嵌入式Linux', 'BSP', 'Linux驱动'] : ['嵌入式', '单片机', '固件', 'MCU']
}
