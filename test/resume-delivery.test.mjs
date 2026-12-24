import { test } from 'node:test'
import assert from 'node:assert/strict'
import { zipSync, strToU8 } from 'fflate'
import nodemailer from 'nodemailer'
import { readResume } from '../server/resume.mjs'
import { isAddress, createMailer, deliver } from '../server/delivery.mjs'
test('DOCX 中的嵌套文本框和备用文本仅提取一次，保留段落与 tab', async () => {
  const text = '<w:p><w:r><w:t>AI</w:t><w:tab/><w:t>工程师</w:t></w:r></w:p>'
  const payload = Buffer.from(
    zipSync({
      'word/document.xml': strToU8(
        '<w:document xmlns:w="urn:word"><w:p><w:t>测试简历 文本框</w:t></w:p><w:p>' +
          text +
          text +
          '</w:p><w:p><w:t>Python, SQL</w:t></w:p></w:document>',
      ),
    }),
  )
  const file = await readResume('resume.docx', payload)
  assert.equal(file.text, '测试简历 文本框\nAI\t工程师\nPython, SQL')
  assert.equal(file.data, payload)
})
test('拒绝损坏和格式不符的简历', async () => {
  await assert.rejects(() => readResume('test.docx', Buffer.from('hello')))
  await assert.rejects(() => readResume('test.exe', Buffer.from('hello world 123')))
  await assert.rejects(() => readResume('test.txt', Buffer.alloc(0)))
})
test('单封独立的 MIME 邮件只包含一个招聘邮箱和原件，无网络发送', async () => {
  const sink = nodemailer.createTransport({ streamTransport: true, buffer: true })
  const job = { email: 'hr@example.org' }
  const payload = Buffer.from('AI 应用工程师 测试文件 123')
  let sent = 0
  const mailer = {
    sendMail: async (msg) => {
      const info = await sink.sendMail(msg)
      assert.deepEqual(info.envelope.to, [job.email])
      assert.equal(info.envelope.from, 'person@example.net')
      assert.ok(info.message.toString().includes(payload.toString('base64')))
      sent++
      return { accepted: info.envelope.to }
    },
  }
  const data = {
    mailer,
    from: 'person@example.net',
    displayName: '测试',
    job,
    resume: { filename: '简历.txt', data: payload },
    subject: '应聘 测试岗位',
    body: '模拟投递',
  }
  assert.ok(await deliver(data))
  await assert.rejects(() => deliver({ ...data, job: {} }))
  await assert.rejects(() => deliver({ ...data, subject: 'Title\nCc: a@example.com' }))
  await assert.rejects(() => deliver({ ...data, job: { email: 'a@example.com,b@example.com' } }))
  assert.equal(sent, 1)
})
test('收件人、发件服务器和投递结果检查', async () => {
  assert.ok(isAddress('hr+recruiting@example.org'))
  assert.ok(!isAddress('hr@example.org\nBcc: x@example.org'))
  assert.throws(() => createMailer({ from: 'x@invalid.example', password: 'demo' }))
  await assert.rejects(
    () =>
      deliver({
        mailer: { sendMail: async () => ({ accepted: [] }) },
        job: { email: 'hr@example.net' },
        displayName: '演示',
        subject: '岗位',
        body: '简历',
        resume: {},
      }),
    /未接受/,
  )
})
