import { randomUUID } from 'node:crypto'
import nodemailer from 'nodemailer'
import { assertInput, InputError } from './resume.mjs'

const providers = {
  '163.com': 'smtp.163.com',
  '126.com': 'smtp.126.com',
  'yeah.net': 'smtp.yeah.net',
  'qq.com': 'smtp.qq.com',
  'foxmail.com': 'smtp.qq.com',
  'gmail.com': 'smtp.gmail.com',
  'sina.com': 'smtp.sina.com',
  'sina.cn': 'smtp.sina.cn',
  'sohu.com': 'smtp.sohu.com',
  'outlook.com': 'smtp-mail.outlook.com',
  'hotmail.com': 'smtp-mail.outlook.com',
  'icloud.com': 'smtp.mail.me.com',
  'aliyun.com': 'smtp.aliyun.com',
}
export const isAddress = (address) =>
  typeof address === 'string' &&
  address.length < 255 &&
  !/\.\./.test(address) &&
  /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/i.test(
    address,
  )

export function createMailer(config) {
  const { from, password } = config || {}
  assertInput(isAddress(from), '请先填写发件邮箱。')
  const domain = from.split('@')[1].toLowerCase()
  assertInput(
    Object.hasOwn(providers, domain),
    '暂不支持这个邮箱服务商，请使用 163、QQ、126、Gmail 等邮箱。',
  )
  assertInput(
    typeof password === 'string' && password.length > 0 && password.length < 512,
    '请填写 SMTP 授权码。',
  )
  const secure = !['outlook.com', 'hotmail.com', 'icloud.com'].includes(domain)
  return nodemailer.createTransport({
    host: providers[domain],
    port: secure ? 465 : 587,
    secure,
    requireTLS: true,
    auth: { user: from, pass: password },
    connectionTimeout: 12000,
    greetingTimeout: 12000,
    socketTimeout: 30000,
    disableFileAccess: true,
    disableUrlAccess: true,
  })
}
const badAddress = '服务器拒收此地址，请核实招聘邮箱。'
const badAuth = '邮箱验证失败，请确认已开启 SMTP，并使用邮箱授权码。'
const rejected = '邮件被发件服务器拒绝，请检查附件和发送限制。'
const unknown = '无法确认邮件状态，请检查网络和邮箱中的已发送记录，避免重复投递。'
const badSubject = '请检查邮件主题。'
const badBody = '请填写邮件正文，最多 8000 字。'
const badName = '请填写正确的署名。'
const knownRejections = new Set([badAddress, badAuth, rejected, badSubject, badBody, badName])

// A transport error may occur after DATA reached the server. Only local validation
// errors and definite SMTP refusals can safely use the ordinary retry path.
export function mailNeedsReview(e) {
  if (e instanceof InputError || e?.code === 'EAUTH' || e?.code === 'EENVELOPE') return false
  if (e?.code === 'EMESSAGE' && ['API', 'MAIL FROM'].includes(e.command)) return false
  if (['ETIMEDOUT', 'ECONNECTION', 'ECONNRESET', 'ESOCKET', 'EPIPE'].includes(e?.code)) return true
  return !/^[45]\d\d$/.test(String(e?.responseCode))
}

export function mailFailure(e) {
  return mailNeedsReview(e) ? { needsReview: true, reviewId: randomUUID() } : { needsReview: false }
}

export function restoreMailReview(rec) {
  if (rec.status === 'pending') {
    rec.status = 'failed'
    rec.note = '上次发送中断，请先检查发件箱再决定是否重试。'
  } else {
    if (rec.status !== 'failed' || !rec.email || rec.needsReview === false) return false
    if (rec.needsReview && typeof rec.reviewId === 'string' && rec.reviewId) return false
    // Older records had only translated notes. Keep known refusals retryable.
    if (!rec.needsReview && knownRejections.has(rec.note)) return false
  }
  rec.needsReview = true
  rec.reviewId = randomUUID()
  return true
}

// The answer is valid for exactly one uncertain attempt. A second failure gets
// a new ID, so an old tab cannot reuse an earlier "not sent" confirmation.
export function assertMailReview(prior, input) {
  const markSent = input.confirm === 'mail-already-sent'
  assertInput(!prior || prior.status === 'failed', '此岗位已投递或正在发送，请勿重复提交。')
  if (!prior?.needsReview) {
    assertInput(
      !markSent && input.reviewId === undefined && input.reviewedUnsent === undefined,
      '发件记录已变化，请刷新后核对。',
    )
    return false
  }
  assertInput(
    prior.id === input.id &&
      isAddress(prior.email) &&
      prior.email === input.recipient &&
      typeof prior.reviewId === 'string' &&
      prior.reviewId &&
      prior.reviewId === input.reviewId,
    '请先核对上次发件记录，确认收件人和发送结果。',
  )
  assertInput(
    markSent
      ? input.reviewedUnsent === undefined
      : input.confirm === 'send-with-resume' && input.reviewedUnsent === true,
    '请明确确认上次未发出后再重试。',
  )
  return markSent
}

export function describeError(e, verifying = false) {
  if (e instanceof InputError) return e.message
  if (e?.code === 'EAUTH' || e?.responseCode === 535) return badAuth
  if (verifying) return '验证失败，请检查网络和邮箱设置。未发送邮件。'
  if (e?.code === 'EENVELOPE') return badAddress
  return mailNeedsReview(e) ? unknown : rejected
}

export async function deliver({ mailer, from, displayName, job, resume, subject, body }) {
  assertInput(isAddress(job?.email), '这个岗位需到原网站申请。')
  assertInput(
    typeof subject === 'string' &&
      subject.trim() &&
      subject.length <= 400 &&
      !/[\r\n]/.test(subject),
    badSubject,
  )
  assertInput(typeof body === 'string' && body.trim() && body.length <= 8000, badBody)
  assertInput(
    typeof displayName === 'string' &&
      displayName.trim() &&
      !/[\r\n]/.test(displayName) &&
      displayName.length <= 50,
    badName,
  )
  const info = await mailer.sendMail({
    from: { name: displayName, address: from },
    to: [{ address: job.email }],
    subject,
    text: body,
    attachments: [{ filename: resume.filename, content: resume.data }],
    disableFileAccess: true,
    disableUrlAccess: true,
  })
  const matches = (x) => typeof x === 'string' && x.toLowerCase() === job.email.toLowerCase()
  if (!Array.isArray(info?.accepted) || !info.accepted.some(matches)) {
    if (Array.isArray(info?.rejected) && info.rejected.some(matches))
      throw new InputError(badAddress)
    throw new Error('发件服务器回执不完整，可能未接受该地址。请先核对发件记录。')
  }
  return true
}
