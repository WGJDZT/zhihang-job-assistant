import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { BossWindow } from '../server/boss-window.mjs'

const loginURL = 'https://www.zhipin.com/web/user/'
const verifyURL = 'https://www.zhipin.com/web/security-check'
let browser
before(async () => {
  browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
  })
})
after(async () => browser?.close())

function setup(t) {
  const visits = []
  let context
  const window = new BossWindow(async () => ({
    isConnected: () => !!context && browser.isConnected(),
    close: async () => context?.close(),
    async newContext(options) {
      context = await browser.newContext({ ...options, offline: true, serviceWorkers: 'block' })
      await context.route('**/*', (route) => {
        const request = route.request()
        const url = request.url()
        if (!request.isNavigationRequest() || request.method() !== 'GET') return route.abort()
        visits.push(url)
        if (url !== loginURL && url !== verifyURL) return route.abort()
        if (url === loginURL && state.fail) return route.abort('connectionfailed')
        return route.fulfill({
          contentType: 'text/html; charset=utf-8',
          body: url === loginURL ? '<div class="login-box">扫码登录</div>' : '<div>安全验证</div>',
        })
      })
      return context
    },
  }))
  const state = { window, visits, fail: false }
  t.after(() => window.close())
  return state
}

test('BOSS 登录页首次连接失败后，手动重试在原标签页恢复扫码', async (t) => {
  const state = setup(t)
  const { window, visits } = state
  state.fail = true
  await assert.rejects(window.connect())
  const page = window.page
  assert.ok(window.open)
  state.fail = false
  await window.connect()
  assert.equal(window.page, page)
  assert.equal(page.url(), loginURL)
  assert.equal((await window.inspect()).state, 'login')
  assert.deepEqual(visits, [loginURL, loginURL])
})

test('BOSS 扫码窗口跳回 about:blank 后，重连沿用原窗口并恢复官方登录页', async (t) => {
  const { window, visits } = setup(t)
  await window.connect()
  const page = window.page
  await page.evaluate(() => location.replace('about:blank'))
  await page.waitForURL('about:blank', { timeout: 3000 })
  await window.connect()
  assert.equal(window.page, page)
  assert.equal(page.url(), loginURL)
  assert.equal((await window.inspect()).state, 'login')
  assert.deepEqual(visits, [loginURL, loginURL])
})

test('BOSS 扫码和安全验证进行中，重复连接不刷新二维码、不跳过验证', async (t) => {
  const { window, visits } = setup(t)
  await window.connect()
  const page = window.page
  await window.connect()
  assert.equal((await window.inspect()).state, 'login')
  await page.goto(verifyURL)
  await window.connect()
  assert.equal(window.page, page)
  assert.equal(page.url(), verifyURL)
  assert.equal((await window.inspect()).state, 'verify')
  assert.deepEqual(visits, [loginURL, verifyURL])
})

test('扫码原标签变空白或关闭时只跟随唯一的新官网标签，仍会检查验证', async (t) => {
  const { window, visits } = setup(t)
  await window.connect()
  const initial = window.page
  const next = await window.context.newPage()
  await next.goto(verifyURL)
  await initial.goto('about:blank')
  assert.equal((await window.loginState()).state, 'verify')
  assert.equal(window.page, next)
  await initial.close()
  const third = await window.context.newPage()
  await third.goto(loginURL)
  await next.close()
  assert.equal((await window.loginState()).state, 'login')
  assert.equal(window.page, third)
  assert.deepEqual(visits, [loginURL, verifyURL, loginURL])
})

test('非官网标签不能接替扫码标签，确认登录前不操作其他页面', async (t) => {
  const { window, visits } = setup(t)
  await window.connect()
  const original = window.page
  const unrelated = await window.context.newPage()
  await unrelated.goto('data:text/html,unrelated')
  await original.goto('about:blank')
  await assert.rejects(window.loginState(), { reason: 'unknown' })
  assert.equal(window.page, original)
  assert.deepEqual(visits, [loginURL])
})
