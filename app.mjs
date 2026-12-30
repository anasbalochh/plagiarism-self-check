import { docxBlocks } from './lib/docx.mjs'
import { compare } from './lib/match.mjs'
import { pdfBlocks } from './lib/pdf.mjs'

const $ = (id) => document.getElementById(id)
const WORDS = { copied: 'Copied', unmarked: 'Cited, not quoted', uncited: 'Quoted, not cited', fine: 'Quoted and cited' }
const EXAMPLE = {
  draft: `Sleep is often the first thing that students give up before an exam. Sleep plays a central role in the consolidation of memory, and even a single night without it reduces the ability to form new memories. Many students know this and stay awake anyway.\n\nThe effect lasts longer than one tired morning. Students who sleep less than six hours before a test forget more of what they have studied, even when they studied for longer (Rahman, 2021). As Rahman (2021) puts it, “an hour of sleep is worth more than an hour of late revision for most of the students we observed”.\n\nTeachers could help by not setting deadlines at midnight.`,
  source: `Sleep plays a central role in the consolidation of memory, and even a single night without sleep reduces the ability to form new memories. In our study, students who slept less than six hours before a test forgot more of what they had studied, even when they had studied for longer. An hour of sleep is worth more than an hour of late revision for most of the students we observed.`,
}
const blocksOf = (text) => text.split(/\n+/).map((one) => ({ text: one.trim() })).filter(({ text }) => text)
let draft = null
let sources = []

function make(tag, name, text) {
  const one = document.createElement(tag)
  if (name) one.className = name
  if (text) one.textContent = text
  return one
}

async function read(file) {
  if (file.size > 60_000_000) throw new Error('This file is too large.')
  if (/\.doc$/i.test(file.name)) throw new Error('This is an old Word file. In Word, use “Save as” and choose .docx.')
  const blocks = /\.txt$/i.test(file.name) ? blocksOf(await file.text()) : /\.pdf$/i.test(file.name) ? await pdfBlocks(await file.arrayBuffer()) : await docxBlocks(await file.arrayBuffer())
  if (!blocks.length) throw new Error('There is no text in this file.')
  return { name: file.name, blocks }
}

async function add(files, where) {
  $('message').textContent = ''
  const problems = []
  for (const file of where === 'draft' ? files.slice(0, 1) : files) {
    try {
      const one = await read(file)
      if (where === 'draft') draft = one
      else sources = [...sources.filter(({ name }) => name !== one.name), one]
    } catch (error) { problems.push(`${file.name}: ${error.message}`) }
    list()
  }
  $('message').textContent = problems.join(' ')
}

function list() {
  const row = (one, remove) => {
    const item = make('li', '', one.name)
    const button = make('button', 'quiet', 'Remove')
    button.type = 'button'
    button.setAttribute('aria-label', `Remove ${one.name}`)
    button.onclick = () => { remove(); list() }
    item.append(button)
    return item
  }
  $('draft-list').replaceChildren(...(draft ? [row(draft, () => { draft = null })] : []))
  $('source-list').replaceChildren(...sources.map((one) => row(one, () => { sources = sources.filter((other) => other !== one) })))
}

/** Words from..to of a text. Runs of equal words are marked. */
function excerpt(blocks, words, from, to, equal) {
  const line = make('p')
  let mark = null
  for (let i = from; i < to; i++) {
    const { block, from: start, to: end } = words[i]
    const last = words[i - 1]
    const gap = i === from ? '' : last.block === block ? blocks[block].text.slice(last.to, start) : ' '
    if (!equal(i)) mark = null
    if (mark) mark.append(gap); else line.append(gap)
    if (equal(i) && !mark) line.append(mark = make('mark'))
    ;(mark ?? line).append(blocks[block].text.slice(start, end))
  }
  return line
}

function card(result, used, one, number) {
  const box = make('section', `card ${one.kind}`)
  box.id = `match-${number}`
  const source = used[one.source]
  const place = source.blocks[result.texts[one.source][one.sourceFrom].block].page
  const title = make('h3')
  const back = make('a', `tag ${one.kind}`, `${number}. ${WORDS[one.kind]}`)
  back.href = `#mark-${number}`
  title.append(back)
  const equal = new Set(one.same)
  const same = new Set(one.same.map((i) => result.list[i].word))
  const mine = excerpt(result.blocks, result.list, one.from, one.to, (i) => equal.has(i))
  const theirs = excerpt(source.blocks, result.texts[one.source], one.sourceFrom, one.sourceTo, (i) => same.has(result.texts[one.source][i].word))
  const also = one.also.length ? ` Also in ${one.also.map((i) => used[i].name).join(', ')}.` : ''
  box.append(title, make('p', 'who', 'You'), mine, make('p', 'who', `${source.name}${place ? `, page ${place} of the PDF` : ''}`), theirs)
  if (also) box.append(make('p', 'who', also.trim()))
  return box
}

