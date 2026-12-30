import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { compare, words } from '../lib/match.mjs'

const passages = JSON.parse(readFileSync(new URL('../bench/passages.json', import.meta.url), 'utf8'))
const COPY = passages[1].copy
const run = (draft, ...sources) => compare([draft].flat().map((text) => ({ text })), sources.map((text) => ({ blocks: [text].flat().map((one) => ({ text: one })) })))
const kinds = (result) => result.passages.filter(({ short }) => !short).map(({ kind }) => kind)

test('finds copies and copies with a few changed words, but no text in own words', () => {
  for (const { copy, light, own } of passages) {
    assert.equal(kinds(run(copy, copy)).length, 1)
    assert.equal(run(copy, copy).total, 1)
    assert.equal(kinds(run(light, copy)).length, 1, light)
    assert.deepEqual(run(own, copy).passages, [])
  }
})

test('tells quoted and cited passages apart', () => {
  const bare = COPY.slice(0, -1)
  assert.deepEqual(kinds(run(`${bare}.`, COPY)), ['copied'])
  assert.deepEqual(kinds(run(`${bare} (Aldbyani et al., 2025).`, COPY)), ['unmarked'])
  assert.deepEqual(kinds(run(`${bare} [12].`, COPY)), ['unmarked'])
  assert.deepEqual(kinds(run(`${bare}.¹²`, COPY)), ['unmarked'])
  assert.deepEqual(kinds(run(`They write: “${bare}.”`, COPY)), ['uncited'])
  assert.deepEqual(kinds(run(`They write: "${bare}" (Aldbyani et al., 2025, p. 4).`, COPY)), ['fine'])
  assert.deepEqual(kinds(run(`Aldbyani et al. (2025) write: ‘${bare}’.`, COPY)), ['fine'])
})

test('a citation of another sentence does not count', () => {
  assert.deepEqual(kinds(run(`Phones are everywhere (Khan, 2020). ${COPY} Sleep matters too (Lee, 2019).`, COPY)), ['copied'])
})

test('counts only open passages in the share, and leaves out the list of references', () => {
  const quote = `“${COPY}” (Khan, 2020).`
  assert.equal(run(quote, COPY).open, 0)
  const text = ['My own first thought about phones.', 'And a second one, longer than the first.', 'References', COPY]
  assert.deepEqual(run(text, COPY).passages, [])
})

test('reads cut words, accents and joined marks as the same word', () => {
  assert.deepEqual(words([{ text: 'well-being well-\nbeing wellbeing naïve naïve don’t don\'t' }]).map(({ word }) => word), ['wellbeing', 'wellbeing', 'wellbeing', 'naive', 'naive', 'dont', 'dont'])
})

test('works for texts in other scripts', () => {
  const urdu = 'نیند یادداشت کو مضبوط بنانے میں مرکزی کردار ادا کرتی ہے اور ایک رات کی کمی بھی نئی یادیں بنانے کی صلاحیت گھٹا دیتی ہے'
  assert.deepEqual(kinds(run(urdu, urdu)), ['copied'])
})

test('finds a passage that goes over a paragraph of the source, and names every source', () => {
  const [first, second] = [COPY.slice(0, 120), COPY.slice(120)]
  const result = run(COPY, 'Something else entirely.', [first, second], COPY)
  assert.equal(result.passages.length, 1)
  assert.deepEqual([result.passages[0].source, ...result.passages[0].also].sort(), [1, 2])
})

test('keeps usual phrases apart', () => {
  const result = run('All items were rated on a 6-point Likert scale by us.', 'Items rated on a 6-point Likert scale were added up.')
  assert.ok(result.passages.every(({ short }) => short))
  assert.equal(result.open, 0)
})
