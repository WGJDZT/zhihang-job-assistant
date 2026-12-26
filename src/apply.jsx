import React, { useRef, useState } from 'react'
import {
  ArrowUpRight,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileText,
  Globe2,
  LoaderCircle,
  Mail,
  Send,
  ShieldCheck,
  TriangleAlert,
  X,
  MessageCircle,
  RefreshCw,
} from 'lucide-react'
import { Modal, api } from './ui'
import { isBoss } from './boss'
import { historyTime } from './history-utils'
import './mail-review.css'

const defaultBody =
  '您好！\n\n我想应聘贵公司的「{title}」岗位。附件是我的个人简历，期待有机会与您进一步交流。\n\n感谢您的时间，祝工作顺利！\n{name}'
export const emptyMail = { from: '', password: '', displayName: '', body: defaultBody }
const replace = (str, job, name) =>
  str.replace(/\{(company|title|city|name)\}/g, (_, key) => (key === 'name' ? name : job[key]))
function draft(job, mail) {
  return {
    subject: replace(job.subjectTemplate || '应聘 {title} - {name}', job, mail.displayName),
    body: replace(mail.body, job, mail.displayName),
  }
}
export function Settings({ close, mail, save, resume }) {
  const [form, setForm] = useState({
    ...mail,
    displayName: mail.displayName || resume?.profile.name || '',
  })
  const [error, setError] = useState(''),
    [wait, setWait] = useState(false)
  const field = (key) => ({
    value: form[key],
    onChange: (e) => setForm({ ...form, [key]: e.target.value }),
  })
  async function verify() {
    const clean = {
      ...form,
      from: form.from.trim(),
      password: form.password.trim(),
      displayName: form.displayName.trim(),
    }
    if (!clean.displayName || !clean.body.trim()) return setError('请填写发件人姓名和邮件正文。')
    setWait(true)
    setError('')
    try {
      await api('verify', { from: clean.from, password: clean.password })
      save(clean)
    } catch (e) {
      setError(e.message)
    } finally {
      setWait(false)
    }
  }
  return (
    <Modal title="投递设置" close={close} locked={wait}>
      <div className="modal-body form">
        <div className="notice top">
          <ShieldCheck />
          授权码仅供当前网页使用，刷新后需重新填写。验证只连接发件服务器，不会发送邮件。
        </div>
        <label>
          发件人姓名
          <input {...field('displayName')} placeholder="在邮件中使用的姓名" maxLength={50} />
        </label>
        <label>
          发件邮箱
          <input
            {...field('from')}
            placeholder="例如 name@163.com"
            type="email"
            autoComplete="off"
          />
        </label>
        <label>
          SMTP 授权码
          <input
            {...field('password')}
            placeholder="请使用授权码，勿填邮箱登录密码"
            type="password"
            autoComplete="new-password"
          />
        </label>
        <details>
          <summary>如何获取授权码？</summary>
          <p>
            登录 163、QQ 或 126 网页邮箱，在“设置”中找到 POP3 / SMTP 或账户安全，开启 SMTP
            服务并生成授权码。Gmail 可使用应用专用密码。请在本页填写，不要在聊天中发送。
          </p>
        </details>
        <label>
          邮件正文模板
          <textarea {...field('body')} maxLength={6000} rows={6} />
        </label>
        <small>
          可用变量为 {'{title}、{company}、{city}、{name}'}。每个岗位会生成一封独立邮件。
        </small>
        {error && (
          <div className="error" role="alert">
            {error}
          </div>
        )}
      </div>
      <div className="modal-footer">
        {mail.from ? (
          <button disabled={wait} className="text danger" onClick={() => save(emptyMail)}>
            清除设置
          </button>
        ) : (
          <button className="secondary" disabled={wait} onClick={close}>
            取消
          </button>
        )}
        <button className="primary" disabled={wait} onClick={verify}>
          {wait ? <LoaderCircle className="spin" /> : <Check />}
          {wait ? '正在验证…' : '验证并保存'}
        </button>
      </div>
    </Modal>
  )
}

