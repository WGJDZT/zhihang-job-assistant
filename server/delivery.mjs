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
  /^[\w.!#$%&'*+/=?^_\x60{|}~-]+@[\da-z.-]+\.[a-z]{2,}$/i.test(address) &&
  address.length < 255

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
export function describeError(e) {
  if (e instanceof InputError) return e.message
  if (e.code === 'EAUTH' || e.responseCode === 535)
    return '邮箱验证失败，请确认已开启 SMTP，并使用邮箱授权码。'
  if (e.code === 'EENVELOPE') return '服务器拒收此地址，请核实招聘邮箱。'
  if (e.code === 'EMESSAGE') return '邮件被发件服务器拒绝，请检查附件和发送限制。'
  return '无法确认邮件状态，请检查网络和邮箱中的已发送记录，避免重复投递。'
}

export async function deliver({ mailer, from, displayName, job, resume, subject, body }) {
  assertInput(isAddress(job?.email), '这个岗位需到原网站申请。')
  assertInput(
    typeof subject === 'string' && subject.trim() && subject.length <= 400 && !/[\r\n]/.test(subject),
    '请检查邮件主题。',
  )
  assertInput(
    typeof body === 'string' && body.trim() && body.length <= 8000,
    '请填写邮件正文，最多 8000 字。',
  )
  assertInput(
    typeof displayName === 'string' &&
      displayName.trim() &&
      !/[\r\n]/.test(displayName) &&
      displayName.length <= 50,
    '请填写正确的署名。',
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
  assertInput(
    info.accepted?.some((x) => x.toLowerCase() === job.email.toLowerCase()),
    '邮件服务器未接受该地址，请核对后重试。',
  )
  return true
}
