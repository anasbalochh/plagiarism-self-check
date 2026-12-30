// Finds passages of a draft that stand, word for word or nearly so, in a source.
// A text is a list of blocks (paragraphs): { text, page? }.
const SEED = 3 // shortest run of equal words that counts as a trace
const LONG = 12 // a match with fewer equal words is "short": often only a usual phrase
const GAP = 5 // so many words may be changed between two runs
const SMALL = new Set('a an the this that these those it its he she they we i you his her their our your and or but nor so if as than then of in on at to for from by with into about between among over under through during is are was were be been being has have had do does did can could may might will would shall should must not no also there which who whom whose what when where how such both each other more most one two all any some very only'.split(' '))
const HEADING = /^\W*(?:(?:chapter\s+)?[\dIVX]+[.:)]?\s+)?(?:list of references|references?(?: list)?|reference list|bibliography|works cited|literature cited|references and bibliography)\s*:?\W*$/i
const CITATION = /\([^()]{0,200}\b(?:1[5-9]|20)\d\d[a-z]?\b[^()]{0,80}\)|\((?:[^()]{0,80}\s)?(?:n\.d\.|\d{1,4}(?:[-–]\d{1,4})?|ibid\.?[^()]{0,20})\)|\[\d{1,3}(?:\s?[,;–-]\s?\d{1,3})*\]|[¹²³⁴-⁹⁰]/

