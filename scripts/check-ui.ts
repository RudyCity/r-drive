/**
 * Pemeriksa aturan UI r-drive: dipakai `bun run check:ui`.
 * Gagal (exit 1) bila menemukan em dash, kata terlarang antislop,
 * atau nilai warna langsung di luar file token dan tema.
 */

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const ROOT = join(import.meta.dir, '..')
const SRC = join(ROOT, 'src')

const FORBIDDEN_COPY = [
  'seamless',
  'revolutionary',
  'next generation',
  'cutting edge',
  'effortless',
  'game changer',
  'ai powered',
  'get started',
  'learn more',
]

const ALLOW_DIRECT_COLOR = new Set(['tokens.css', 'themes.css'])

interface Problem {
  file: string
  line: number
  message: string
}

const problems: Problem[] = []

function walk(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) out.push(...walk(full))
    else out.push(full)
  }
  return out
}

for (const file of walk(SRC)) {
  if (!/\.(tsx?|css)$/.test(file)) continue
  const rel = relative(ROOT, file).replace(/\\/g, '/')
  const text = readFileSync(file, 'utf8')
  const lines = text.split(/\r?\n/)

  for (const [index, line] of lines.entries()) {
    const number = index + 1

    if (line.includes('\u2014')) {
      problems.push({ file: rel, line: number, message: 'em dash dilarang (R-02)' })
    }

    const lower = line.toLowerCase()
    for (const word of FORBIDDEN_COPY) {
      if (lower.includes(word)) {
        problems.push({ file: rel, line: number, message: `kata terlarang "${word}" (R-15/R-16)` })
      }
    }

    const cssFile = file.endsWith('.css')
    const base = rel.split('/').pop() ?? ''
    if (cssFile && !ALLOW_DIRECT_COLOR.has(base) && /#[0-9a-fA-F]{3,8}\b/.test(line)) {
      problems.push({ file: rel, line: number, message: 'nilai hex langsung, pakai token tema' })
    }
    if (cssFile && !ALLOW_DIRECT_COLOR.has(base) && /rgba?\(/.test(line)) {
      problems.push({ file: rel, line: number, message: 'rgba() langsung, pakai token tema' })
    }

    if (line.includes('outline: none') && !text.includes('box-shadow')) {
      problems.push({ file: rel, line: number, message: 'outline dihapus tanpa pengganti fokus (R-32)' })
    }
  }
}

if (problems.length === 0) {
  console.log('check-ui: PASS, tidak ada pelanggaran teks atau warna.')
  process.exit(0)
}

for (const problem of problems) {
  console.error(`${problem.file}:${problem.line} ${problem.message}`)
}
console.error(`check-ui: FAIL, ${problems.length} temuan.`)
process.exit(1)
