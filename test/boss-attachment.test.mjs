import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { sendApprovedResume } from '../server/boss-attachment.mjs'

const job = {
  company: '示例企业',
  title: 'AI 应用工程师',
  id: 'boss-test_123',
  url: 'https://www.zhipin.com/job_detail/test_123.html',
}
const filename = '示例简历.docx'
let browser, page
before(async () => {
  browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
  })
  const context = await browser.newContext({ offline: true, serviceWorkers: 'block' })
  await context.route('**/*', (route) => route.abort())
  page = await context.newPage()
})
after(async () => {
  await browser?.close()
})

const incoming = (text) =>
  '<div class="message-item item-friend"><span class="text">' + text + '</span></div>'
const receipt =
  '<div class="message-item item-myself"><div class="resume-card">' +
  '<span class="resume-name">' +
  filename +
  '</span><span>已送达</span></div></div>'
const prompt = incoming('您好，请发一份附件简历给我看看。')

async function setup({
  title = job.title,
  company = job.company,
  link = job.url,
  messages = prompt,
  files = [filename],
  selected = 0,
  result = receipt,
  open = true,
  trigger = '选择附件简历',
} = {}) {
  const options = files
    .map(
      (file, i) =>
        '<div class="list-item"><input type="radio" name="attachment" ' +
        (i === selected ? 'checked' : '') +
        '><span class="resume-name">' +
        file +
        '</span></div>',
    )
    .join('')
  await page.setContent(`
    <section class="chat-list">${prompt}</section>
    <section class="chat-conversation">
      <div class="chat-header">
        <span class="company-name">${company}</span>
        <a href="${link}" class="job-name">${title}</a>
      </div>
      <div class="message-content">${messages}</div>
      <div class="message-controls"><button id="open">${trigger}</button></div>
    </section>
    <div class="choose-resume-dialog" ${open ? '' : 'hidden'}>
      <h3>请选择需要投递的附件简历</h3>
      ${options}
      <button class="btn-confirm">确定</button>
    </div>
    <script>{
      window.actions = []
      const modal = document.querySelector('.choose-resume-dialog')
      document.querySelector('#open').onclick = () => {actions.push('open'); modal.hidden=false}
      modal.querySelector('.btn-confirm').onclick = () => {
        actions.push('send:' + modal.querySelector(':checked').nextSibling.innerText)
        modal.remove()
        document.querySelector('.message-content').insertAdjacentHTML('beforeend', ${JSON.stringify(result)})
      }
    }</script>
  `)
}
const actions = () => page.evaluate(() => window.actions)
const call = (overrides) =>
  sendApprovedResume(page, {
    job,
    filename,
    guard: async (p) => assert.equal(p, page),
    beforeSend: async () => page.evaluate(() => window.actions.push('before')),
    ...overrides,
  })

test('仅发送唯一匹配的已上传附件，先写保护记录，重复检查不重发', async () => {
  await setup({ files: ['旧简历.docx', filename], open: false })
  assert.equal((await call()).status, 'resumeSent')
  assert.equal((await call()).status, 'resumeSent')
  assert.deepEqual(await actions(), ['open', 'before', 'send:' + filename])
})

test('自身消息、否定、模糊回复、过期的同意均不能触发附件操作', async () => {
  for (const messages of [
    '',
    incoming('好的'),
    incoming('暂时不需要发简历'),
    incoming('下周再发一份简历'),
    prompt + incoming('不用了'),
    prompt.replace('item-friend', 'item-myself'),
    '<div style="display:none">' + prompt + '</div>',
  ]) {
    await setup({ messages, open: false })
    assert.equal((await call()).status, 'waiting')
    assert.deepEqual(await actions(), [])
  }
})

test('职位、公司、链接、文件名不符或重名，均需人工核对', async () => {
  for (const bad of [
    { company: '示例企业集团' },
    { title: '高级 AI 应用工程师' },
    { link: job.url.replace('test_123', 'test_124') },
    { files: ['示例简历.pdf'] },
    { files: ['示例简历.docx.bak'] },
    { files: [filename, filename] },
    { files: [] },
  ]) {
    await setup(bad)
    assert.equal((await call()).status, 'review')
    assert.deepEqual(await actions(), [])
  }
})

test('不能用可能直接发出默认附件的同意卡片或按钮打开选择框', async () => {
  for (const trigger of ['发简历', '同意', '发送附件简历']) {
    await setup({
      messages: incoming('我想要一份您的附件简历到我的邮箱，您是否同意？'),
      trigger,
      open: false,
    })
    assert.equal((await call()).status, 'review')
    assert.deepEqual(await actions(), [])
  }
})

test('发现安全验证时原样抛出 guard 的异常，不能继续点击', async () => {
  const stop = new Error('安全验证')
  await setup()
  let checks = 0
  await assert.rejects(
    call({
      guard: async () => {
        if (++checks === 2) throw stop
      },
    }),
    (e) => e === stop,
  )
  assert.deepEqual(await actions(), [])
})

test('登录状态未确认或弹窗中出现另一家公司时不发送', async () => {
  await setup()
  assert.equal((await call({ guard: async () => ({ loggedIn: false }) })).status, 'review')
  await page.locator('.choose-resume-dialog').evaluate((el) => {
    el.insertAdjacentHTML('afterbegin', '<span class="company-name">另一家公司</span>')
  })
  assert.equal((await call()).status, 'review')
  assert.deepEqual(await actions(), [])
})

test('先前有同名文件但未确认送达，或原会话保留成功提示时不发送', async () => {
  await setup({ messages: receipt.replace('已送达', '发送中') + prompt })
  assert.equal((await call()).status, 'review')
  await setup()
  await page.evaluate(() => {
    document.body.insertAdjacentHTML(
      'beforeend',
      '<div class="toast-success">附件简历已发送给对方</div>',
    )
  })
  assert.equal((await call()).status, 'review')
  assert.deepEqual(await actions(), [])
})

test('保护记录写入失败或切换了会话时，确认按钮不得点击', async () => {
  await setup()
  const stop = new Error('无法保存')
  await assert.rejects(
    call({
      beforeSend: async () => {
        throw stop
      },
    }),
    (e) => e === stop,
  )
  const beforeSend = () =>
    page.locator('.company-name').evaluate((el) => {
      el.innerText = '另一家公司'
    })
  assert.equal((await call({ beforeSend })).status, 'review')
  assert.deepEqual(await actions(), [])
})

test('站内请求已发出不代表简历已送达，不能自动重试', async () => {
  await setup({ result: '<div class="message-item item-system">附件简历请求已发送</div>' })
  assert.equal((await call()).status, 'review')
  assert.equal((await call()).status, 'review')
  assert.deepEqual(await actions(), ['before', 'send:' + filename])
})

test('平台明确同意可发送，只有本次新出现的成功回执才确认', async () => {
  await setup({
    messages: '<div class="message-item item-system">对方已同意接收您的附件简历。</div>',
    result: '<div class="message-item item-system">附件简历已发送给对方</div>',
  })
  assert.equal((await call()).status, 'resumeSent')
  assert.equal((await call()).status, 'review')
  assert.deepEqual(await actions(), ['before', 'send:' + filename])
})
