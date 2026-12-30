// Reads the text of a Word file, in the browser or in Node.js, without a library.
const MAX = 50_000_000

async function inflate(bytes) {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader()
  const parts = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return new Blob(parts).text()
    size += value.length
    if (size > MAX) throw new Error('This file is too large.')
    parts.push(value)
  }
}

async function unzip(buffer, names) {
  const view = new DataView(buffer)
  let end = buffer.byteLength - 22
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--
  if (end < 0) throw new Error('This is not a Word file (.docx). In Word, use "Save as" and choose .docx.')
  const found = {}
  let at = view.getUint32(end + 16, true)
  for (let i = view.getUint16(end + 10, true); i > 0 && view.getUint32(at, true) === 0x02014b50; i--) {
    const [method, packed, nameLength, extra, comment, start] = [view.getUint16(at + 10, true), view.getUint32(at + 20, true), view.getUint16(at + 28, true), view.getUint16(at + 30, true), view.getUint16(at + 32, true), view.getUint32(at + 42, true)]
    const name = new TextDecoder().decode(new Uint8Array(buffer, at + 46, nameLength))
    if (names.includes(name)) {
      const from = start + 30 + view.getUint16(start + 26, true) + view.getUint16(start + 28, true)
      const bytes = new Uint8Array(buffer, from, packed)
      found[name] = method === 0 ? new TextDecoder().decode(bytes) : await inflate(bytes)
    }
    at += 46 + nameLength + extra + comment
  }
  return found
}

const plain = (xml) => xml.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(x?)([\da-f]+);/gi, (_, hex, code) => String.fromCodePoint(parseInt(code, hex ? 16 : 10))).replace(/&amp;/g, '&')

export function paragraphs(xml) {
  return xml.replace(/<w:del\b[^>]*>[\s\S]*?<\/w:del>/g, '').split(/<\/w:p>/).map((part) => {
    let text = ''
    for (const [, tag, inside] of part.matchAll(/<(w:tab|w:br|w:cr|w:noBreakHyphen)\b[^>]*\/>|<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)) text += tag === 'w:noBreakHyphen' ? '-' : tag ? ' ' : plain(inside)
    return text.replace(/\s+/g, ' ').trim()
  })
}

/** The text as a list of { text }, one for each paragraph, with the footnotes at the start. */
export async function docxBlocks(buffer) {
  const files = await unzip(buffer, ['word/document.xml', 'word/footnotes.xml', 'word/endnotes.xml'])
  if (!files['word/document.xml']) throw new Error('There is no text in this file. Is it a Word file (.docx)?')
  return ['word/footnotes.xml', 'word/endnotes.xml', 'word/document.xml'].flatMap((name) => (files[name] ? paragraphs(files[name]) : [])).filter(Boolean).map((text) => ({ text }))
}
