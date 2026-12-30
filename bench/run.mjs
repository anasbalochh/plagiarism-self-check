// How much does it find, and how often is it wrong? Fetches 12 open papers on one subject from PubMed Central.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { compare } from '../lib/match.mjs'

const IDS = [13635312, 13412029, 13437285, 13603328, 13154897, 13333704, 13465826, 12542440, 12692364, 12571664, 12577056, 10661458]
const here = (name) => new URL(name, import.meta.url)
const passages = JSON.parse(readFileSync(here('passages.json'), 'utf8'))
mkdirSync(here('papers/'), { recursive: true })
const papers = []
for (const id of IDS) {
  const file = here(`papers/${id}.xml`)
  if (!existsSync(file)) {
    const answer = await fetch(`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pmc&id=${id}&rettype=xml`)
    if (!answer.ok) throw new Error(`PMC${id}: ${answer.status}`)
    writeFileSync(file, await answer.text())
    await new Promise((ready) => setTimeout(ready, 500))
  }
  const xml = readFileSync(file, 'utf8').replace(/<back>[\s\S]*<\/back>/g, '').replace(/<(table|fig)-wrap[\s\S]*?<\/\1-wrap>/g, '')
  papers.push({ name: `PMC${id}`, blocks: [...xml.matchAll(/<p[ >][\s\S]*?<\/p>/g)].map(([p]) => ({ text: p.replace(/<[^>]+>/g, '').replace(/&#x([\da-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16))).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim() })).filter(({ text }) => text) })
}

for (const kind of ['copy', 'light', 'heavy', 'own']) {
  const answers = passages.map((one) => { const { passages: found } = compare([{ text: one[kind] }], [papers.find(({ name }) => name === one.from)]); return found.some(({ short }) => !short) ? 'found' : found.length ? 'short' : 'nothing' })
  const many = (answer) => answers.filter((one) => one === answer).length
  console.log(`${kind.padEnd(6)} found ${many('found')}, only as a short match ${many('short')}, nothing ${many('nothing')}`)
}

let [pairs, short] = [0, 0]
const long = []
papers.forEach((a, i) => papers.slice(i + 1).forEach((b) => {
  pairs++
  const { passages: found, list } = compare(a.blocks, [b])
  short += found.filter((one) => one.short).length
  for (const one of found.filter((one) => !one.short)) long.push(`${a.name} ${b.name}: ${list.slice(one.from, one.to).map(({ word }) => word).join(' ')}`)
}))
console.log(`\n${pairs} pairs of different papers: ${long.length} long passages, ${short} short ones\n${long.join('\n')}`)
