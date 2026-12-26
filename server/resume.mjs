import { inflateRawSync } from 'node:zlib'
import { SaxesParser } from 'saxes'
import { extname, win32 } from 'node:path'

export const limit = 10 * 1024 * 1024
export class InputError extends Error {}
export function assertInput(value, message) {
  if (!value) throw new InputError(message)
}

const maxDocxOutput = 16 * 1024 * 1024
const maxDocxEntries = 2048
const wordXml = /^word\/(document|header\d+|footer\d+)\.xml$/
const utf8Decoder = new TextDecoder('utf-8')

function extractWordXml(data) {
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(data.buffer, data.byteOffset, data.byteLength)
  assertInput(buf.length >= 22, '无法读取 Word 正文，请确认文件没有加密。')
  let eocd = -1
  const minOffset = Math.max(0, buf.length - 65557)
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i
      break
    }
  }
  assertInput(eocd >= 0, '无法读取 Word 正文，请确认文件没有加密。')
  const totalEntries = buf.readUInt16LE(eocd + 10)
  const cdOffset = buf.readUInt32LE(eocd + 16)
  assertInput(totalEntries > 0 && totalEntries <= maxDocxEntries, '文档结构异常，请另存为精简版。')
  assertInput(cdOffset <= buf.length, '文档结构异常，请检查文件是否损坏。')

  const files = Object.create(null)
  let offset = cdOffset
  let remaining = maxDocxOutput
  for (let i = 0; i < totalEntries; i++) {
    assertInput(offset + 46 <= buf.length && buf.readUInt32LE(offset) === 0x02014b50, '文档结构异常。')
    const compression = buf.readUInt16LE(offset + 10)
    const compSize = buf.readUInt32LE(offset + 20)
    const nameLen = buf.readUInt16LE(offset + 28)
    const extraLen = buf.readUInt16LE(offset + 30)
    const commentLen = buf.readUInt16LE(offset + 32)
    const localHeaderOffset = buf.readUInt32LE(offset + 42)
    const nameEnd = offset + 46 + nameLen
    assertInput(nameEnd <= buf.length, '文档结构异常。')
    const name = utf8Decoder.decode(buf.subarray(offset + 46, nameEnd))
    offset = nameEnd + extraLen + commentLen
    assertInput(offset <= buf.length, '文档结构异常。')
    if (!wordXml.test(name)) continue
    assertInput(!Object.hasOwn(files, name), '文档结构异常。')
    assertInput(
      localHeaderOffset + 30 <= buf.length && buf.readUInt32LE(localHeaderOffset) === 0x04034b50,
      '文档结构异常。',
    )
    const lfhNameLen = buf.readUInt16LE(localHeaderOffset + 26)
    const lfhExtraLen = buf.readUInt16LE(localHeaderOffset + 28)
    const dataStart = localHeaderOffset + 30 + lfhNameLen + lfhExtraLen
    const dataEnd = dataStart + compSize
    assertInput(dataEnd <= buf.length, '文档结构异常。')
    const slice = buf.subarray(dataStart, dataEnd)
    let out
    if (compression === 0) {
      assertInput(slice.length <= remaining, '文档解压后过大，请另存为精简版。')
      out = slice
    } else if (compression === 8) {
      try {
        out = inflateRawSync(slice, { maxOutputLength: remaining })
      } catch (e) {
        if (e?.code === 'ERR_BUFFER_TOO_LARGE') {
          throw new InputError('文档解压后过大，请另存为精简版。')
        }
        throw e
      }
    } else {
      throw new InputError('文档压缩方式不受支持，请另存为标准 DOCX。')
    }
    remaining -= out.length
    files[name] = out
  }
  return files
}

// Read only Word's text nodes. A drawing's paragraphs can nest inside w:p,
// and Word often stores the same text twice, in Choice and Fallback.
function docx(data) {
  const files = extractWordXml(data)
  assertInput(files['word/document.xml'], '无法读取 Word 正文，请确认文件没有加密。')
  const lines = new Set()
  for (const xml of Object.values(files)) {
    const parser = new SaxesParser({ xmlns: true }),
      stack = []
    let ink = false
    parser.on('opentag', ({ local }) => {
      if (local === 'p') stack.push([])
      if (local === 't') ink = true
      if (local === 'br' || local === 'tab') stack.at(-1)?.push(local === 'br' ? '\n' : '\t')
    })
    parser.on('text', (s) => {
      if (ink) stack.at(-1)?.push(s)
    })
    parser.on('closetag', ({ local }) => {
      if (local === 't') ink = false
      if (local === 'p') {
        const line = stack.pop().join('').trim()
        if (line) lines.add(line)
      }
    })
    parser.write(new TextDecoder().decode(xml)).close()
  }
  return [...lines].join('\n')
}

async function pdf(data) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const task = getDocument({
    data: new Uint8Array(data),
    isEvalSupported: false,
    verbosity: 0,
    useSystemFonts: true,
  })
  try {
    const doc = await task.promise
    assertInput(doc.numPages <= 50, '请使用 50 页以内的简历。')
    let text = ''
    const deadline = Date.now() + 12000
    for (let i = 1; i <= doc.numPages; i++) {
      assertInput(Date.now() <= deadline, 'PDF 解析超时，请使用更精简的简历文件。')
      const page = await doc.getPage(i)
      const info = await page.getTextContent()
      for (const item of info.items)
        if (typeof item.str === 'string') text += item.str + (item.hasEOL ? '\n' : '')
      text += '\n'
    }
    return text
  } finally {
    await task.destroy()
  }
}

export async function readResume(filename, data) {
  const name = win32.basename(filename).replace(/[\x00-\x1f\x7f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
  const ext = extname(name).toLowerCase()
  assertInput(
    ['.docx', '.txt', '.pdf'].includes(ext) && name.length <= 160,
    '请选择 DOCX、PDF 或 TXT 简历。',
  )
  assertInput(data?.length && data.length <= limit, '文件为空或超过 10 MB。')
  try {
    let text
    if (ext === '.docx') text = docx(data)
    else if (ext === '.pdf') text = await pdf(data)
    else {
      try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(data)
      } catch {
        text = new TextDecoder('gb18030').decode(data)
      }
    }
    text = text.replace(/\r\n?/g, '\n').trim()
    assertInput(
      (text.match(/[\p{L}\d]/gu) || []).length >= 12 && !text.includes('\0'),
      '没有读到足够的文字，请用可复制文本的 PDF、Word 或 TXT 简历。',
    )
    assertInput(text.length < 250000, '简历文字过多，请上传精简版。')
    return { filename: name, data, text }
  } catch (e) {
    if (e instanceof InputError) throw e
    throw new InputError('简历无法解析，请检查文件格式、损坏或加密情况。')
  }
}
