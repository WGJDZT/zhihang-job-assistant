import { unzipSync } from 'fflate'
import { SaxesParser } from 'saxes'
import { extname, win32 } from 'node:path'

export const limit = 10 * 1024 * 1024
export class InputError extends Error {}
export function assertInput(value, message) {
  if (!value) throw new InputError(message)
}

// Read only Word's text nodes. A drawing's paragraphs can nest inside w:p,
// and Word often stores the same text twice, in Choice and Fallback.
function docx(data) {
  let size = 0
  const files = unzipSync(data, {
    filter: (entry) => {
      if (!/^word\/(document|header\d+|footer\d+)\.xml$/.test(entry.name)) return false
      size += entry.originalSize
      assertInput(size <= 16 * 1024 * 1024, '文档解压后过大，请另存为精简版。')
      return true
    },
  })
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
    for (let i = 1; i <= doc.numPages; i++) {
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
  const name = win32.basename(filename).replace(/[\x00-\x1f]/g, '')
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