function BossItem({ job, profile, submitted, busy, manual, remove }) {
  const skills = job.matched
    .filter((e) => !e.startsWith('CET-'))
    .slice(0, 3)
    .join('、')
  const role = profile.role ? '我的求职方向是' + profile.role + '。' : ''
  const greeting =
    '您好！我想应聘' +
    job.company +
    '的' +
    job.title +
    '岗位。' +
    (skills ? '我对岗位中涉及的' + skills + '比较熟悉，想进一步了解团队目前的业务需求。' : role) +
    '方便发您一份简历，进一步沟通吗？'
  const [text, setText] = useState(greeting),
    [copy, setCopy] = useState('')
  async function copyText() {
    try {
      await navigator.clipboard.writeText(text)
      setCopy('已复制，请在 BOSS 直聘粘贴并发送')
    } catch {
      setCopy('未能访问剪贴板，请手动复制上面的文字')
    }
  }
  return (
    <div className="target boss-card">
      <div className="target-line">
        <div>
          <strong>{job.title}</strong>
          <p>
            {job.company} · {job.city} · {job.score} 分
          </p>
        </div>
        {submitted ? (
          <span className="done">
            <Check />
            已记录
          </span>
        ) : (
          remove(job)
        )}
      </div>
      {!submitted && (
        <>
          <textarea
            aria-label="开场白"
            value={text}
            onChange={(e) => {
              setText(e.target.value)
              setCopy('')
            }}
            maxLength={500}
            rows={3}
          />
          <div className="boss-actions">
            <button className="text" disabled={busy} onClick={() => manual(job)}>
              我已投递
            </button>
            <button className="secondary" onClick={copyText} disabled={!text.trim()}>
              <Copy />
              复制
            </button>
            <a
              className="primary"
              href={job.url}
              target="_blank"
              rel="noreferrer"
              onClick={text.trim() ? copyText : undefined}
            >
              {text.trim() ? '复制并打开职位' : '打开职位'}
              <ExternalLink />
            </a>
          </div>
          {copy && <p role="status">{copy}</p>}
        </>
      )}
    </div>
  )
}

function MailReview({ record, only, busy, checked, change, markSent, focusRef }) {
  return (
    <div className="mail-review" ref={focusRef} tabIndex={-1}>
      <strong>
        <TriangleAlert /> 上次发送结果待核对
      </strong>
      <p>
        {historyTime(record.at)} · {record.email} · {record.filename}
      </p>
      <p>请核对上次使用的邮箱。部分邮箱不会保存 SMTP 发件副本，找不到记录时请先向服务商确认。</p>
      {only && <p>岗位、收件人或简历已变动，本次仅可更新发件记录。</p>}
      <div>
        <button className="secondary mini" onClick={markSent} disabled={busy || checked}>
          <Check /> 已发出，仅更新记录
        </button>
        {!only && (
          <label>
            <input
              type="checkbox"
              checked={checked}
              onChange={(e) => change(e.target.checked)}
              disabled={busy}
            />
            已核实未发出，允许重试
          </label>
        )}
      </div>
    </div>
  )
}

