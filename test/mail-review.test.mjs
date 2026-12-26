import assert from 'node:assert/strict'
import test from 'node:test'
import {
  assertMailReview,
  deliver,
  describeError,
  mailFailure,
  mailNeedsReview,
  restoreMailReview,
} from '../server/delivery.mjs'

const job = { id: 'mail-demo', email: 'hr@example.org' }
const request = { id: job.id, recipient: job.email, confirm: 'send-with-resume' }
const message = {
  job,
  from: 'demo@example.org',
  displayName: '示例',
  subject: '示例岗位',
  body: '离线测试',
  resume: { filename: '样例.txt', data: Buffer.from('示例') },
}

test('发送途中断线、超时和不完整的回执均需核对，不记录错误中的私密内容', async () => {
  for (const code of ['ETIMEDOUT', 'ECONNECTION', 'ECONNRESET', 'ESOCKET', 'EPIPE', 'EMESSAGE']) {
    const err = Object.assign(new Error('private'), { code, command: 'DATA', response: 'private' })
    assert.equal(mailNeedsReview(err), true)
    assert.equal(mailFailure(err).needsReview, true)
    assert.doesNotMatch(describeError(err) + JSON.stringify(mailFailure(err)), /private/)
    assert.match(describeError(err, true), /未发送邮件/)
  }
  for (const reply of [undefined, {}, { accepted: [] }, { accepted: ['other@example.org'] }]) {
    const mailer = { sendMail: async () => reply }
    await assert.rejects(deliver({ ...message, mailer }), mailNeedsReview)
  }
})

test('输入错误、明确拒收及认证失败仍走普通重试', async () => {
  for (const err of [
    { code: 'EENVELOPE' },
    { code: 'EAUTH' },
    { code: 'EMESSAGE', command: 'MAIL FROM' },
    { code: 'EMESSAGE', command: 'DATA', responseCode: 450 },
    { code: 'EMESSAGE', command: 'DATA', responseCode: 554 },
  ]) {
    assert.deepEqual(mailFailure(err), { needsReview: false })
    const prior = { ...job, status: 'failed', note: describeError(err) }
    assert.equal(restoreMailReview(prior), false)
    assert.equal(assertMailReview(prior, request), false)
  }
  const mailer = { sendMail: async () => ({ rejected: [job.email] }) }
  await assert.rejects(deliver({ ...message, mailer }), (e) => !mailNeedsReview(e))
  await assert.rejects(deliver({ ...message, subject: '' }), (e) => !mailNeedsReview(e))
})

test('重启恢复发送中和旧版未知失败，同一条记录只分配一次核对编号', () => {
  for (const prior of [
    { ...job, status: 'pending' },
    { ...job, status: 'failed', note: describeError(new Error()) },
    { ...job, status: 'failed', note: '邮件服务器未接受该地址，请核对后重试。' },
    { ...job, status: 'failed', needsReview: true },
  ]) {
    assert.equal(restoreMailReview(prior), true)
    assert.equal(prior.status, 'failed')
    assert.equal(prior.needsReview, true)
    assert.ok(prior.reviewId)
    const copy = structuredClone(prior)
    assert.equal(restoreMailReview(copy), false)
    assert.deepEqual(copy, prior)
    assert.throws(() => assertMailReview(copy, request), /核对/)
  }
  for (const prior of [
    { ...job, status: 'sent' },
    { ...job, status: 'failed', needsReview: false },
    { status: 'failed', source: 'BOSS 直聘' },
  ])
    assert.equal(restoreMailReview(prior), false)
})

test('模拟发件服务器收件后断线，核对已发只更新记录，旧页面不能再次发送', async () => {
  let accepted = 0
  const mailer = {
    sendMail: async () => {
      accepted++
      throw Object.assign(new Error(), { code: 'ETIMEDOUT', command: 'DATA' })
    },
  }
  let prior
  async function attempt(input) {
    if (assertMailReview(prior, input)) {
      prior = { ...job, status: 'sent' }
      return
    }
    try {
      await deliver({ ...message, mailer })
    } catch (e) {
      prior = { ...job, status: 'failed', ...mailFailure(e) }
    }
  }
  await attempt(request)
  assert.equal(prior.needsReview, true)
  const reviewed = { ...request, reviewId: prior.reviewId }
  await assert.rejects(attempt(request), /核对/)
  await assert.rejects(attempt(reviewed), /确认/)
  await attempt({ ...reviewed, confirm: 'mail-already-sent' })
  assert.equal(prior.status, 'sent')
  await assert.rejects(attempt({ ...reviewed, reviewedUnsent: true }), /请勿重复/)
  assert.equal(accepted, 1)
})

test('明确核实未发出的授权只适用于该次失败、岗位和收件人', () => {
  const prior = { ...job, status: 'failed', ...mailFailure(new Error()) }
  const retry = { ...request, reviewedUnsent: true, reviewId: prior.reviewId }
  assert.equal(assertMailReview(prior, retry), false)
  for (const change of [
    { reviewedUnsent: 'true' },
    { reviewedUnsent: false },
    { id: 'other' },
    { recipient: 'other@example.org' },
    { confirm: 'submitted-on-site' },
    { confirm: 'mail-already-sent' },
    { reviewId: undefined },
  ])
    assert.throws(() => assertMailReview(prior, { ...retry, ...change }))
  for (const current of [
    undefined,
    { ...job, status: 'pending' },
    { ...job, status: 'failed', needsReview: false },
    { ...job, status: 'failed', ...mailFailure(new Error()) },
  ])
    assert.throws(() => assertMailReview(current, retry))
})