function show(result, used) {
  const long = result.passages.filter(({ short }) => !short)
  const short = result.passages.filter((one) => one.short && one.kind !== 'fine')
  const many = (kind) => long.filter((one) => one.kind === kind).length
  const open = long.length - many('fine')
  $('summary').textContent = open ? `${open} ${open === 1 ? 'passage needs' : 'passages need'} your attention` : 'No long passage is copied from these sources'
  const parts = Object.entries(WORDS).filter(([kind]) => many(kind)).map(([kind, word]) => `${many(kind)} ${word.toLowerCase()}`)
  const share = result.open > 0 && result.open < 0.01 ? 'Less than 1%' : `${Math.round(result.open * 100)}%`
  $('detail').textContent = `${parts.length ? `${parts.join('; ')}. ` : ''}${share} of your ${result.list.length.toLocaleString('en')} words stand in the sources without quotation marks. Compared with ${used.length} ${used.length === 1 ? 'source' : 'sources'}; your list of references is left out.`
  const numbers = new Map(result.passages.filter((one) => !one.short).map((one, i) => [one, i + 1]))
  $('cards').replaceChildren(...long.map((one) => card(result, used, one, numbers.get(one))))
  if (short.length) {
    const more = make('details')
    more.append(make('summary', '', `${short.length} short ${short.length === 1 ? 'match' : 'matches'}, probably usual phrases`), ...short.map((one, i) => card(result, used, one, long.length + i + 1)))
    $('cards').append(more)
    short.forEach((one, i) => numbers.set(one, long.length + i + 1))
  }
  // The draft, with a mark around each passage
  const at = new Map()
  result.passages.forEach((one) => { for (let i = one.from; i < one.to; i++) at.set(i, one) })
  const byBlock = Map.groupBy(result.list.map((word, i) => ({ ...word, i })), ({ block }) => block)
  const seen = new Set()
  $('text').replaceChildren(...result.blocks.map(({ text }, block) => {
    const line = make('p')
    let done = 0
    let mark = null
    let current = null
    for (const { i, from, to } of byBlock.get(block) ?? []) {
      const one = at.get(i) ?? null
      const number = numbers.get(one)
      if (one !== current || !number) { mark = null; line.append(text.slice(done, from)); done = from }
      if (number) {
        if (!mark) {
          mark = make('a', `mark ${one.kind}${one.short ? ' short' : ''}`)
          mark.href = `#match-${number}`
          if (!seen.has(one)) { mark.id = `mark-${number}`; seen.add(one) }
          line.append(mark)
        }
        mark.append(text.slice(done, to))
        done = to
      }
      current = one
    }
    line.append(text.slice(done))
    return line
  }))
  $('results').hidden = false
  $('summary').focus({ preventScroll: true })
  $('results').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
}

async function start() {
  const mine = $('draft-text').value.trim() ? { name: 'Your text', blocks: blocksOf($('draft-text').value) } : draft
  const used = [...sources, ...($('source-text').value.trim() ? [{ name: 'Pasted source', blocks: blocksOf($('source-text').value) }] : [])]
  $('message').textContent = !mine ? 'Add your draft first.' : !used.length ? 'Add at least one source to compare with.' : ''
  $('results').hidden = true
  if (!mine || !used.length) return
  $('go').disabled = true
  $('go').textContent = 'Comparing…'
  await new Promise((ready) => setTimeout(ready, 30))
  try { show(compare(mine.blocks, used), used) } catch (error) { $('message').textContent = `Something went wrong: ${error.message}` }
  $('go').disabled = false
  $('go').textContent = 'Compare'
}

for (const [input, where] of [['draft', 'draft'], ['sources', 'sources']]) {
  $(input).onchange = async ({ target }) => { const files = [...target.files]; target.value = ''; await add(files, where) }
  const drop = $(`drop-${where}`)
  for (const name of ['dragover', 'dragleave', 'drop']) drop.addEventListener(name, (event) => {
    event.preventDefault()
    drop.classList.toggle('over', name === 'dragover')
    if (name === 'drop') add([...event.dataTransfer.files], where)
  })
}
// A file dropped beside the boxes must not replace the page
for (const name of ['dragover', 'drop']) document.addEventListener(name, (event) => event.preventDefault())
$('form').onsubmit = (event) => { event.preventDefault(); start() }
$('example').onclick = () => {
  $('draft-text').value = EXAMPLE.draft
  $('source-text').value = EXAMPLE.source
  for (const id of ['draft-text', 'source-text']) $(id).closest('details').open = true
  start()
}
// A link to a short match has to open the list it is in
$('text').onclick = ({ target }) => { const hit = target.closest('a'); const goal = hit && document.querySelector(hit.getAttribute('href'))?.closest('details'); if (goal) goal.open = true }
