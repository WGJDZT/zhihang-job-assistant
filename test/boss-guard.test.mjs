import { test, before, after } from 'node:test'
import { strict as assert } from 'node:assert'
import { chromium } from 'playwright-core'
import { inspectDetail, inspectPage } from '../server/boss-guard.mjs'

const site = 'https://www.zhipin.com'
const job = {
  id: 'boss-Abcdef_123',
  url: site + '/job_detail/Abcdef_123.html',
  title: '示例研发工程师',
  company: '示例公司',
}
const nav = '<header><a href="/web/geek/chat">消息</a></header>'
const guest = '<header><div class="login-box"><a href="/web/user/login">登录 / 注册</a></div></header>'
const chat = '<a class="btn-startchat" href="javascript:;">立即沟通</a>'
const banner = (btn = chat) =>
  '<section class="job-banner"><div class="name"><h1>示例 研发工程师</h1><span>面议</span></div>' +
  '<div class="info-company"><h3 class="name"><a href="/gongsi/example.html">示例公司</a></h3></div>' +
  '<div class="job-op">' +
  btn +
  '</div></section>'
let browser, page, html
before(async () => {
  // Fresh temporary profile. Both offline mode and Chromium DNS blocking are
  // set before navigating. Only locally fulfilled fixture documents can load.
  browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
  })
  const context = await browser.newContext({ offline: true, serviceWorkers: 'block' })
  await context.route('**/*', (route) =>
    route.request().isNavigationRequest()
      ? route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html })
      : route.abort(),
  )
  page = await context.newPage()
})
after(async () => {
  await browser?.close()
})
async function render(content, url = job.url) {
  html =
    '<!doctype html><meta charset=utf-8><body onclick="document.body.dataset.clicked = 1">' +
    content +
    '</body>'
  await page.goto(url, { waitUntil: 'domcontentloaded' })
}
async function unknown() {
  const state = await inspectDetail(page, job)
  assert.equal(state.state, 'unknown', state.note)
  assert.ok(!state.button)
}

test('拒绝非受信域名、不安全协议和无法确定身份的页面', async () => {
  for (const url of [
    'https://www.zhipin.com.invalid/',
    'http://www.zhipin.com/',
    'https://www.zhipin.com:5555/',
    'https://zhipin.com/',
  ]) {
    await render(nav + banner(), url)
    assert.equal((await inspectPage(page)).state, 'unknown')
    await unknown()
  }
  await render('<div>正在加载</div>')
  assert.equal((await inspectPage(page)).state, 'unknown')
})

test('普通登录导航是游客页面，头像、消息或个人中心导航可识别登录', async () => {
  await render(guest + '<div class="job-list-box">职位</div>', site + '/web/geek/job?query=login')
  const publicPage = await inspectPage(page)
  assert.equal(publicPage.state, 'ready')
  assert.equal(publicPage.loggedIn, false)
  await render(guest + banner())
  await unknown()
  for (const header of [
    nav,
    '<nav><a>个人中心</a></nav>',
    '<div id="header"><div class="nav-figure"><img style="width:30px;height:30px"></div></div>',
  ]) {
    await render(header + '<div hidden>验证码</div><div style="opacity:0">访问过于频繁</div>')
    assert.equal((await inspectPage(page)).loggedIn, true)
  }
  await render(guest + nav + banner())
  await unknown()
  await render(nav + banner(), site + '/web/boss/chat')
  assert.equal((await inspectPage(page)).state, 'unknown')
})

test('安全验证、登录和访问限制优先于普通内容及可见按钮', async () => {
  for (const [state, content, url] of [
    ['login', '<div>登录 BOSS 直聘</div>', 'https://login.zhipin.com/'],
    ['login', '<div class="dialog-login">手机验证码登录</div>'],
    ['login', '<div role="dialog">请先登录后继续</div>'],
    ['limit', '<div role="alert">你今日主动沟通人数已达上限</div>'],
    ['limit', '<div>今日打招呼次数已用完</div>'],
    ['limit', '<div>访问过于频繁，请稍后再试</div>'],
    ['verify', '<div class="dialog-login">登录<div>请完成安全验证</div></div>'],
    ['verify', '<div>请拖动滑块完成拼图</div>'],
    ['verify', '<div>安全检查</div>', site + '/web/common/security-check.html'],
    ['verify', '<div>安全验证</div>', 'https://login.zhipin.com/'],
  ]) {
    await render(nav + banner() + content, url)
    const inspected = await inspectPage(page)
    assert.equal(inspected.state, state, content)
    assert.equal(inspected.loggedIn, false)
    await unknown()
  }
  await render('<div>请使用手机登录</div>', site + '/web/user/')
  assert.equal((await inspectPage(page)).state, 'login')
})

