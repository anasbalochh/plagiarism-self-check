// Reads the text of a PDF, in the browser or in Node.js, without a library.

const MAX = 80_000_000
const LOCKED = 'This PDF is locked. Copy its text and paste it, or use the Word file.'
const EMPTY = 'I found no text in this PDF. It may be a scan or a photo. Use another copy of it, or paste the text.'

const latin = (bytes) => { let out = ''; for (let i = 0; i < bytes.length; i += 32768) out += String.fromCharCode.apply(null, bytes.subarray(i, i + 32768)); return out }
const binary = (text) => Uint8Array.from(text, (c) => c.charCodeAt(0))

// ---- objects: names are {name}, references {ref}, strings {text}, streams {dict, data} ----
const SPACE = /[\0\t\n\f\r ]/
const WORD = /[^\0\t\n\f\r ()<>[\]{}/%]+/y
class Reader {
  constructor(text, at = 0) { this.s = text; this.at = at }
  skip() {
    for (;;) {
      while (this.at < this.s.length && SPACE.test(this.s[this.at])) this.at++
      if (this.s[this.at] !== '%') return
      while (this.at < this.s.length && !/[\r\n]/.test(this.s[this.at])) this.at++
    }
  }
  word() { WORD.lastIndex = this.at; const hit = WORD.exec(this.s); if (hit) this.at = WORD.lastIndex; return hit?.[0] ?? '' }
  /** The next value; {op} for a word that is none; undefined at the end. */
  next(references = true) {
    this.skip()
    const { s } = this
    const c = s[this.at]
    if (c === undefined) return undefined
    if (c === '/') { this.at++; return { name: this.word().replace(/#([\da-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16))) } }
    if (c === '(') return { text: this.string() }
    if (c === '<' && s[this.at + 1] !== '<') {
      const end = s.indexOf('>', this.at)
      const hex = s.slice(this.at + 1, end === -1 ? undefined : end).replace(/[^\da-f]/gi, '')
      this.at = end === -1 ? s.length : end + 1
      return { text: (hex.length % 2 ? `${hex}0` : hex).replace(/../g, (two) => String.fromCharCode(parseInt(two, 16))) }
    }
    if (c === '[' || c === '<') {
      this.at += c === '[' ? 1 : 2
      const list = []
      for (;;) {
        this.skip()
        if (this.at >= s.length) break
        if (c === '[' && s[this.at] === ']') { this.at++; break }
        if (c === '<' && s[this.at] === '>') { this.at += 2; break }
        list.push(this.next(references))
      }
      if (c === '[') return list
      const dict = {}
      for (let i = 0; i + 1 < list.length; i += 2) if (list[i]?.name !== undefined) dict[list[i].name] = list[i + 1]
      return dict
    }
    const word = this.word()
    if (!word) { this.at++; return { op: c } }
    if (/^[+-]?(?:\d+\.?\d*|\.\d+)/.test(word)) {
      if (references && /^\d+$/.test(word)) {
        const more = /[\0\t\n\f\r ]+\d+[\0\t\n\f\r ]+R(?![A-Za-z\d])/y
        more.lastIndex = this.at
        if (more.test(s)) { this.at = more.lastIndex; return { ref: Number(word) } }
      }
      return parseFloat(word)
    }
    return word === 'true' ? true : word === 'false' ? false : word === 'null' ? null : { op: word }
  }
  string() {
    let out = ''
    let depth = 1
    for (this.at++; this.at < this.s.length; this.at++) {
      let c = this.s[this.at]
      if (c === '\\') {
        const octal = /^[0-7]{1,3}/.exec(this.s.slice(this.at + 1, this.at + 4))?.[0]
        if (octal) { out += String.fromCharCode(parseInt(octal, 8) & 255); this.at += octal.length; continue }
        c = this.s[++this.at]
        if (c === '\r') { if (this.s[this.at + 1] === '\n') this.at++; continue }
        if (c !== '\n') out += { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' }[c] ?? c
        continue
      }
      if (c === '(') depth++
      if (c === ')' && --depth === 0) { this.at++; break }
      out += c
    }
    return out
  }
}

async function inflate(data) {
  const reader = new Blob([binary(data)]).stream().pipeThrough(new DecompressionStream('deflate')).getReader()
  const parts = []
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.length
      if (size > MAX) break
      parts.push(latin(value))
    }
  } catch { /* extra bytes at the end are common: keep what came before them */ }
  if (size > MAX) throw new Error('This file is too large.')
  return parts.join('')
}
function ascii85(data) {
  let out = ''
  let group = []
  const flush = (count) => { let n = 0; for (let i = 0; i < 5; i++) n = n * 85 + (group[i] ?? 84); for (let i = 0; i < count; i++) out += String.fromCharCode(Math.floor(n / 256 ** (3 - i)) & 255); group = [] }
  for (const c of data.replace(/^\s*<~/, '').split('~')[0]) {
    if (c === 'z' && !group.length) out += '\0\0\0\0'
    else if (c >= '!' && c <= 'u') { group.push(c.charCodeAt(0) - 33); if (group.length === 5) flush(4) }
  }
  if (group.length > 1) flush(group.length - 1)
  return out
}

class File {
  constructor(text) { this.s = text; this.objects = new Map(); this.done = new Map() }
  get(value) { for (let i = 0; i < 20 && value?.ref !== undefined; i++) value = this.objects.get(value.ref); return value }
  async load() {
    const { s } = this
    const head = /(\d+)[\0\t\n\f\r ]+\d+[\0\t\n\f\r ]+obj\b/g
    let root
    let locked = false
    for (let hit; (hit = head.exec(s));) {
      const reader = new Reader(s, head.lastIndex)
      let value = reader.next()
      const dict = value
      reader.skip()
      if (s.startsWith('stream', reader.at)) {
        let from = reader.at + 6
        if (s[from] === '\r') from++
        if (s[from] === '\n') from++
        let to = typeof dict.Length === 'number' ? from + dict.Length : -1
        if (to < 0 || !/^\s*endstream/.test(s.slice(to, to + 14))) to = s.indexOf('endstream', from)
        if (to < 0) to = s.length
        value = { dict, data: s.slice(from, to) }
        reader.at = to
        if (dict.Type?.name === 'XRef') { root = dict.Root ?? root; locked ||= Boolean(dict.Encrypt) }
      }
      const number = Number(hit[1])
      this.objects.delete(number)
      this.objects.set(number, value)
      if (dict?.Type?.name === 'ObjStm') for (const [inner, part] of await this.unpack(value)) { this.objects.delete(inner); this.objects.set(inner, part) }
      head.lastIndex = Math.max(reader.at, head.lastIndex)
    }
    for (const { index } of s.matchAll(/\btrailer\b/g)) {
      const dict = new Reader(s, index + 7).next()
      root = dict?.Root ?? root
      locked ||= Boolean(dict?.Encrypt)
    }
    if (locked) throw new Error(LOCKED)
    this.root = this.get(root) ?? [...this.objects.values()].findLast((one) => one?.Type?.name === 'Catalog')
  }
  async unpack(stream) {
    if (stream.dict.N === undefined || stream.dict.Filter === undefined && !stream.data) return []
    const text = await this.data(stream)
    const reader = new Reader(text)
    const places = []
    for (let i = 0; i < stream.dict.N; i++) places.push([reader.next(false), reader.next(false)])
    return places.filter(([number]) => typeof number === 'number').map(([number, at]) => [number, new Reader(text, stream.dict.First + at).next()])
  }
  async data(stream) {
    if (this.done.has(stream)) return this.done.get(stream)
    let { data } = stream
    for (const filter of [this.get(stream.dict.Filter) ?? []].flat()) {
      const name = this.get(filter)?.name
      data = /^(FlateDecode|Fl)$/.test(name) ? await inflate(data) : /^(ASCII85Decode|A85)$/.test(name) ? ascii85(data) : ''
    }
    this.done.set(stream, data)
    return data
  }
  pages() {
    const out = []
    const seen = new Set()
    const walk = (node, resources, box) => {
      node = this.get(node)
      if (!node || seen.has(node)) return
      seen.add(node)
      resources = this.get(node.Resources) ?? resources
      box = this.get(node.MediaBox) ?? box
      if (node.Kids) for (const kid of this.get(node.Kids) ?? []) walk(kid, resources, box)
      else out.push({ node, resources: resources ?? {}, box: (box ?? [0, 0, 612, 792]).map((one) => this.get(one)) })
    }
    walk(this.root?.Pages, null, null)
    return out
  }
}

// ---- fonts ----
const ACCENTS = { acute: '\u0301', grave: '\u0300', dieresis: '\u0308', circumflex: '\u0302', tilde: '\u0303', cedilla: '\u0327', caron: '\u030c', ring: '\u030a', breve: '\u0306', macron: '\u0304', ogonek: '\u0328', commaaccent: '\u0326', dotaccent: '\u0307', hungarumlaut: '\u030b' }
const NAMES = {
  space: ' ', exclam: '!', quotedbl: '"', numbersign: '#', dollar: '$', percent: '%', ampersand: '&', quotesingle: "'", parenleft: '(', parenright: ')', asterisk: '*', plus: '+', comma: ',', hyphen: '-', period: '.', slash: '/',
  zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', colon: ':', semicolon: ';', less: '<', equal: '=', greater: '>', question: '?', at: '@', bracketleft: '[', backslash: '\\', bracketright: ']',
  asciicircum: '^', underscore: '_', grave: '`', braceleft: '{', bar: '|', braceright: '}', asciitilde: '~', quoteleft: '‘', quoteright: '’', quotedblleft: '“', quotedblright: '”', quotesinglbase: '‚', quotedblbase: '„', guillemotleft: '«', guillemotright: '»',
  endash: '–', emdash: '—', bullet: '•', ellipsis: '…', minus: '−', degree: '°', section: '§', copyright: '©', registered: '®', nbspace: ' ', nonbreakingspace: ' ', sfthyphen: '-', periodcentered: '·', multiply: '×',
  ff: 'ff', fi: 'fi', fl: 'fl', ffi: 'ffi', ffl: 'ffl', f_f: 'ff', f_i: 'fi', f_l: 'fl', f_f_i: 'ffi', f_f_l: 'ffl', germandbls: 'ß', ae: 'æ', AE: 'Æ', oe: 'œ', OE: 'Œ', oslash: 'ø', Oslash: 'Ø', lslash: 'ł', Lslash: 'Ł', dotlessi: 'ı', eth: 'ð', Eth: 'Ð', thorn: 'þ', Thorn: 'Þ', dcroat: 'đ', Dcroat: 'Đ',
}
function glyph(name) {
  if (NAMES[name] !== undefined) return NAMES[name]
  if (/^[A-Za-z]$/.test(name)) return name
  const code = /^(?:uni([\dA-F]{4})|u([\dA-F]{4,6}))/.exec(name)
  if (code) return String.fromCodePoint(Math.min(parseInt(code[1] ?? code[2], 16), 0x10ffff))
  const accent = /^([A-Za-z])([a-z]+)$/.exec(name)
  if (accent && ACCENTS[accent[2]]) return (accent[1] + ACCENTS[accent[2]]).normalize('NFC')
  return name.includes('.') && !name.startsWith('.') ? glyph(name.split('.')[0]) : ''
}
const high = (label) => { const decoder = new TextDecoder(label); return (code) => decoder.decode(Uint8Array.of(code)) }
const windows = high('windows-1252')
const mac = high('macintosh')

function utf16(text) { let out = ''; for (let i = 0; i + 1 < text.length; i += 2) out += String.fromCharCode(text.charCodeAt(i) * 256 + text.charCodeAt(i + 1)); return out }
const number = (text) => [...text].reduce((sum, c) => sum * 256 + c.charCodeAt(0), 0)
function readMap(text) {
  const map = new Map()
  let size = 0
  for (const [, inside] of text.matchAll(/begincodespacerange([\s\S]*?)endcodespacerange/g)) { const first = new Reader(inside).next(false); size = Math.max(size, first?.text?.length ?? 0) }
  for (const [, kind, inside] of text.matchAll(/beginbf(char|range)([\s\S]*?)endbf\1/g)) {
    const reader = new Reader(inside)
    for (let from; (from = reader.next(false));) {
      if (from.text === undefined) continue
      if (kind === 'char') { map.set(number(from.text), utf16(reader.next(false)?.text ?? '')); continue }
      const [to, target] = [reader.next(false), reader.next(false)]
      const [a, b] = [number(from.text), Math.min(number(to?.text ?? ''), number(from.text) + 65535)]
      for (let code = a; code <= b; code++) {
        if (Array.isArray(target)) map.set(code, utf16(target[code - a]?.text ?? ''))
        else if (target?.text) { const base = utf16(target.text); map.set(code, base.slice(0, -1) + String.fromCharCode(base.charCodeAt(base.length - 1) + code - a)) }
      }
    }
  }
  return { map, size }
}

async function makeFont(file, dict) {
  const unicode = file.get(dict.ToUnicode)?.dict ? readMap(await file.data(file.get(dict.ToUnicode))) : null
  if (dict.Subtype?.name === 'Type0') {
    const inner = file.get(file.get(dict.DescendantFonts)?.[0]) ?? {}
    const widths = new Map()
    const list = (file.get(inner.W) ?? []).map((one) => file.get(one))
    for (let i = 0; i < list.length;) {
      if (Array.isArray(list[i + 1])) { list[i + 1].forEach((width, n) => widths.set(list[i] + n, file.get(width))); i += 2 } else { for (let n = list[i]; n <= Math.min(list[i + 1], list[i] + 65535); n++) widths.set(n, list[i + 2]); i += 3 }
    }
    const usual = file.get(inner.DW) ?? 1000
    return { size: 2, text: (code) => unicode?.map.get(code) ?? '', width: (code) => widths.get(code) ?? usual }
  }
  const encoding = file.get(dict.Encoding)
  const base = encoding?.name ?? file.get(encoding?.BaseEncoding)?.name
  const named = new Map()
  const descriptor = file.get(dict.FontDescriptor)
  // Old LaTeX fonts keep their table of letters inside the font
  const program = !base && file.get(descriptor?.FontFile)
  if (program?.dict) for (const [, code, name] of (await file.data(program)).slice(0, 60000).matchAll(/\bdup\s+(\d+)\s*\/([\w.]+)\s+put\b/g)) named.set(Number(code), glyph(name))
  let code = 0
  for (const one of file.get(encoding?.Differences) ?? []) { const value = file.get(one); if (typeof value === 'number') code = value; else if (value?.name !== undefined) named.set(code++, glyph(value.name)) }
  const widths = (file.get(dict.Widths) ?? []).map((one) => file.get(one))
  const first = file.get(dict.FirstChar) ?? 0
  const scale = dict.Subtype?.name === 'Type3' ? (file.get(dict.FontMatrix)?.[0] ?? 0.001) * 1000 : 1
  const usual = file.get(descriptor?.MissingWidth) || (/Courier/.test(dict.BaseFont?.name) ? 600 : 500)
  return {
    size: 1,
    text: (c) => unicode?.map.get(c) || (named.has(c) ? named.get(c) : c < 32 ? '' : base === 'MacRomanEncoding' ? mac(c) : windows(c)),
    width: (c) => (widths[c - first] ?? usual) * scale,
  }
}

// ---- the page ----
const times = (a, b) => [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3], a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]]

