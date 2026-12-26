export const MAX_TERMS = 10

// Only common technology names can contain dots. In particular, a bare
// domain with no protocol is still a link.
const technology =
  /(^|[^a-z0-9.])(?:(?:asp)?\.net|(?:node|vue|react|next|nuxt|express|three)\.js)(?![a-z.])/gi
const contacts =
  /联系方式|联系人|手机号码?|微信(?:号|联系|ID)|加微|邮箱|身份证|住址|姓名|(?:微信|手机|电话|QQ|VX|WX)\s*[-_ a-z0-9]+$|(?:(?:wechat|weixin)(?:id)?|mailto|https?|www)\b/i
const privacyError = '只填写职位词，请勿包含联系方式、网址或其他个人信息。'

function cleanTerm(raw) {
  if (typeof raw !== 'string' || /[\r\n]/.test(raw)) throw Error(privacyError)
  const term = raw
    .normalize('NFKC')
    .trim()
    .replace(/[ \t]+/g, ' ')
  if (term.length > 40) throw Error('每个职位词最多 40 个字符，请勿输入个人信息。')
  if (
    !/^[\p{Script=Han}a-zA-Z0-9 +#./&()_-]+$/u.test(term) ||
    !/[\p{Script=Han}a-zA-Z]/u.test(term) ||
    term.replace(technology, '$1').includes('.') ||
    /\/\/|^\/|\/$/.test(term) ||
    contacts.test(term) ||
    term.replace(/[^0-9零〇一二三四五六七八九幺]/g, '').length >= 5
  )
    throw Error(privacyError)
  return term
}

// The client chooses a subset. Only the server's own suggestions determine
// its membership and order. New text belongs in the explicit custom list.
export function resolveTerms(suggested, picked = suggested, custom = []) {
  if (
    !Array.isArray(suggested) ||
    !Array.isArray(picked) ||
    !picked.every((w) => suggested.includes(w))
  )
    throw Error('职位词已变化，请刷新网页后重试。')
  if (!Array.isArray(custom)) throw Error('请使用列表提供自定义职位词。')
  const terms = new Map()
  for (const raw of [...suggested.filter((w) => picked.includes(w)), ...custom]) {
    const word = cleanTerm(raw)
    const key = word.toLowerCase().replaceAll(' ', '')
    if (!terms.has(key)) terms.set(key, word)
  }
  if (terms.size > MAX_TERMS)
    throw Error(
      `去重后共 ${terms.size} 个职位词，最多 ${MAX_TERMS} 个。请取消部分推荐词或减少自定义词。`,
    )
  return [...terms.values()]
}

export function splitTerms(text) {
  return text
    .split(/[,，、;；\r\n]+/)
    .map((w) => w.trim())
    .filter(Boolean)
}

// Resume names can be inferred from headings. Ignore single characters
// and common job terms, and avoid matching short Latin names inside words.
export function assertNoName(words, name) {
  if (typeof name !== 'string') return words
  const normalize = (s) =>
    s
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[-_ '’]/g, '')
  const person = normalize(name)
  if (
    person.length < 2 ||
    /^(?:ai|go|ux|ui|it|qa|hr|sql|java|python|php|算法|测试|数据|前端|后端|软件|硬件|运维|产品|运营|销售|客服)$/.test(
      person,
    )
  )
    return words
  const latin = /^[a-z]+$/.test(person)
  const phrase = (s) =>
    ' ' +
    s
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[^a-z]+/g, ' ')
      .trim() +
    ' '
  if (
    words.some((word) => {
      const term = normalize(word)
      if (!latin) return term.includes(person)
      return term.split(/[^a-z]+/).includes(person) || phrase(word).includes(phrase(name))
    })
  )
    throw Error('职位词包含简历姓名，请移除个人信息。')
  return words
}