test('会话页仅凭求职者界面确认登录，仅站内浮层可以触发限制状态', async () => {
  const url = site + '/web/geek/chat'
  const room = '<section class="chat-conversation"><p>安全验证、今日沟通人数已达上限</p></section>'
  await render(room, url)
  const state = await inspectPage(page)
  assert.equal(state.state, 'ready')
  assert.equal(state.loggedIn, true)
  await render(room + '<div role="alert">今日主动沟通次数已达上限</div>', url)
  assert.equal((await inspectPage(page)).state, 'limit')
  await render(room + '<div class="dialog-wrap">请完成安全验证</div>', url)
  assert.equal((await inspectPage(page)).state, 'verify')
})

test('职位编号、岗位与公司严格一致才返回唯一定位器，排除推荐和隐藏控件', async () => {
  const related = '<aside class="job-recommend">' + banner().replace('示例公司', '其他公司') + '</aside>'
  await render(
    nav + banner(chat + '<button hidden>继续沟通</button><span hidden>该职位已关闭</span>') + related,
    job.url + '?source=local',
  )
  const fresh = await inspectDetail(page, job)
  assert.equal(fresh.state, 'new', fresh.note)
  assert.equal(await fresh.button.count(), 1)
  assert.equal(await fresh.button.innerText(), '立即沟通')
  assert.equal(await page.locator('body').getAttribute('data-clicked'), null)

  await render(
    nav +
      '<div class="job-primary"><h1>示例研发工程师</h1><button>继续沟通</button></div>' +
      '<div class="sider-company"><div class="company-info"><a>示例公司</a></div></div>',
  )
  const existing = await inspectDetail(page, job)
  assert.equal(existing.state, 'existing', existing.note)
  assert.equal(await existing.button.innerText(), '继续沟通')
  assert.equal(await fresh.button.count(), 0)
  assert.equal(await page.locator('body').getAttribute('data-clicked'), null)
})

test('拒绝错误链接、冲突编号、错岗、错公司和推荐区伪匹配', async () => {
  await render(nav + banner(), job.url.replace('Abcdef_123', 'abcdef_123'))
  await unknown()
  await render(nav + banner())
  assert.equal((await inspectDetail(page, { ...job, id: 'boss-different' })).state, 'unknown')
  for (const wrong of [
    banner().replace('示例公司', '示例公司集团'),
    banner().replace('研发工程师', '研发工程师（实习）'),
    banner().replace('示例公司', ''),
    banner().replace('h1>', 'h1 hidden>'),
    '<div class="similar-jobs">' + banner() + '</div>',
  ]) {
    await render(nav + wrong + '<aside class="recommend">' + banner() + '</aside>')
    await unknown()
  }
})

test('已关闭、缺少按钮、错误链接、禁用或存在多个沟通按钮时不返回操作', async () => {
  await render(nav + banner('<button disabled>该职位已关闭</button>'))
  const closed = await inspectDetail(page, job)
  assert.equal(closed.state, 'closed', closed.note)
  assert.ok(!closed.button)
  for (const bad of [
    '',
    chat + chat,
    chat + '<button>继续沟通</button>',
    '<button disabled>立即沟通</button>',
    '<a aria-disabled="true">立即沟通</a>',
    '<button style="opacity:0">立即沟通</button>',
    '<a href="https://example.invalid">立即沟通</a>',
    '<button>咨询岗位</button>',
    chat + '<div style="position:fixed;inset:0;background:#fff">其他浮层</div>',
  ]) {
    await render(nav + banner(bad))
    await unknown()
    assert.equal(await page.locator('body').getAttribute('data-clicked'), null)
  }
})