async function runs(file, source, resources, matrix, fonts, out, depth = 0) {
  const reader = new Reader(source)
  let state = { matrix, font: null, size: 1, char: 0, word: 0, scale: 1, lead: 0, rise: 0 }
  const stack = []
  const marks = []
  let [tm, line] = [[1, 0, 0, 1, 0, 0], [1, 0, 0, 1, 0, 0]]
  let args = []
  const move = (x, y) => { line = times([1, 0, 0, 1, x, y], line); tm = line }
  const show = (string) => {
    const { font, size, char, word, scale, rise } = state
    if (!font || !string) return
    const start = times([size * scale, 0, 0, size, 0, rise], times(tm, state.matrix))
    let text = ''
    let far = 0
    for (let i = 0; i + font.size <= string.length; i += font.size) {
      const code = number(string.slice(i, i + font.size))
      text += font.text(code)
      far += ((font.width(code) / 1000) * size + char + (font.size === 1 && code === 32 ? word : 0)) * scale
    }
    tm = times([1, 0, 0, 1, far, 0], tm)
    const end = times(tm, state.matrix)
    // Upright text only: no stamps along the margin
    if (text && start[0] > 0 && Math.abs(start[1]) < Math.abs(start[0]) * 0.2 && !marks.includes(true)) out.push({ text, x: start[4], y: start[5], end: end[4], size: Math.hypot(start[2], start[3]) || 1 })
  }
  for (let token; (token = reader.next(false)) !== undefined;) {
    if (token?.op === undefined) { args.push(token); if (args.length > 200) args = args.slice(-50); continue }
    const [a, b] = args
    switch (token.op) {
      case 'q': stack.push(state); state = { ...state }; break
      case 'Q': state = stack.pop() ?? state; break
      case 'cm': if (args.length === 6) state.matrix = times(args, state.matrix); break
      case 'BT': tm = line = [1, 0, 0, 1, 0, 0]; break
      case 'Tf': {
        const dict = file.get(file.get(resources.Font)?.[a?.name])
        if (dict && !fonts.has(dict)) fonts.set(dict, await makeFont(file, dict))
        state.font = fonts.get(dict) ?? null
        state.size = b
        break
      }
      case 'Tm': if (args.length === 6) tm = line = args; break
      case 'Td': move(a, b); break
      case 'TD': state.lead = -b; move(a, b); break
      case 'TL': state.lead = a; break
      case 'T*': move(0, -state.lead); break
      case 'Tc': state.char = a; break
      case 'Tw': state.word = a; break
      case 'Tz': state.scale = a / 100; break
      case 'Ts': state.rise = a; break
      case 'Tj': show(a?.text); break
      case "'": move(0, -state.lead); show(a?.text); break
      case '"': state.word = a; state.char = b; move(0, -state.lead); show(args[2]?.text); break
      case 'TJ': for (const one of Array.isArray(a) ? a : []) { if (typeof one === 'number') tm = times([1, 0, 0, 1, (-one / 1000) * state.size * state.scale, 0], tm); else show(one?.text) } break
      case 'BMC': marks.push(false); break
      case 'BDC': marks.push(a?.name === 'Artifact' && b?.Type?.name === 'Pagination'); break
      case 'EMC': marks.pop(); break
      case 'BI': { const end = /\sID\s[\s\S]*?\sEI(?=\s)/g; end.lastIndex = reader.at; if (end.exec(source)) reader.at = end.lastIndex; break }
      case 'Do': {
        const form = file.get(file.get(resources.XObject)?.[a?.name])
        if (form?.dict && file.get(form.dict.Subtype)?.name === 'Form' && depth < 5) await runs(file, await file.data(form), file.get(form.dict.Resources) ?? resources, times(file.get(form.dict.Matrix) ?? [1, 0, 0, 1, 0, 0], state.matrix), fonts, out, depth + 1)
        break
      }
    }
    args = []
  }
}

