// Makes small PDF files for the tests.
import { deflateSync } from 'node:zlib'

const stream = (text, dict = '') => { const data = deflateSync(Buffer.from(text, 'latin1')); return `<< /Length ${data.length} /Filter /FlateDecode ${dict}>>\nstream\n${data.toString('latin1')}\nendstream` }
/** pages: a list of drawing commands; font: the objects of the font, which is number 5 */
export function makePdf(pages, font = ['<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'], trailer = '') {
  const objects = { 1: '<< /Type /Catalog /Pages 2 0 R >>', 2: `<< /Type /Pages /Count ${pages.length} /MediaBox [0 0 600 800] /Resources << /Font << /F1 5 0 R >> >> /Kids [${pages.map((_, i) => `${100 + i * 2} 0 R`).join(' ')}] >>` }
  font.forEach((one, i) => { objects[5 + i] = one })
  pages.forEach((commands, i) => { objects[100 + i * 2] = `<< /Type /Page /Parent 2 0 R /Contents ${101 + i * 2} 0 R >>`; objects[101 + i * 2] = stream(commands) })
  const text = `%PDF-1.5\n${Object.entries(objects).map(([n, body]) => `${n} 0 obj\n${body}\nendobj\n`).join('')}trailer\n<< /Root 1 0 R ${trailer}>>\n%%EOF`
  const all = Buffer.from(text, 'latin1')
  return all.buffer.slice(all.byteOffset, all.byteOffset + all.length)
}
export const line = (x, y, text, size = 10) => `BT /F1 ${size} Tf ${x} ${y} Td (${text.replace(/[()\\]/g, '\\$&')}) Tj ET\n`
export { stream }
