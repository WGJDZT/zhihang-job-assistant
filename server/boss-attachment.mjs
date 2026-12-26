const review = (note) => ({ status: 'review', note })
const uncertain = () => review('未确认本次附件已送达。请在 BOSS 聊天中核对，切勿重复发送。')
const notes = {
  identity: '没有核对到唯一的当前聊天、职位和公司，请在 BOSS 中确认。',
  waiting: '未发现招聘方明确索要或同意接收简历的消息，未发送附件。',
  duplicate: '聊天中已有简历记录或待确认的请求，请先核对发送状态。',
  picker: '请在本次聊天中打开附件简历选择框，再检查。不会点击可能直接发送的“同意”或“发简历”。',
  file: '请选择 BOSS 中唯一一份与本地简历文件名完全相同的附件，再检查。',
  sent: 'BOSS 显示附件简历已发送。',
  existing: '当前聊天中同名附件已送达，未重复发送。',
}

// Runs in the page. Return only decision codes or a single, fully checked
// control. Never transfer conversation text, filenames or the inbox to Node.
function inspect({ title, company, code, filename, after, action }) {
  const visible = (el) =>
    el.getClientRects().length > 0 &&
    el.checkVisibility({
      opacityProperty: true,
      visibilityProperty: true,
    }) &&
    !el.closest('[aria-hidden="true"], [hidden]')
  const shown = (node, selector) => Array.from(node.querySelectorAll(selector)).filter(visible)
  const label = (el) => el.innerText.trim()
  const compact = (text) => text.replace(/\s/g, '').toLowerCase()
  const exact = (actual, expected) => compact(actual) === compact(expected)
  const clickable = (el) => {
    if (getComputedStyle(el).pointerEvents === 'none') return false
    const rect = el.getBoundingClientRect()
    const x = rect.x + rect.width / 2
    const y = rect.y + rect.height / 2
    if (x >= 0 && y >= 0 && x < innerWidth && y < innerHeight) {
      return el.contains(document.elementFromPoint(x, y))
    }
    return true
  }
  const allowed = (kind, element) =>
    !clickable(element) ? (kind === 'open' ? 'picker' : 'file') : action === kind ? element : kind
  const chats = shown(document, '.chat-conversation')
  if (chats.length !== 1) return 'identity'
  const chat = chats[0]
  const logs = shown(chat, '.message-content, [role="log"]')
  if (logs.length !== 1) return 'identity'
  const log = logs[0]
  const header = (selector) =>
    shown(chat, selector).filter(
      (node) =>
        !log.contains(node) &&
        !node.closest('.message-controls, .choose-resume-dialog, [role="dialog"], .chat-list'),
    )
  const companies = header(
    '.company-name, .company-text, .boss-company, .chat-header .company, .company-info .name',
  )
  const positions = header('.job-name, .job-title, .position-name, .position-title')
  const links = header('a[href*="/job_detail/"]')
  if (!positions.length) positions.push(...links)
  if (
    !companies.length ||
    !companies.every((el) => exact(label(el), company)) ||
    !positions.length ||
    !positions.every((el) => exact(label(el), title))
  )
    return 'identity'
  if (
    !links.length ||
    links.some(
      (a) =>
        !/^https:\/\/(?:(?:www|m)\.)?zhipin\.com$/.test(a.origin) ||
        a.pathname !== '/job_detail/' + code + '.html',
    )
  )
    return 'identity'

  // Inspect only a small tail of the active pane. Do not infer consent from
  // the existence of a reply, an enabled button or our own outgoing text.
  const rows = log.querySelectorAll('.message-item, .chat-message')
  const recent = Array.from(rows)
    .slice(-12)
    .filter(
      (row) => visible(row) && !row.querySelector('.message-item, .chat-message') && log.contains(row),
    )
    .slice(-8)
  const mine = '.item-myself, .message-self, .msg-self, .message-mine, .from-me, .outgoing'
  const theirs = '.item-friend, .message-other, .message-receive, .from-other, .incoming'
  const system = '.item-system, .message-system, .system-card, .system-msg'
  const has = (row, selector) => !!row.closest(selector) || shown(row, selector).length > 0
  const failed = /失败|未送达|发送中|请求|待确认|已撤回|已取消|未发送/
  const receipt =
    /^(?:您的?)?(?:附件)?简历(?:发送成功|已成功发送|已发送(?:给(?:对方|BOSS))?|已送达)[!！。]?$/i
  const toast = shown(document, '[role="status"], .toast-success, .message-success, .dialog-tip, .toast')
    .filter((el) => !log.contains(el))
    .some((el) => receipt.test(label(el)))
  let previous = false
  for (const row of recent) {
    if (has(row, mine) && !has(row, theirs)) {
      const cards = shown(row, '.resume-card, .attachment-card, .file-card')
      if (shown(row, '.resume-name, .file-name').length) previous = true
      for (const card of cards) {
        const names = shown(card, '.resume-name, .file-name')
        const proof = shown(row, 'span, .status, .message-status, .read-status').some((el) =>
          /^(?:已送达|已读|发送成功|已发送给(?:对方|BOSS))$/i.test(label(el)),
        )
        if (
          cards.length === 1 &&
          names.length === 1 &&
          label(names[0]) === filename &&
          proof &&
          !failed.test(label(row))
        )
          return after ? 'sent' : 'existing'
        previous = true
      }
    }
    if (has(row, system) || has(row, mine)) {
      if (
        receipt.test(label(row)) ||
        /简历.{0,15}(?:已发送|发送成功|已送达|请求已发|等待对方)/.test(label(row))
      )
        previous = true
    }
  }
  if (after) {
    const last = recent.at(-1)
    if (last && /请求已发送|等待对方|发送失败|未送达|已撤回/.test(label(last))) return 'duplicate'
    return toast || (last && has(last, system) && receipt.test(label(last))) ? 'sent' : 'pending'
  }
  if (toast || previous) return 'duplicate'
  const latest = recent.at(-1)
  if (!latest || has(latest, mine)) return 'waiting'
  const text = compact(label(latest)).replace(/[，,。!！?？~～]/g, '')
  const request =
    /^(?:您好|你好)?(?:请|麻烦|能否|可以|方便)?(?:您|你)?(?:发|发送|发来|提供|投递)(?:一份|一下|个|份|下)?(?:您|你)?(?:的)?(?:附件)?简历(?:给我|过来)?(?:看一下|看看|看下)?(?:吗|吧|么)?$/
  const card = /^我想要一份(?:您的|你的)?附件简历(?:到我的邮箱)?(?:您是否同意)?(?:拒绝同意)?$/
  const approval = /^(?:对方|招聘方|boss)已同意接收(?:您的|你的)?(?:附件)?简历$/
  if (
    !(has(latest, theirs) && (request.test(text) || card.test(text))) &&
    !(has(latest, system) && !has(latest, theirs) && approval.test(text))
  )
    return 'waiting'

  // Some site versions send the default file as soon as “同意” is clicked.
  // Never use those controls. Open only an explicit, non-sending picker.
  const dialogs = shown(document, '.choose-resume-dialog, [role="dialog"], dialog[open]').filter(
    (el) => !shown(el, '.choose-resume-dialog, [role="dialog"], dialog[open]').length,
  )
  if (!dialogs.length) {
    const open = shown(chat, '.message-controls button, .message-controls [role="button"]').filter(
      (el) => /^选择(?:附件)?简历$/.test(label(el)) && !el.matches(':disabled, [aria-disabled="true"]'),
    )
    return open.length === 1 ? allowed('open', open[0]) : 'picker'
  }
  if (dialogs.length !== 1) return 'picker'
  const dialog = dialogs[0]
  if (
    shown(dialog, '.company-name, .company-text').some((el) => !exact(label(el), company)) ||
    shown(dialog, '.job-name, .job-title').some((el) => !exact(label(el), title))
  )
    return 'identity'
  if (!/(?:选择|发送|投递).{0,8}(?:附件)?简历/.test(label(dialog))) return 'picker'
  if (/征求|请求|申请|索要|同意|授权|上传后发送|等待对方|交换联系方式/.test(label(dialog)))
    return 'picker'
  const confirm = shown(dialog, 'button, [role="button"], .btn-confirm').filter((el) =>
    /^(?:确定|确认|发送|确认发送|发送附件简历)$/.test(label(el)),
  )
  if (confirm.length !== 1) return 'picker'
  const options = shown(dialog, '.list-item, .resume-item, [role="option"]')
  const names = options.map((option) => shown(option, '.resume-name, .file-name'))
  if (names.some((list) => list.length !== 1 || !label(list[0]) || /…|\.\.\./.test(label(list[0]))))
    return 'file'
  const matches = options.filter((_, i) => label(names[i][0]) === filename)
  if (matches.length !== 1 || names.length !== shown(dialog, '.resume-name, .file-name').length)
    return 'file'
  const option = matches[0]
  const mark = '[aria-checked="true"], [aria-selected="true"], input[type="radio"]:checked'
  const selected = options.filter(
    (item) => item.matches('.active, .selected, .checked,' + mark) || item.querySelector(mark),
  )
  if (selected.length > 1 || option.matches('.disabled, [aria-disabled="true"]')) return 'file'
  if (selected[0] !== option) {
    const radios = shown(option, 'input[type="radio"]:enabled, [role="radio"][aria-checked="false"]')
    return radios.length === 1 ? allowed('select', radios[0]) : 'file'
  }
  if (
    option.matches('[aria-checked="false"], [aria-selected="false"]') ||
    option.querySelector('input[type="radio"]:not(:checked), [role="radio"][aria-checked="false"]')
  )
    return 'file'
  const submit = confirm[0]
  if (
    submit.matches(':disabled, .disabled, [aria-disabled="true"]') ||
    options.some((o) => o.contains(submit))
  )
    return 'file'
  return allowed('confirm', submit)
}

