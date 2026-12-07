/**
 * Pemeriksaan kontras WCAG dan target sentuh dari computed style asli.
 * Transisi dimatikan saat mengukur supaya tidak membaca warna tengah animasi.
 */

import { chromium } from 'playwright'
import { readFileSync } from 'node:fs'
import { extname, join } from 'node:path'

const ROOT = join(import.meta.dir, '..')
const DIST = join(ROOT, 'dist')
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
}

const server = Bun.serve({
  port: 4174,
  fetch(request) {
    const url = new URL(request.url)
    const file = join(DIST, url.pathname === '/' ? 'index.html' : url.pathname)
    try {
      return new Response(readFileSync(file), {
        headers: { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' },
      })
    } catch {
      return new Response(readFileSync(join(DIST, 'index.html')), {
        headers: { 'content-type': 'text/html; charset=utf-8' },
      })
    }
  },
})

const BASE_SELECTORS = [
  'body',
  '.brand-name',
  '.hostline-label',
  '.hostline-ip',
  '.panel-title',
  '.panel-meta',
  '.field-label',
  '.field-hint',
  '.tag',
  '.peer-name',
  '.peer-meta',
  '.dock-title',
  '.dock-count',
  '.empty-title',
  '.empty-hint',
  '.btn',
  '.btn--primary',
  '.alert--warning .alert-title',
  '.input',
]

const LIVE_SELECTORS = [
  '.share-name',
  '.share-path',
  '.share-port',
  '.share-pair code',
  '.log-time',
  '.log-text',
  '.log-kind',
  '.btn--danger',
  '.alert--danger',
  '.alert--danger .alert-title',
]

interface Row {
  selector: string
  missing?: boolean
  ratio?: number
  required?: number
  size?: number
  weight?: number
}

function measureInPage(selectors: string[]): {
  out: Row[]
  interactive: { tag: string; label: string; height: number }[]
} {
  const parse = (css: string | null) => {
    if (!css) return null
    const match = css.match(/rgba?\(([^)]+)\)/)
    if (!match || !match[1]) return null
    const parts = match[1].split(',').map((value) => parseFloat(value))
    return { r: parts[0] ?? 0, g: parts[1] ?? 0, b: parts[2] ?? 0, a: parts.length > 3 ? (parts[3] ?? 1) : 1 }
  }
  const channel = (value: number) => {
    const v = value / 255
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
  }
  const luminance = (color: { r: number; g: number; b: number }) =>
    0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b)
  const contrast = (a: { r: number; g: number; b: number }, b: { r: number; g: number; b: number }) => {
    const first = luminance(a)
    const second = luminance(b)
    const high = Math.max(first, second)
    const low = Math.min(first, second)
    return (high + 0.05) / (low + 0.05)
  }
  const effectiveBackground = (element: Element) => {
    const stack: { r: number; g: number; b: number; a: number }[] = []
    let node: Element | null = element
    while (node) {
      const color = parse(getComputedStyle(node).backgroundColor)
      if (color && color.a > 0) {
        stack.push(color)
        if (color.a === 1) break
      }
      node = node.parentElement
    }
    let result = { r: 255, g: 255, b: 255 }
    for (let index = stack.length - 1; index >= 0; index -= 1) {
      const layer = stack[index]!
      result = {
        r: layer.r * layer.a + result.r * (1 - layer.a),
        g: layer.g * layer.a + result.g * (1 - layer.a),
        b: layer.b * layer.a + result.b * (1 - layer.a),
      }
    }
    return result
  }

  const out: Row[] = []
  for (const selector of selectors) {
    const element = document.querySelector(selector)
    if (!element) {
      out.push({ selector, missing: true })
      continue
    }
    const style = getComputedStyle(element)
    const text = parse(style.color)
    const background = effectiveBackground(element)
    const size = parseFloat(style.fontSize)
    const weight = parseInt(style.fontWeight, 10) || 400
    const large = size >= 24 || (size >= 18.66 && weight >= 700)
    out.push({
      selector,
      ratio: text ? Math.round(contrast(text, background) * 100) / 100 : 0,
      required: large ? 3 : 4.5,
      size,
      weight,
    })
  }

  const interactive = Array.from(document.querySelectorAll('button, input, select'))
    .filter((element) => element.getBoundingClientRect().width > 0)
    .map((element) => ({
      tag: element.tagName.toLowerCase(),
      label: (element.getAttribute('aria-label') || element.textContent || element.id || '').trim().slice(0, 40),
      height: Math.round(element.getBoundingClientRect().height),
    }))
  return { out, interactive }
}

const failures: string[] = []

function report(label: string, rows: Row[]) {
  console.log(`\n=== ${label} ===`)
  for (const row of rows) {
    if (row.missing) {
      console.log(`  SKIP ${row.selector} (tidak ada di layar ini)`)
      continue
    }
    const ok = (row.ratio ?? 0) >= (row.required ?? 4.5)
    console.log(
      `  ${ok ? 'PASS' : 'FAIL'} ${row.selector} rasio ${row.ratio} (min ${row.required}), ${row.size}px/${row.weight}`,
    )
    if (!ok) failures.push(`${label} ${row.selector} kontras ${row.ratio} < ${row.required}`)
  }
}

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, colorScheme: 'dark' })
await page.goto('http://127.0.0.1:4174/', { waitUntil: 'networkidle' })
await page.addStyleTag({
  content: '*,*::before,*::after{transition:none !important;animation:none !important}',
})

for (const theme of ['graphite', 'paper'] as const) {
  await page.waitForFunction((value) => document.documentElement.dataset.theme === value, theme)
  const result = await page.evaluate(measureInPage, BASE_SELECTORS)
  report(`tema ${theme}`, result.out)
  if (theme === 'graphite') await page.getByRole('button', { name: /^Tema saat ini/ }).click()
}

await page.getByRole('button', { name: /^Tema saat ini/ }).click()
await page.waitForFunction(() => document.documentElement.dataset.theme === 'graphite')

await page.getByRole('button', { name: 'Tambah folder' }).click()
await page.waitForSelector('[role="dialog"]')
await page.getByRole('button', { name: 'Tambahkan' }).click()
await page.waitForSelector('.share-card')
await page.locator('.share-card').getByRole('button', { name: 'Mulai' }).click()
await page.waitForSelector('.unc-box code', { timeout: 5000 })
const live = await page.evaluate(measureInPage, LIVE_SELECTORS)
report('sesi berjalan (graphite)', live.out)

await page.locator('.alert--warning').getByRole('button', { name: 'Aktifkan layanan' }).click()
await page.waitForSelector('.alert--danger', { timeout: 5000 })
const danger = await page.evaluate(measureInPage, ['.alert--danger', '.alert--danger .alert-title'])
report('galat WebClient (graphite)', danger.out)

await page.setViewportSize({ width: 390, height: 844 })
await page.waitForTimeout(250)
const mobile = await page.evaluate(measureInPage, BASE_SELECTORS)
console.log('\n=== target sentuh mobile (min 44px) ===')
for (const item of mobile.interactive) {
  const ok = item.height >= 44
  console.log(`  ${ok ? 'PASS' : 'FAIL'} ${item.tag} "${item.label}" tinggi ${item.height}px`)
  if (!ok) failures.push(`mobile target ${item.tag} "${item.label}" ${item.height}px < 44px`)
}

await browser.close()
server.stop()

if (failures.length > 0) {
  console.error(`\nGAGAL ${failures.length}:`)
  for (const failure of failures) console.error(`  - ${failure}`)
  process.exit(1)
}
console.log('\ncheck-contrast: PASS')
