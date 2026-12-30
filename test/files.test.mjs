import assert from 'node:assert/strict'
import { test } from 'node:test'
import { docxBlocks } from '../lib/docx.mjs'
import { pdfBlocks } from '../lib/pdf.mjs'
import { makeDocx, word } from './docx.mjs'
import { line, makePdf } from './pdf.mjs'

test('reads a Word file paragraph by paragraph', async () => {
  assert.deepEqual(await docxBlocks(makeDocx({ 'word/document.xml': word(['First & last.', '', 'Second.']) })), [{ text: 'First & last.' }, { text: 'Second.' }])
})

test('reads a PDF with page numbers, and puts lines together', async () => {
  const blocks = await pdfBlocks(makePdf([
    line(50, 700, 'The first line of a paragraph goes on in the se-') + line(50, 688, 'cond line and stops.') + line(50, 650, 'A new paragraph after a gap.') + line(300, 20, '1'),
    line(50, 700, 'This stands on the second page of the file.') + line(300, 20, '2'),
  ]))
  assert.deepEqual(blocks.map(({ page }) => page), [1, 1, 2])
  assert.equal(blocks[0].text, 'The first line of a paragraph goes on in the second line and stops.')
  assert.equal(blocks[1].text, 'A new paragraph after a gap.')
})

test('says what is wrong with a file it cannot read', async () => {
  await assert.rejects(pdfBlocks(makePdf(['0 0 10 10 re f'])), /no text/)
  await assert.rejects(pdfBlocks(makePdf([line(50, 700, 'x')], undefined, '/Encrypt 9 0 R ')), /locked/)
  await assert.rejects(docxBlocks(new TextEncoder().encode('hello, this is no Word file at all').buffer), /not a Word file/)
})