export async function sendApprovedResume(page, { job, filename, guard, beforeSend }) {
  const code = job?.url?.match(
    /^https:\/\/(?:(?:www|m)\.)?zhipin\.com\/job_detail\/([a-z0-9_~-]+)\.html(?:[?#].*)?$/i,
  )?.[1]
  if (!code || job.id !== 'boss-' + code || !job.company?.trim() || !job.title?.trim())
    return review(notes.identity)
  if (!filename || /[/\\\x00-\x1f]/.test(filename) || filename !== filename.trim())
    return review(notes.file)
  const params = { title: job.title, company: job.company, code, filename }
  const check = async () => {
    const view = await guard(page)
    return view?.loggedIn !== false
  }
  const read = async (after) => {
    if (!(await check())) return 'identity'
    return page.evaluate(inspect, { ...params, after }).catch(() => 'identity')
  }
  const click = async (action) => {
    if (!(await check())) return false
    // Re-check all prerequisites after any await that could have allowed a
    // chat switch, then pin the exact element. Never re-target a replacement.
    const handle = await page.evaluateHandle(inspect, { ...params, action }).catch(() => null)
    const element = handle?.asElement()
    try {
      if (!element) return false
      await element.click({ timeout: 950, noWaitAfter: true })
      return true
    } catch {
      return false
    } finally {
      await handle?.dispose().catch(() => {})
    }
  }
  let state = await read(false)
  for (const stage of ['open', 'select']) {
    if (state !== stage) continue
    if (!(await click(stage))) return review(notes.picker)
    for (let i = 0; i < 10 && state === stage; i++) {
      await new Promise((resolve) => setTimeout(resolve, 100))
      state = await read(false)
    }
  }
  if (state === 'existing') return { status: 'resumeSent', note: notes.existing }
  if (state === 'waiting') return { status: 'waiting', note: notes.waiting }
  if (state !== 'confirm') return review(notes[state] || notes.picker)
  // Parent persists an uncertain state exactly once, prior to the only send.
  if (!(await check())) return review(notes.identity)
  await beforeSend()
  if (!(await click('confirm'))) return uncertain()
  for (let i = 0; i < 16; i++) {
    const result = await read(true)
    if (result === 'sent') return { status: 'resumeSent', note: notes.sent }
    if (result !== 'pending') break
    await new Promise((resolve) => setTimeout(resolve, 125))
  }
  return uncertain()
}