/** Puts pieces on the same height together, in the order of the file: that keeps columns apart. */
export function makeLines(pieces, page) {
  const lines = []
  for (const one of pieces) {
    const last = lines.at(-1)
    const gap = last && one.x - last.end
    const far = last && /^\s*[[(]?\d{1,3}[\]).]*\s*$/.test(last.text) ? 6 : 2.5
    if (last && Math.abs(one.y - last.y) < Math.max(one.size, last.size) * 0.45 && gap > -one.size * 0.6 && gap < one.size * far) {
      last.text += (gap > one.size * 0.17 && !/\s$/.test(last.text) && !/^\s/.test(one.text) ? ' ' : '') + one.text
      last.end = Math.max(last.end, one.end)
      if (one.size > last.size) { last.size = one.size; last.y = one.y }
    } else if (one.text.trim()) lines.push({ text: one.text, x: one.x, y: one.y, end: one.end, size: one.size, page })
  }
  return lines.map((line) => ({ ...line, text: line.text.replace(/[\ufb00-\ufb06]/g, (one) => one.normalize('NFKC')).replace(/\s+/g, ' ').trim() }))
}

/** Takes away page numbers, and headers and footers that come back on other pages. */
function withoutMargins(pages) {
  const shape = (line) => `${line.text.replace(/\d+/g, '#')}|${Math.round(line.y / 4)}`
  const seen = new Map()
  for (const lines of pages) for (const key of new Set(lines.map(shape))) seen.set(key, (seen.get(key) ?? 0) + 1)
  return pages.map((lines) => {
    const heights = lines.map(({ y }) => y)
    const [low, high] = [Math.min(...heights), Math.max(...heights)]
    const band = (high - low) * 0.08
    return lines.filter((line) => {
      const edge = line.y <= low + band || line.y >= high - band
      const alone = line.y === low || line.y === high
      return !(alone && /^(?:page\s*)?[-–—|\s]*(?:\d{1,4}|[ivxl]{1,7})[-–—|\s]*(?:(?:of|\/)\s*\d+)?$/i.test(line.text)) && !(edge && seen.get(shape(line)) >= Math.max(3, pages.length * 0.3) && !/\b10\.\d{4}/.test(line.text))
    })
  })
}

