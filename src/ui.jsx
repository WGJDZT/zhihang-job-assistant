import React, { useEffect, useRef, useState } from 'react'
import { progressNames } from './boss-status'
import { channelLabel, portalKey } from '../shared/portals.mjs'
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

const csrfToken =
  (typeof document !== 'undefined' && document.querySelector('meta[name="zh-csrf"]')?.content) || ''
export async function api(path, data) {
  const file = data instanceof File
  const request = await fetch('/api/' + path, {
    method: data ? 'POST' : 'GET',
    credentials: 'same-origin',
    keepalive: path === 'boss/browser' && data?.action === 'finish',
    headers: {
      'x-zhihang': '1',
      ...(csrfToken ? { 'x-zhihang-token': csrfToken } : {}),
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
export function Metadata({ profile: p, checkEducation }) {
  const education = p.education && p.education + (p.graduated === false ? '在读' : '')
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
      {(education || checkEducation) && (
        <span title={p.educationSource ? '学历依据 · ' + p.educationSource : undefined}>
          {checkEducation ? (
            <button className="degree-link" onClick={checkEducation} aria-label="核对学历">
              <GraduationCap />
              {education || '学历待核对'}
              {education && <small>核对</small>}
            </button>
          ) : (
            <>
              <GraduationCap />
              {education}
            </>
          )}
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
          <Metadata profile={p} checkEducation={resume.educationOptions?.length ? open : null} />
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

export function Profile({ resume, close, upload, remove, changeDirection }) {
  const p = resume.profile
  const [ask, setAsk] = useState(false)
  const originalRole = p.roleSource === '手动指定' ? p.role : ''
  const originalEducation = p.selectedEducation || ''
  const [selectedRole, setSelectedRole] = useState(originalRole)
  const [selectedEducation, setSelectedEducation] = useState(originalEducation)
  const roleChanged = selectedRole !== originalRole
  const changed = roleChanged || selectedEducation !== originalEducation
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  async function updateProfile() {
    setSaving(true)
    setError('')
    try {
      await changeDirection(selectedRole, selectedEducation)
    } catch (e) {
      setError(e.message)
      setSaving(false)
    }
  }
  function setting(id, label, options, detected, source, value, change) {
    if (!options?.length) return null
    return (
      <div className="profile-field">
        <label htmlFor={id}>{label}</label>
        <small id={id + '-basis'}>{value ? '手动指定' : source || '自动识别'}</small>
        <select
          id={id}
          aria-describedby={id + '-basis'}
          value={value}
          disabled={saving}
          onChange={(e) => {
            change(e.target.value)
            setError('')
            setAsk(false)
          }}
        >
          <option value="">自动识别 · {detected || '暂未识别'}</option>
          {options.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </div>
    )
  }
  return (
    <Modal title="简历解析" close={close} locked={saving}>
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
        {(resume.roleOptions?.length > 0 || resume.educationOptions?.length > 0) && (
          <div className="role-setting">
            <div className="profile-fields">
              {setting(
                'job-direction',
                '推荐方向',
                resume.roleOptions,
                p.detectedRole,
                !originalRole && p.roleSource,
                selectedRole,
                setSelectedRole,
              )}
              {setting(
                'job-education',
                '学历',
                resume.educationOptions,
                p.detectedEducation,
                !originalEducation && p.educationSource,
                selectedEducation,
                setSelectedEducation,
              )}
            </div>
            <div className="profile-actions">
              <small>
                {roleChanged
                  ? '更新后会清空勾选并按新方向重新搜岗。'
                  : changed
                    ? '更新后会清空勾选并在本机重新评分。'
                    : '如识别有误，可手动调整。设置仅对当前简历生效，原文件不变。'}
              </small>
              <button className="secondary" onClick={updateProfile} disabled={saving || !changed}>
                {saving ? '更新中…' : '更新推荐'}
              </button>
            </div>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
          </div>
        )}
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
        <button
          className="text danger"
          disabled={saving}
          onClick={() => (ask ? remove() : setAsk(true))}
        >
          <Trash2 />
          {ask ? '确认移除' : '移除简历'}
        </button>
        <button className="primary" disabled={saving} onClick={upload}>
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
          简历仅保存在本机。识别到职位词后自动搜索各平台的公开岗位，无需安装扩展。确认投递前不会把简历发给招聘方。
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
  if (!failed && Object.hasOwn(logos, name) && logos[name]?.file)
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
  if (job.referenceOnly) return <span className="channel">仅供查看</span>
  if (record?.needsReview)
    return (
      <span className="channel review-mail">
        <TriangleAlert />
        核对发件
      </span>
    )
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
      {channelLabel(job)}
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
        {!!j.blockers?.length && (
          <div className="notice warn">
            <TriangleAlert />
            <span>门槛可能不符 · {j.blockers.join('、')}。请核对职位原文和简历信息。</span>
          </div>
        )}
        {!!j.cautions?.length && (
          <div className="notice">
            <Info />
            <span>{j.cautions.join('、')}。已保留此岗位，请结合原文判断。</span>
          </div>
        )}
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
          {j.referenceOnly
            ? '没有复制到职位详情链接。此条仅供查看和收藏，请到原站核实公司和岗位。'
            : boss
              ? '可在专用窗口登录后发起沟通。只有招聘方明确同意后，才会尝试发送已核对的附件。'
              : j.email
                ? '简历投递邮箱为 ' + j.email + '，请在发送前核对招聘原文。'
                : '需要在招聘原站完成申请。确认已提交后，可手动记入投递记录。'}
        </div>
      </div>
      <div className="modal-footer">
        <a className="secondary" href={j.url} target="_blank" rel="noreferrer">
          {j.referenceOnly ? '原站搜索' : '查看原文'}
          <ExternalLink />
        </a>
        {!j.referenceOnly && (
          <button disabled={!!done} className="primary" onClick={apply}>
            {done ? (
              <>
                <Check />
                {progressNames[record.status] || '已投递'}
              </>
            ) : j.email ? (
              <>
                <Send />
                {record?.needsReview ? '核对发件' : '投递简历'}
              </>
            ) : boss ? (
              <>
                <Send />
                BOSS 打招呼
              </>
            ) : (
              <>
                <Globe2 />
                {portalKey(j.source) ? '查看申请清单' : '官网申请'}
              </>
            )}
          </button>
        )}
      </div>
    </Modal>
  )
}
