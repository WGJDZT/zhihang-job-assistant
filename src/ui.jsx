import React, { useEffect, useRef, useState } from 'react'
import { progressNames, canCheck } from './boss-status'
import {
  Check,
  ChevronDown,
  X,
  Upload,
  BriefcaseBusiness,
  MapPin,
  GraduationCap,
  ExternalLink,
  Bookmark,
  ChevronRight,
  Mail,
  FileText,
  Send,
  Globe2,
  CheckCircle2,
  LoaderCircle,
  Trash2,
  FileUp,
  Info,
  SearchX,
  ShieldCheck,
  ArrowUpRight,
  TriangleAlert,
} from 'lucide-react'

export async function api(path, data) {
  const file = data instanceof File
  const request = await fetch('/api/' + path, {
    method: data ? 'POST' : 'GET',
    headers: {
      'x-zhihang': '1',
      ...(file
        ? { 'x-filename': encodeURIComponent(data.name) }
        : { 'Content-Type': 'application/json' }),
    },
    body: file ? data : data ? JSON.stringify(data) : undefined,
  })
  const result = await request.json()
  if (!request.ok) throw Error(result.error || '服务暂时不可用。')
  return result
}
export function Modal({ title, children, close, wide = false, locked = false }) {
  const ref = useRef()
  useEffect(() => {
    const elem = ref.current
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    elem.showModal()
    return () => {
      elem.close()
      document.body.style.overflow = overflow
    }
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={wide ? 'wide' : ''}
      onClick={(e) => {
        if (!locked && e.target === ref.current) close()
      }}
      onCancel={(e) => {
        e.preventDefault()
        if (!locked) close()
      }}
    >
      <div className="modal-inner">
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="icon" onClick={close} aria-label="关闭" disabled={locked}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
export function Picker({ label, icon: Icon, value, choices, change, active }) {
  return (
    <label className={'picker' + (active ? ' active' : '')}>
      <Icon />
      <span>{choices.find((v) => v[0] === value)?.[1] || value}</span>
      <ChevronDown className="angle" />
      <select value={value} onChange={(e) => change(e.target.value)} aria-label={label}>
        {choices.map(([id, title]) => (
          <option value={id} key={id}>
            {title}
          </option>
        ))}
      </select>
    </label>
  )
}
export function Checkbox({ checked, partial, change, label, disabled }) {
  return (
    <input
      aria-label={label}
      type="checkbox"
      disabled={disabled}
      checked={checked}
      onChange={(e) => change(e.target.checked)}
      ref={(e) => {
        if (e) e.indeterminate = !!partial
      }}
    />
  )
}
export function Empty({ title, detail, action, button, icon: Icon = SearchX }) {
  return (
    <div className="empty">
      <Icon size={39} />
      <h3>{title}</h3>
      <p>{detail}</p>
      {action && (
        <button className="secondary" onClick={action}>
          {button}
        </button>
      )}
    </div>
  )
}
export function Metadata({ profile: p }) {
  return (
    <div className="meta">
      {p.role && (
        <span>
          <BriefcaseBusiness />
          {p.role}
        </span>
      )}
      {p.city && (
        <span>
          <MapPin />
          {p.city}
        </span>
      )}
      {p.education && (
        <span>
          <GraduationCap />
          {p.education}
        </span>
      )}
    </div>
  )
}
export function Banner({ resume, open, upload }) {
  const p = resume?.profile
  return (
    <section className="banner">
      <div className="paper" aria-hidden="true">
        <i />
        <i />
        <i />
        <b>{resume?.filename.split('.').pop().toUpperCase() || 'CV'}</b>
      </div>
      {resume ? (
        <div className="summary">
          <div className="filename">
            <button onClick={open} title="查看简历解析结果">
              {resume.filename}
            </button>
            <span className="ok">
              <CheckCircle2 />
              已解析
            </span>
            <button className="replace" onClick={upload}>
              <Upload />
              更换简历
            </button>
          </div>
          <Metadata profile={p} />
          <div className="skills">
            {p.skills.slice(0, 5).map((k) => (
              <span key={k}>{k}</span>
            ))}
            <button className="allskills" onClick={open}>
              {p.skills.length > 5 ? '+' + (p.skills.length - 5) : '查看解析'}
              <ChevronRight />
            </button>
          </div>
        </div>
      ) : (
        <div className="summary">
          <h1>导入简历，匹配适合你的岗位</h1>
          <button className="primary" onClick={upload}>
            <Upload />
            导入简历
          </button>
        </div>
      )}
    </section>
  )
}

export function Profile({ resume, close, upload, remove }) {
  const p = resume.profile
  const [ask, setAsk] = useState(false)
  return (
    <Modal title="简历解析" close={close}>
      <div className="modal-body">
        <div className="attach">
          <FileText />
          <strong>{resume.filename}</strong>
          <small>{Math.ceil(resume.size / 1024)} KB</small>
        </div>
        {resume.warning && (
          <div className="notice warn">
            <TriangleAlert />
            {resume.warning}
          </div>
        )}
        <h3>{p.name || '未识别姓名'}</h3>
        <Metadata profile={p} />
        <p>
          {[p.school, p.major, p.graduationYear && p.graduationYear + ' 届']
            .filter(Boolean)
            .join(' · ')}
        </p>
        <h3>识别到的技能</h3>
        <div className="tags wrap">
          {p.skills.map((k) => (
            <span key={k}>{k}</span>
          ))}
          {!p.skills.length && '暂未识别到技能'}
        </div>
        <h3>BOSS 直聘推荐搜索词</h3>
        <p>
          {(resume.bossKeywords || p.keywords).join('、') || '请在列表上方输入职位关键词搜索。'}
        </p>
        <div className="notice">
          <ShieldCheck />
          简历在本机解析。搜索时仅向招聘网站查询岗位关键词和城市。投递时会附上完整原件。
        </div>
        {ask && (
          <div className="notice warn">
            确定移除当前简历？收藏和投递记录将保留，原文件不受影响。
          </div>
        )}
      </div>
      <div className="modal-footer">
        <button className="text danger" onClick={() => (ask ? remove() : setAsk(true))}>
          <Trash2 />
          {ask ? '确认移除' : '移除简历'}
        </button>
        <button className="primary" onClick={upload}>
          <Upload />
          更换简历
        </button>
      </div>
    </Modal>
  )
}
export function Import({ close, accept }) {
  const fileInput = useRef()
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [over, setOver] = useState(false)
  async function start(f) {
    if (!f || busy) return
    setError('')
    if (f.size > 10485760) return setError('请选择小于 10 MB 的文件。')
    if (!/\.(docx|pdf|txt)$/i.test(f.name)) return setError('仅支持 DOCX、PDF 和 TXT 文件。')
    setBusy(true)
    try {
      await accept(f)
    } catch (e) {
      setError(e.message)
      setBusy(false)
    }
  }
  return (
    <Modal title="导入简历" close={close} locked={busy}>
      <div className="modal-body">
        <button
          className={'dropzone' + (over ? ' over' : '')}
          disabled={busy}
          onClick={() => fileInput.current.click()}
          onDragOver={(e) => {
            e.preventDefault()
            setOver(true)
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault()
            setOver(false)
            start(e.dataTransfer.files[0])
          }}
        >
          {busy ? <LoaderCircle className="spin" size={36} /> : <FileUp size={36} />}
          <strong>{busy ? '正在解析简历…' : '点击选择简历，或将文件拖到这里'}</strong>
          <small>DOCX、文字版 PDF、TXT，最大 10 MB</small>
        </button>
        <input
          type="file"
          ref={fileInput}
          hidden
          accept=".pdf,.docx,.txt"
          onChange={(e) => {
            start(e.target.files[0])
            e.target.value = ''
          }}
        />
        {error && <p className="error">{error}</p>}
        <div className="notice">
          <ShieldCheck />
          简历仅保存在本机。解析后会自动搜索相关岗位，确认投递前不会把简历发给招聘方。
        </div>
      </div>
    </Modal>
  )
}

const colors = [
  ['#1665e8', '#e8f1ff'],
  ['#2b9677', '#dff8ee'],
  ['#ee5721', '#fff0e6'],
  ['#7752dc', '#f1eaff'],
  ['#0899ac', '#e0f8fc'],
  ['#dc4371', '#fff0f4'],
]
let logos = {}
try {
  const res = await fetch('/companies/sources.json')
  if (res.ok) logos = await res.json()
} catch {}
export function Company({ name }) {
  const [failed, setFailed] = useState(false)
  const short =
    name.replace(
      /^(?:北京市?|广东省?|深圳市?|广州市?|上海市?|浙江省?|成都(?:市)?|杭州(?:市)?|中国)/,
      '',
    ) || name
  const [color, background] = colors[short.charCodeAt(0) % colors.length]
  if (!failed && logos[name]?.file)
    return (
      <span className="company logo">
        <img alt="" src={'/companies/' + logos[name].file} onError={() => setFailed(true)} />
      </span>
    )
  return (
    <span className="company" aria-hidden="true" style={{ color, background }}>
      {/^[a-z]/i.test(short) ? short[0].toUpperCase() : short.slice(0, 2)}
    </span>
  )
}
export function Score({ job }) {
  return (
    <span
      className={'score' + (job.score < 65 ? ' fair' : job.score < 80 ? ' good' : '')}
      aria-label={'匹配度 ' + job.score + ' 分'}
    >
      <svg width="46" height="46" viewBox="0 0 48 48">
        <circle cx="24" cy="24" r="20.6" />
        <circle
          cx="24"
          cy="24"
          r="20.6"
          strokeDasharray={job.score * 1.2943 + ' 140'}
          strokeLinecap="round"
          transform="rotate(-90 24 24)"
        />
      </svg>
      <b>{job.score}</b>
    </span>
  )
}
export function Star({ active, toggle }) {
  return (
    <button
      className={'icon save' + (active ? ' saved' : '')}
      onClick={(e) => {
        e.stopPropagation()
        toggle()
      }}
      aria-pressed={active}
      title={active ? '取消收藏' : '收藏岗位'}
      aria-label={active ? '取消收藏' : '收藏岗位'}
    >
      <Bookmark fill={active ? 'currentColor' : 'none'} />
    </button>
  )
}
export function Channel({ job, record }) {
  if (record && record.status !== 'failed')
    return (
      <span className="channel done">
        <Check />
        {progressNames[record.status] || (record.status === 'pending' ? '发送中' : '已投递')}
      </span>
    )
  if (job.source === 'BOSS 直聘')
    return (
      <span className="channel boss">
        <ArrowUpRight />
        BOSS 直聘
      </span>
    )
  return job.email ? (
    <span className="channel mail">
      <Mail />
      邮箱直投
    </span>
  ) : (
    <span className="channel">
      <ArrowUpRight />
      官网申请
    </span>
  )
}
export function Tags({ job }) {
  const tags = job.matched.slice(0, 3)
  return (
    <div className="tags">
      {tags.length ? tags.map((m) => <span key={m}>{m}</span>) : <small>暂无相关标签</small>}
    </div>
  )
}
export function Detail({ job: j, record, close, apply, pinned, pin }) {
  const done = record && record.status !== 'failed'
  const boss = j.source === 'BOSS 直聘'
  return (
    <Modal title="岗位详情" close={close} wide>
      <div className="modal-body">
        <div className="job-line">
          <Company name={j.company} />
          <div>
            <h3>{j.title}</h3>
            <p>{j.company}</p>
          </div>
          <Star active={pinned} toggle={pin} />
        </div>
        <div className="facts">
          <b className="salary">{j.salary}</b>
          {[j.city, j.type, j.experience, j.education]
            .filter((v) => v && v !== '未注明')
            .map((v) => (
              <span key={v}>{v}</span>
            ))}
        </div>
        <div className="analysis">
          <div className="scoreblock">
            <Score job={j} />
            <b>匹配度</b>
          </div>
          <div className="segments">
            {j.breakdown.map((s) => (
              <div key={s.label}>
                <span>{s.label}</span>
                <b>
                  {s.value}
                  <small> / {s.max}</small>
                </b>
                <i>
                  <em style={{ width: (s.value * 100) / s.max + '%' }} />
                </i>
              </div>
            ))}
          </div>
        </div>
        <ul className="reasons">
          {j.reasons.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ul>
        <h3>{boss && j.listUrl ? '公开职位摘要' : '职位描述'}</h3>
        <p className="description">{j.description || '更多详情请查看招聘原文。'}</p>
        <p className="source">
          <a target="_blank" rel="noreferrer" href={j.url}>
            {j.source}
            <ExternalLink />
          </a>
          {j.listUrl && (
            <a href={j.listUrl} target="_blank" rel="noreferrer">
              来源列表
              <ExternalLink />
            </a>
          )}
          {j.publishedAt && <span>发布于 {j.publishedAt}</span>}
          {j.verifiedAt && <span>核对于 {j.verifiedAt}</span>}
          {j.deadline && <span>截止 {j.deadline}</span>}
        </p>
        <div className="notice">
          <Info />
          {boss
            ? '可在专用窗口登录后发起沟通。只有招聘方明确同意后，才会尝试发送已核对的附件。'
            : j.email
              ? '简历投递邮箱为 ' + j.email + '，请在发送前核对招聘原文。'
              : '需要在招聘原站完成申请。确认已提交后，可手动记入投递记录。'}
        </div>
      </div>
      <div className="modal-footer">
        <a className="secondary" href={j.url} target="_blank" rel="noreferrer">
          查看原文
          <ExternalLink />
        </a>
        <button disabled={!!done} className="primary" onClick={apply}>
          {done ? (
            <>
              <Check />
              {progressNames[record.status] || '已投递'}
            </>
          ) : j.email ? (
            <>
              <Send />
              投递简历
            </>
          ) : boss ? (
            <>
              <Send />
              BOSS 打招呼
            </>
          ) : (
            <>
              <Globe2 />
              官网申请
            </>
          )}
        </button>
      </div>
    </Modal>
  )
}
export function History({ records, retry, back, checkResumes }) {
  const pending = records.filter(canCheck)
  return (
    <>
      <div className="sectionbar">
        <h2>
          投递记录 <small>{records.length}</small>
        </h2>
        {!!pending.length && (
          <button className="secondary" onClick={() => checkResumes(pending)}>
            检查同意并发附件（{pending.length}）
          </button>
        )}
      </div>
      <div className="panel">
        {!records.length ? (
          <Empty
            title="还没有投递记录"
            detail="邮件发送结果和你确认过的官网申请会保存在这里。"
            action={back}
            button="查看推荐岗位"
            icon={Send}
          />
        ) : (
          records.map((r) => (
            <div key={r.id} className="history-line">
              <Company name={r.company} />
              <div>
                <a href={r.url} rel="noreferrer" target="_blank">
                  {r.title}
                  <ExternalLink />
                </a>
                <p>
                  {r.company} · {r.filename}
                </p>
                {r.note && (
                  <small className={/failed|review/i.test(r.status) ? 'error' : ''}>{r.note}</small>
                )}
              </div>
              <div className="history-time">
                <span>{r.email || r.source || '官网申请'}</span>
                <p>{new Date(r.at).toLocaleString('zh-CN', { hour12: false })}</p>
              </div>
              <span className={'status ' + r.status}>
                {
                  {
                    ...progressNames,
                    manual: '手动确认',
                    pending: '发送中',
                    sent: '邮件已发送',
                    failed: '发送未确认',
                  }[r.status]
                }
              </span>
              {canCheck(r) && (
                <button className="text" onClick={() => checkResumes([r])}>
                  核对附件
                </button>
              )}
              {r.status === 'failed' && (
                <button className="text" onClick={() => retry(r)}>
                  重试
                </button>
              )}
            </div>
          ))
        )}
      </div>
      {records.length > 0 && (
        <p className="fine">
          邮件已发送表示发件服务器已接收邮件，招聘方是否收到或阅读请以实际回复为准。
        </p>
      )}
    </>
  )
}