/** Puts lines together to paragraphs. A paragraph ends at a gap, or where a sentence stops before the edge. */
export function paragraphs(lines) {
  const out = []
  const steps = lines.map((line, i) => (i ? lines[i - 1].y - line.y : 0)).filter((one) => one > 0).sort((a, b) => a - b)
  const usual = steps[steps.length >> 1] ?? 0
  const edge = Math.max(...lines.map(({ end }) => end))
  lines.forEach((line, i) => {
    const last = lines[i - 1]
    const fresh = !last || Math.abs(last.size - line.size) > 1.5 || last.y - line.y > usual * 1.4 || (/[.?!:”"]$/.test(last.text) && last.end < edge - (edge - last.x) * 0.12)
    if (fresh) out.push({ text: line.text, page: line.page })
    else if (/\p{L}-$/u.test(out.at(-1).text)) out.at(-1).text = (/^\p{Ll}/u.test(line.text) ? out.at(-1).text.slice(0, -1) : out.at(-1).text) + line.text
    else out.at(-1).text += ` ${line.text}`
  })
  return out
}

/** The text as a list of { text, page }. */
export async function pdfBlocks(buffer) {
  const text = latin(new Uint8Array(buffer))
  if (!text.slice(0, 1024).includes('%PDF-')) throw new Error('This is not a PDF file.')
  const file = new File(text)
  await file.load()
  const fonts = new Map()
  const pages = []
  for (const [page, { node, resources, box }] of file.pages().entries()) {
    const parts = []
    for (const one of [file.get(node.Contents) ?? []].flat()) { const stream = file.get(one); if (stream?.dict) parts.push(await file.data(stream)) }
    const pieces = []
    await runs(file, parts.join('\n'), resources, [1, 0, 0, 1, 0, 0], fonts, pieces)
    pages.push(makeLines(pieces, page + 1))
  }
  const lines = withoutMargins(pages)
  if (lines.flat().reduce((sum, line) => sum + line.text.length, 0) < 40) throw new Error(EMPTY)
  return lines.flatMap((some) => (some.length ? paragraphs(some) : []))
}