/** Every word with its place. "well-being", "well-\nbeing" and "wellbeing" are the same word. */
export function words(blocks) {
  const out = []
  blocks.forEach(({ text }, block) => {
    for (const hit of text.matchAll(/[\p{L}\p{M}\p{N}]+(?:['’\u00ad\u2010\u2011-]\s?(?=[\p{L}\p{N}])[\p{L}\p{M}\p{N}]+)*/gu)) {
      out.push({ word: hit[0].normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase(), block, from: hit.index, to: hit.index + hit[0].length })
    }
  })
  return out.filter(({ word }) => word)
}

/** The blocks before the list of references. Quoted titles there are no copying. */
export function withoutReferences(blocks) {
  const at = blocks.findLastIndex(({ text }, i) => text.length < 60 && HEADING.test(text) && i > blocks.length * 0.3)
  return at === -1 ? blocks : blocks.slice(0, at)
}

function index(list) {
  const map = new Map()
  for (let i = 0; i + SEED <= list.length; i++) {
    const key = list.slice(i, i + SEED).map(({ word }) => word).join(' ')
    if (map.has(key)) map.get(key).push(i); else map.set(key, [i])
  }
  return map
}

/** Pairs of equal words inside a gap, in the same order. */
function between(a, b, d1, d2, s1, s2) {
  const rows = d2 - d1
  const columns = s2 - s1
  const best = Array.from({ length: rows + 1 }, () => new Array(columns + 1).fill(0))
  for (let i = rows - 1; i >= 0; i--) for (let j = columns - 1; j >= 0; j--) best[i][j] = a[d1 + i].word === b[s1 + j].word ? best[i + 1][j + 1] + 1 : Math.max(best[i + 1][j], best[i][j + 1])
  const same = []
  for (let i = 0, j = 0; i < rows && j < columns;) if (a[d1 + i].word === b[s1 + j].word) { same.push(d1 + i++); j++ } else if (best[i + 1][j] >= best[i][j + 1]) i++; else j++
  return same
}

/** Passages of a (the draft) that are in b (a source): { from, to, sourceFrom, sourceTo, same }, with word numbers. */
export function passages(a, b, seeds = index(b)) {
  const runs = []
  const reached = new Map() // diagonal -> end of the last run on it
  for (let d = 0; d + SEED <= a.length; d++) {
    const places = seeds.get(`${a[d].word} ${a[d + 1].word} ${a[d + 2].word}`)
    if (!places) continue
    for (const s of places) {
      if ((reached.get(s - d) ?? -1) > d) continue
      let length = SEED
      while (d + length < a.length && s + length < b.length && a[d + length].word === b[s + length].word) length++
      reached.set(s - d, d + length)
      runs.push({ d, s, length })
    }
  }
  // The best chain of runs that ends in each run
  for (let i = 0; i < runs.length; i++) {
    const one = runs[i]
    one.score = one.length
    for (let j = i - 1; j >= 0 && one.d - runs[j].d < 400; j--) {
      const last = runs[j]
      const [far, wide] = [one.d - last.d - last.length, one.s - last.s - last.length]
      if (far < 0 || wide < 0 || far > GAP || wide > GAP) continue
      const score = last.score + one.length - Math.max(far, wide) * 0.5
      if (score > one.score) { one.score = score; one.last = last }
    }
  }
  const used = new Uint8Array(a.length)
  const out = []
  for (const end of [...runs].sort((x, y) => y.score - x.score)) {
    const chain = []
    for (let one = end; one && !used[one.d] && !used[one.d + one.length - 1]; one = one.last) chain.unshift(one)
    if (!chain.length) continue
    const same = []
    chain.forEach((one, i) => {
      const last = chain[i - 1]
      if (last) same.push(...between(a, b, last.d + last.length, one.d, last.s + last.length, one.s))
      for (let n = 0; n < one.length; n++) same.push(one.d + n)
    })
    const [from, to] = [chain[0].d, end.d + end.length]
    const longest = Math.max(...chain.map(({ length }) => length))
    const telling = new Set(same.map((i) => a[i].word).filter((word) => !SMALL.has(word) && /\p{L}{2}/u.test(word))).size
    if (telling < 4 || !(longest >= 7 || (same.length >= 10 && same.length >= (to - from) * 0.6))) continue
    used.fill(1, from, to)
    out.push({ from, to, sourceFrom: chain[0].s, sourceTo: end.s + end.length, same })
  }
  return out.sort((x, y) => x.from - y.from)
}

/** Which words stand between quotation marks. */
export function quoted(blocks, list) {
  const ranges = blocks.map(({ text }) => [...text.matchAll(/“[^”]*”|„[^“”]*[“”]|«[^»]*»|"[^"]*"|(?<![\p{L}\p{N}])[‘'](?=\S)(?:[^‘’']|['’](?=\p{L}))+['’](?!\p{L})/gu)].map((hit) => [hit.index, hit.index + hit[0].length]))
  return list.map(({ block, from, to }) => ranges[block].some(([start, end]) => from >= start && to <= end))
}

/** The sentences around a passage, to look for a citation. */
function around(blocks, list, { from, to }) {
  const [first, last] = [list[from], list[to - 1]]
  const stops = (text) => [...text.matchAll(/(?<!\b(?:al|vs|e\.g|i\.e|etc|cf|p|pp|Dr|Mr|Ms|Mrs|St|No|Fig|\p{Lu}))[.?!]["”’']?(?:\s?\[[\d,\s–-]+\]|[¹²³⁴-⁹⁰]+)?(?=\s+["“‘(]?[\p{Lu}\d]|\s*$)/gu)].map((hit) => hit.index + hit[0].length)
  const begin = stops(blocks[first.block].text).filter((at) => at <= first.from).at(-1) ?? 0
  const end = stops(blocks[last.block].text).find((at) => at >= last.to) ?? blocks[last.block].text.length
  if (first.block === last.block) return blocks[first.block].text.slice(begin, end)
  return [blocks[first.block].text.slice(begin), ...blocks.slice(first.block + 1, last.block).map(({ text }) => text), blocks[last.block].text.slice(0, end)].join(' ')
}

/**
 * Compares a draft with its sources.
 * kind: "copied" (no quotation marks, no citation), "unmarked" (cited, but without quotation marks),
 * "uncited" (quotation marks, but no citation) or "fine".
 */
export function compare(draft, sources) {
  const blocks = withoutReferences(draft)
  const list = words(blocks)
  const inQuotes = quoted(blocks, list)
  const texts = sources.map(({ blocks }) => words(blocks))
  const all = texts.flatMap((text, source) => passages(list, text).map((one) => ({ ...one, source }))).sort((x, y) => y.same.length - x.same.length)
  const taken = new Array(list.length).fill(null)
  const found = []
  for (const one of all) {
    const other = taken.slice(one.from, one.to).filter(Boolean)
    if (other.length > (one.to - one.from) * 0.5) { const first = other[0]; if (first.source !== one.source) first.also.add(one.source); continue }
    let [from, to] = [one.from, one.to]
    while (taken[from]) from++
    while (taken[to - 1]) to--
    const same = one.same.filter((i) => i >= from && i < to && !taken[i])
    if (same.length < 7) continue
    const open = same.filter((i) => !inQuotes[i]).length
    const cited = CITATION.test(around(blocks, list, { from, to }))
    const passage = { ...one, from, to, same, cited, short: same.filter((i) => /\p{L}/u.test(list[i].word)).length < LONG, kind: open >= 5 ? (cited ? 'unmarked' : 'copied') : cited ? 'fine' : 'uncited', also: new Set(), exact: same.length === to - from && one.sourceTo - one.sourceFrom === one.to - one.from }
    for (let i = from; i < to; i++) taken[i] ??= passage
    found.push(passage)
  }
  found.sort((x, y) => x.from - y.from)
  const share = (kinds) => (list.length ? found.filter(({ kind, short }) => !short && kinds.includes(kind)).reduce((sum, { same }) => sum + same.length, 0) / list.length : 0)
  return { blocks, list, texts, passages: found.map((one) => ({ ...one, also: [...one.also] })), open: share(['copied', 'unmarked']), total: share(['copied', 'unmarked', 'uncited', 'fine']) }
}