export function Batch({ jobs, resume, close, mail, configure, onRecord, records, automate }) {
  const [items, setItems] = useState(jobs)
  const [busy, setBusy] = useState(''),
    [error, setError] = useState(''),
    [finished, setFinished] = useState(false)
  const [checked, setChecked] = useState(false)
  const [reviewed, setReviewed] = useState({})
  const [syncId, setSyncId] = useState('')
  const reviewRef = useRef(null)
  const sent = (j) =>
    Object.hasOwn(records, j.id) &&
    records[j.id] &&
    !['pending', 'failed'].includes(records[j.id].status)
  const review = (j) => records[j.id]?.needsReview && records[j.id].status === 'failed'
  const reviewOnly = (j) =>
    !resume || j.reviewOnly || (review(j) && records[j.id].email !== j.email)
  const reviewedUnsent = (j) =>
    !!records[j.id]?.reviewId && reviewed[j.id] === records[j.id].reviewId && !reviewOnly(j)
  const direct = items.filter((j) => j.email),
    web = items.filter((j) => !j.email && !isBoss(j)),
    boss = items.filter(isBoss)
  const waiting = syncId || direct.find((j) => records[j.id]?.status === 'pending')?.id
  const pending = direct.filter((j) => !sent(j) && !reviewOnly(j))
  const unresolved = direct.filter((j) => review(j) && !reviewedUnsent(j))
  const duplicated = new Set(pending.map((j) => j.email.toLowerCase())).size < pending.length
  const configured = !!mail.from
  const [edits, setEdits] = useState({})
  const messages = (j) => edits[j.id] || draft(j, mail)
  // An HTTP failure can hide a completed SMTP request. Reconcile using a read
  // before offering another send, and never continue the batch automatically.
  async function syncRecord(id, cause) {
    setBusy(id)
    setSyncId(id)
    try {
      const state = await api('state')
      const rec = state.records.find((r) => r.id === id)
      if (rec?.status === 'pending') return setError('上一封邮件仍在处理中，请稍后同步发送结果。')
      setSyncId('')
      if (rec) onRecord(rec)
      if (rec?.status === 'sent') {
        setError('记录已更新，这封邮件已发送。其余邮件需再次确认后发送。')
      } else {
        const reason =
          cause instanceof TypeError || cause instanceof SyntaxError ? '' : cause?.message
        setError(reason || rec?.note || '未找到发件记录，请核对邮箱后再继续。')
      }
    } catch {
      setError('与本机服务断开，已暂停发送。恢复连接后请同步发送结果。')
    } finally {
      setBusy('')
    }
  }
  async function markSent(rec) {
    setBusy(rec.id)
    setError('')
    try {
      const result = await api('apply', {
        id: rec.id,
        recipient: rec.email,
        reviewId: rec.reviewId,
        confirm: 'mail-already-sent',
      })
      if (result?.id !== rec.id || result.status !== 'sent') return await syncRecord(rec.id)
      onRecord(result)
    } catch (e) {
      await syncRecord(rec.id, e)
    } finally {
      setBusy('')
    }
  }
  async function apply() {
    if (waiting) return syncRecord(waiting)
    if (unresolved.length) {
      reviewRef.current?.focus()
      return setError('请核对上次发件结果，也可移出待核对的岗位后继续。')
    }
    if (!configured) return configure()
    if (!checked && (resume.warning || duplicated))
      return setError('请先核对附件和收件人，再勾选确认。')
    setError('')
    let currentId
    try {
      for (const j of pending) {
        currentId = j.id
        setBusy(j.id)
        const result = await api('apply', {
          version: resume.version,
          id: j.id,
          recipient: j.email,
          mail: { from: mail.from, password: mail.password },
          displayName: mail.displayName,
          ...messages(j),
          confirm: 'send-with-resume',
          ...(review(j) && { reviewId: records[j.id].reviewId, reviewedUnsent: true }),
        })
        if (result?.id !== j.id || !['sent', 'failed'].includes(result.status)) {
          return await syncRecord(j.id)
        }
        onRecord(result)
        if (result.status === 'failed') {
          setError('已暂停后续发送。' + result.note)
          return
        }
      }
      setFinished(true)
    } catch (e) {
      await syncRecord(currentId, e)
    } finally {
      setBusy('')
    }
  }
  async function manual(j) {
    setBusy(j.id)
    setError('')
    try {
      onRecord(
        await api('apply', { version: resume.version, id: j.id, confirm: 'submitted-on-site' }),
      )
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy('')
    }
  }
  const remove = (j) => (
    <button
      disabled={!!busy}
      className="icon tiny"
      title="移出本次投递"
      aria-label="移出本次投递"
      onClick={() => {
        setItems(items.filter((t) => t.id !== j.id))
        setChecked(false)
        setError('')
      }}
    >
      <X />
    </button>
  )
  return (
    <Modal
      title={
        !resume || items.some((j) => j.reviewOnly)
          ? '核对发件记录'
          : finished
            ? '投递结果'
            : boss.length && !direct.length && !web.length
              ? 'BOSS 直聘投递清单'
              : web.length && !boss.length && !direct.length
                ? '原站申请清单'
                : '确认投递'
      }
      close={close}
      locked={!!busy}
      wide
    >
      <div className="modal-body batch">
        {resume && !items.every((j) => reviewOnly(j)) && (
          <div className="attach">
            <FileText />
            <strong>{resume.filename}</strong>
            <small>已选 {items.length} 个岗位</small>
          </div>
        )}
        {finished && (
          <div className="notice success">
            <CheckCircle2 />
            已确认发送 {direct.filter(sent).length} 封邮件。
            {web.length + boss.length ? '其他岗位仍需在原站提交。' : ''}
          </div>
        )}
        {!!pending.length && (
          <>
            {resume.warning && (
              <div className="notice warn">
                <TriangleAlert />
                {resume.warning}
              </div>
            )}
            {duplicated && (
              <div className="notice warn">
                <TriangleAlert />
                有多个岗位共用同一招聘邮箱。每个岗位会各发送一封邮件，可移除不需要的岗位。
              </div>
            )}
            <div className="configrow">
              <span>
                {configured ? '发件邮箱 ' + mail.from : '连接发件邮箱后，可一次发送所选简历。'}
              </span>
              <button className="text" disabled={!!busy} onClick={configure}>
                {configured ? '更换邮箱' : '设置邮箱'}
                <ArrowUpRight />
              </button>
            </div>
          </>
        )}
        {!!direct.length && (
          <>
            <h3>
              <Mail />
              邮箱直投 <small>{direct.length}</small>
            </h3>
            {direct.map((j) => (
              <div className="target" key={j.id}>
                <div className="target-line">
                  <div>
                    <strong>{j.title}</strong>
                    <p>
                      {j.company} · {j.email}
                    </p>
                  </div>
                  <a href={j.url} rel="noreferrer" target="_blank" className="text">
                    原文
                    <ExternalLink />
                  </a>
                  {sent(j) ? (
                    <span className="done">
                      <Check />
                      已发送
                    </span>
                  ) : busy === j.id ? (
                    <LoaderCircle className="spin" />
                  ) : waiting === j.id ? (
                    <span>等待回执</span>
                  ) : (
                    remove(j)
                  )}
                </div>
                {review(j) && (
                  <MailReview
                    record={records[j.id]}
                    only={reviewOnly(j)}
                    busy={!!busy || !!waiting}
                    checked={reviewedUnsent(j)}
                    change={(value) => {
                      setReviewed({ ...reviewed, [j.id]: value ? records[j.id].reviewId : null })
                      setError('')
                    }}
                    markSent={() => markSent(records[j.id])}
                    focusRef={unresolved[0]?.id === j.id ? reviewRef : null}
                  />
                )}
                {configured && !sent(j) && !reviewOnly(j) && (
                  <details>
                    <summary>预览或修改邮件</summary>
                    <div className="form">
                      <label>
                        邮件主题
                        <input
                          maxLength={400}
                          disabled={!!busy}
                          value={messages(j).subject}
                          onChange={(e) =>
                            setEdits({
                              ...edits,
                              [j.id]: { ...messages(j), subject: e.target.value },
                            })
                          }
                        />
                      </label>
                      <label>
                        邮件正文
                        <textarea
                          rows={5}
                          disabled={!!busy}
                          maxLength={8000}
                          value={messages(j).body}
                          onChange={(e) =>
                            setEdits({ ...edits, [j.id]: { ...messages(j), body: e.target.value } })
                          }
                        />
                      </label>
                    </div>
                  </details>
                )}
              </div>
            ))}
          </>
        )}
        {!!boss.length && (
          <>
            <h3>
              <MessageCircle />
              BOSS 直聘{' '}
              <small>
                已确认 {boss.filter(sent).length} / {boss.length}
              </small>
            </h3>
            {automate && (
              <button
                className="secondary"
                disabled={!!busy}
                onClick={() => automate(boss.filter((j) => !sent(j)))}
              >
                单独处理 BOSS 岗位，批量打招呼
              </button>
            )}
            <p>
              下方开场白供手动沟通使用。打开职位后，请在 BOSS
              直聘发起沟通并发送简历，完成后再点“我已投递”。
            </p>
            {resume.warning && !direct.length && (
              <div className="notice warn">
                <TriangleAlert />
                {resume.warning}
              </div>
            )}
            {boss.map((j) => (
              <BossItem
                key={j.id}
                job={j}
                profile={resume.profile}
                submitted={sent(j)}
                busy={!!busy}
                manual={manual}
                remove={remove}
              />
            ))}
          </>
        )}
        {!!web.length && (
          <>
            <h3>
              <Globe2 />
              原站申请 <small>{web.length}</small>
            </h3>
            <p>以下岗位需要你在原站提交。完成后点“我已提交”记入投递记录。</p>
            {web.map((j) => (
              <div className="target target-line" key={j.id}>
                <div>
                  <strong>{j.title}</strong>
                  <p>
                    {j.company} · {j.city}
                    {j.source && ' · ' + j.source}
                  </p>
                </div>
                <a className="text" href={j.url} rel="noreferrer" target="_blank">
                  去申请
                  <ExternalLink />
                </a>
                {sent(j) ? (
                  <span className="done">
                    <Check />
                    已记录
                  </span>
                ) : (
                  <>
                    <button disabled={!!busy} className="secondary mini" onClick={() => manual(j)}>
                      我已提交
                    </button>
                    {remove(j)}
                  </>
                )}
              </div>
            ))}
          </>
        )}
        {!items.length && <p>本次投递列表已清空。</p>}
      </div>
      <div className="batch-footer">
        {configured && pending.length > 0 && (resume.warning || duplicated) && (
          <label>
            <input
              type="checkbox"
              checked={checked}
              onChange={(e) => setChecked(e.target.checked)}
              disabled={!!busy}
            />
            我已核对简历原件和收件人
          </label>
        )}
        {error && (
          <div className="error" role="alert">
            {error}
          </div>
        )}
        <div className="modal-footer">
          <button className="secondary" onClick={close} disabled={!!busy}>
            {pending.length ? '返回' : items.some((j) => !sent(j)) ? '返回列表' : '完成'}
          </button>
          {(waiting || pending.length > 0) && (
            <button disabled={!!busy} className="primary" onClick={apply}>
              {busy ? (
                <LoaderCircle className="spin" />
              ) : waiting ? (
                <RefreshCw />
              ) : unresolved.length ? (
                <ShieldCheck />
              ) : (
                <Send />
              )}
              {busy
                ? '正在处理…'
                : waiting
                  ? '同步发送结果'
                  : unresolved.length
                    ? '核对发件记录（' + unresolved.length + '）'
                    : configured
                      ? '确认发送 ' + pending.length + ' 封邮件'
                      : '设置发件邮箱'}
            </button>
          )}
        </div>
      </div>
    </Modal>
  )
}
