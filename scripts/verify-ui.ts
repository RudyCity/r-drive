/**
 * Verifikasi UI r-drive di browser sungguhan (mode demo, tanpa backend Tauri).
 * Menjalankan dist/ lewat server statis Bun, lalu mengklik tiap kontrol:
 * share, stop, dialog Escape, pasang drive, lepas drive, tema, dan layar mobile.
 * Keluaran: baris PASS/FAIL, screenshot di verification/, exit 1 bila ada FAIL.
 */

import { chromium } from 'playwright'
import { mkdirSync, readFileSync } from 'node:fs'
import { extname, join } from 'node:path'

const ROOT = join(import.meta.dir, '..')
const DIST = join(ROOT, 'dist')
const OUT = join(ROOT, 'verification')
mkdirSync(OUT, { recursive: true })

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
}

const server = Bun.serve({
  port: 4173,
  fetch(request) {
    const url = new URL(request.url)
    const relative = url.pathname === '/' ? '/index.html' : url.pathname
    const file = join(DIST, relative)
    try {
      const body = readFileSync(file)
      return new Response(body, {
        headers: { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' },
      })
    } catch {
      return new Response(readFileSync(join(DIST, 'index.html')), {
        headers: { 'content-type': 'text/html; charset=utf-8' },
      })
    }
  },
})

interface Result {
  name: string
  ok: boolean
  detail: string
}

const results: Result[] = []

function record(name: string, ok: boolean, detail: string) {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name} :: ${detail}`)
}

async function step(name: string, action: () => Promise<string>) {
  try {
    const detail = await action()
    record(name, true, detail)
  } catch (error) {
    record(name, false, error instanceof Error ? error.message : String(error))
  }
}

const browser = await chromium.launch()
const context = await browser.newContext({
  viewport: { width: 1280, height: 800 },
  colorScheme: 'dark',
  permissions: ['clipboard-read', 'clipboard-write'],
})
const page = await context.newPage()

const consoleErrors: string[] = []
page.on('console', (message) => {
  if (message.type() === 'error') consoleErrors.push(message.text())
})
page.on('pageerror', (error) => consoleErrors.push(`pageerror: ${error.message}`))

await page.goto('http://127.0.0.1:4173/', { waitUntil: 'networkidle' })

await step('Muat aplikasi', async () => {
  await page.waitForSelector('.brand-name')
  const title = await page.title()
  const brand = (await page.textContent('.brand-name'))?.trim()
  if (title !== 'r-drive') throw new Error(`judul dokumen "${title}"`)
  if (!brand?.includes('r')) throw new Error('lockup merek tidak tampil')
  return `title=${title} brand=${brand}`
})

await step('Title bar kustom dan kontrol jendela tampil', async () => {
  const bar = page.locator('header[data-titlebar="custom"]')
  if ((await bar.count()) !== 1) throw new Error('title bar kustom tidak ada')
  const controls = page.locator('[data-window-controls] button')
  const count = await controls.count()
  if (count !== 3) throw new Error(`jumlah kontrol ${count}`)
  const labels = await controls.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-label') ?? ''))
  if (labels.join('|') !== 'Perkecil jendela|Perbesar jendela|Tutup jendela') {
    throw new Error(`label ${labels.join('|')}`)
  }
  const disabled = await controls.evaluateAll((nodes) => nodes.every((node) => node.hasAttribute('disabled')))
  if (!disabled) throw new Error('kontrol aktif di mode demo')
  return '3 kontrol jendela, nonaktif di demo'
})

await step('Kontrol jendela memanggil IPC di mode desktop', async () => {
  const desktop = await context.newPage()
  await desktop.addInitScript(() => {
    const calls: string[] = []
    const win = window as unknown as {
      __rdCalls: string[]
      __TAURI_INTERNALS__: Record<string, unknown>
      __TAURI_EVENT_PLUGIN_INTERNALS__: Record<string, unknown>
    }
    win.__rdCalls = calls
    win.__TAURI_INTERNALS__ = {
      metadata: {
        currentWindow: { label: 'main' },
        currentWebview: { label: 'main', windowLabel: 'main' },
      },
      transformCallback: () => 1,
      unregisterCallback: () => undefined,
      invoke: async (command: string) => {
        calls.push(command)
        if (command === 'platform_info') {
          return {
            hostname: 'PC-UJI',
            addresses: ['192.168.1.9'],
            webClientRunning: true,
            webClientStartType: 'automatic',
            backend: 'tauri',
            version: '0.1.0',
            os: 'windows',
          }
        }
        if (command === 'list_peers') return []
        if (command === 'share_status') return null
        if (command === 'list_mounts') return []
        if (command === 'plugin:window|is_maximized') return false
        return null
      },
    }
    win.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => undefined }
  })

  await desktop.goto('http://127.0.0.1:4173/', { waitUntil: 'networkidle' })
  await desktop.waitForSelector('.brand-name')
  const controls = desktop.locator('[data-window-controls] button')
  const disabled = await controls.evaluateAll((nodes) => nodes.every((node) => node.hasAttribute('disabled')))
  if (disabled) throw new Error('kontrol tetap nonaktif di mode desktop')
  await controls.nth(0).click()
  await controls.nth(1).click()
  await controls.nth(2).click()
  const calls = await desktop.evaluate(() => (window as unknown as { __rdCalls: string[] }).__rdCalls)
  for (const expected of ['plugin:window|minimize', 'plugin:window|toggle_maximize', 'plugin:window|close']) {
    if (!calls.includes(expected)) throw new Error(`${expected} tidak terpanggil`)
  }
  await desktop.close()
  return 'minimize, toggle maximize, close terpanggil lewat IPC'
})

await step('Status WebDAV dan mode demo terbaca', async () => {
  const tags = await page.locator('.topbar-actions .tag').allTextContents()
  const text = tags.join(' | ')
  if (!text.includes('mode demo')) throw new Error(`tag: ${text}`)
  if (!text.includes('WebDAV belum aktif')) throw new Error(`tag: ${text}`)
  return `tag: ${text}`
})

await step('Panel bagikan siap dengan nilai awal', async () => {
  const folder = await page.inputValue('#share-folder').catch(() => '')
  const port = await page.inputValue('#share-port')
  if (port !== '8020') throw new Error(`port awal ${port}`)
  return `port=${port} folder=${folder || '(kontrol pilih folder)'}`
})

await step('Mulai bagikan menghasilkan sesi', async () => {
  await page.getByRole('button', { name: 'Mulai bagikan' }).click()
  await page.waitForSelector('.unc-box code', { timeout: 5000 })
  const unc = (await page.textContent('.unc-box code'))?.trim() ?? ''
  if (!unc.startsWith('\\\\')) throw new Error(`alamat UNC "${unc}"`)
  return `unc=${unc}`
})

await page.screenshot({ path: join(OUT, 'share-live-dark.png'), fullPage: true })

await step('Salin alamat memberi umpan balik', async () => {
  const copy = page.getByRole('button', { name: 'Salin' }).first()
  await copy.click()
  await page.waitForFunction(() => {
    const buttons = Array.from(document.querySelectorAll('.unc-box button'))
    return buttons.some((button) => button.textContent?.includes('Tersalin'))
  }, undefined, { timeout: 4000 })
  return 'tombol berubah menjadi "Tersalin"'
})

await step('Dialog hentikan bisa ditutup Escape', async () => {
  await page.getByRole('button', { name: 'Hentikan sesi' }).click()
  await page.waitForSelector('[role="dialog"]')
  const focused = await page.evaluate(() => document.activeElement?.textContent?.trim() ?? '')
  if (focused !== 'Batal') throw new Error(`fokus awal "${focused}"`)
  await page.keyboard.press('Escape')
  await page.waitForSelector('[role="dialog"]', { state: 'detached' })
  return 'fokus ke Batal, Escape menutup dialog'
})

await page.screenshot({ path: join(OUT, 'dialog-stop.png'), fullPage: true })

await step('Hentikan sesi mengosongkan panel', async () => {
  await page.getByRole('button', { name: 'Hentikan sesi' }).click()
  await page.getByRole('button', { name: 'Ya, hentikan' }).click()
  await page.waitForSelector('.unc-box', { state: 'detached', timeout: 5000 })
  const back = await page.getByRole('button', { name: 'Mulai bagikan' }).isVisible()
  if (!back) throw new Error('form tidak kembali')
  return 'form kembali ke keadaan awal'
})

await step('Daftar share terdeteksi tampil', async () => {
  await page.waitForSelector('.peer', { timeout: 5000 })
  const peers = await page.locator('.peer').count()
  const names = await page.locator('.peer-name').allTextContents()
  if (peers < 1) throw new Error('daftar peer kosong')
  return `${peers} peer: ${names.join(', ')}`
})

await step('Tombol Pakai mengisi kolom pemasangan', async () => {
  await page.locator('.peer').first().getByRole('button', { name: 'Pakai' }).click()
  const host = await page.inputValue('#mount-host')
  const token = await page.inputValue('#mount-token')
  if (host.length === 0 || token.length === 0) throw new Error('kolom tidak terisi')
  return `host=${host} token=${token}`
})

await step('Tempel alamat lengkap mengisi kolom', async () => {
  await page.fill('#mount-address', '\\\\192.168.1.44@8020\\tokenabc')
  await page.getByRole('button', { name: 'Isi kolom' }).click()
  const host = await page.inputValue('#mount-host')
  const token = await page.inputValue('#mount-token')
  if (host !== '192.168.1.44' || token !== 'tokenabc') throw new Error(`host=${host} token=${token}`)
  return `host=${host} token=${token}`
})

await step('Validasi port menolak nilai tidak sah', async () => {
  await page.fill('#mount-port', '80')
  const disabled = await page.getByRole('button', { name: 'Pasang drive' }).isDisabled()
  const invalid = await page.locator('#mount-port[aria-invalid="true"]').count()
  if (!disabled) throw new Error('tombol tetap aktif')
  if (invalid !== 1) throw new Error('aria-invalid tidak diatur')
  await page.fill('#mount-port', '8020')
  return 'tombol nonaktif dan aria-invalid aktif'
})

await step('Pasang drive berhasil dan muncul di daftar', async () => {
  await page.getByRole('button', { name: 'Pasang drive' }).click()
  await page.waitForSelector('.alert--success', { timeout: 5000 })
  await page.waitForFunction(() => document.body.innerText.includes('Drive terpasang di PC ini'), undefined, {
    timeout: 5000,
  })
  const mounted = await page.locator('.peer-meta').filter({ hasText: '@8020' }).count()
  if (mounted < 1) throw new Error('drive tidak tercatat')
  return 'alert sukses dan baris drive terpasang muncul'
})

await step('Lepas drive menghapus pemetaan', async () => {
  const row = page.locator('.peer').filter({ hasText: 'terpasang' }).first()
  const target = page.locator('.peer').last().getByRole('button', { name: 'Lepas' })
  await target.click().catch(() => row.getByRole('button', { name: 'Lepas' }).click())
  await page.waitForFunction(() => !document.body.innerText.includes('Drive terpasang di PC ini'), undefined, {
    timeout: 5000,
  })
  return 'baris drive terpasang hilang'
})

await step('Layanan WebClient menampilkan peringatan dan aksi', async () => {
  const warning = page.locator('.alert--warning').filter({ hasText: 'Layanan WebDAV Windows belum jalan' })
  if ((await warning.count()) === 0) throw new Error('peringatan tidak tampil')
  await warning.getByRole('button', { name: 'Aktifkan layanan' }).click()
  await page.waitForSelector('.alert--danger', { timeout: 5000 })
  return 'aksi menampilkan pesan mode demo'
})

await step('Status layanan tampil di panel', async () => {
  const panel = page.locator('.panel').filter({ hasText: 'Pasang sebagai drive' })
  const text = (await panel.innerText()).replace(/\s+/g, ' ')
  if (!text.includes('startup manual')) throw new Error(`label startup tidak ada: ${text.slice(0, 120)}`)
  if (!text.includes('Periksa ulang')) throw new Error('tombol Periksa ulang tidak ada')
  return 'label startup manual dan tombol Periksa ulang tersedia'
})

await step('Periksa ulang memberi umpan balik', async () => {
  await page.getByRole('button', { name: 'Periksa ulang' }).click()
  await page.waitForFunction(() => document.body.innerText.includes('Status layanan diperiksa ulang.'), undefined, {
    timeout: 5000,
  })
  return 'pesan konfirmasi muncul'
})

await step('Layanan disabled memandu lewat kebijakan', async () => {
  await page.goto('http://127.0.0.1:4173/?webclient=disabled', { waitUntil: 'networkidle' })
  await page.waitForSelector('.brand-name')
  const alert = page.locator('.alert--warning').filter({ hasText: 'Layanan WebDAV dimatikan oleh kebijakan' })
  if ((await alert.count()) === 0) throw new Error('peringatan kebijakan tidak tampil')
  if ((await alert.getByRole('button').count()) !== 0) throw new Error('aksi muncul padahal disabled')
  const chip = await page.locator('.topbar-actions').innerText()
  if (!chip.includes('WebDAV belum aktif')) throw new Error(`chip: ${chip}`)
  return 'tanpa tombol aksi, chip belum aktif'
})

await step('Layanan berjalan manual menawarkan jadikan otomatis', async () => {
  await page.goto('http://127.0.0.1:4173/?webclient=running-manual', { waitUntil: 'networkidle' })
  await page.waitForSelector('.brand-name')
  const alert = page.locator('.alert--warning').filter({ hasText: 'Layanan berjalan, tapi tidak otomatis' })
  if ((await alert.count()) === 0) throw new Error('peringatan manual tidak tampil')
  const chip = await page.locator('.topbar-actions').innerText()
  if (!chip.includes('WebDAV aktif')) throw new Error(`chip: ${chip}`)
  await alert.getByRole('button', { name: 'Jadikan otomatis' }).click()
  await page.waitForSelector('.alert--danger', { timeout: 5000 })
  return 'tombol Jadikan otomatis ada dan bereaksi'
})

await step('Mulai ulang layanan ditolak sopan di mode demo', async () => {
  const close = page.getByRole('button', { name: 'Tutup', exact: true })
  if ((await close.count()) > 0) await close.click()
  await page.getByRole('button', { name: 'Mulai ulang' }).click()
  await page.waitForSelector('.alert--danger', { timeout: 5000 })
  const text = (await page.locator('.alert--danger').innerText()).replace(/\s+/g, ' ')
  if (!text.includes('aksi layanan')) throw new Error(`pesan: ${text}`)
  return text.slice(0, 80)
})

await step('Hentikan layanan membuka konfirmasi dan Escape menutup', async () => {
  await page.getByRole('button', { name: 'Hentikan', exact: true }).click()
  await page.waitForSelector('[role="dialog"]')
  const title = (await page.locator('#stop-service-title').innerText()).trim()
  await page.keyboard.press('Escape')
  await page.waitForSelector('[role="dialog"]', { state: 'detached' })
  return `dialog "${title}" ditutup Escape`
})

await step('Kembali ke status awal panel', async () => {
  await page.goto('http://127.0.0.1:4173/', { waitUntil: 'networkidle' })
  await page.waitForSelector('.alert--warning')
  return 'halaman default siap untuk uji tema'
})

await step('Ganti tema mengubah token warna', async () => {
  const before = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
  await page.getByRole('button', { name: /^Tema saat ini/ }).click()
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'paper')
  const after = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
  const text = await page.evaluate(() => getComputedStyle(document.body).color)
  if (before === after) throw new Error(`warna sama: ${before} / ${after}`)
  return `latar ${before} menjadi ${after}, teks ${text}`
})

await page.screenshot({ path: join(OUT, 'desktop-light.png'), fullPage: true })

await step('Tema gelap kembali aktif', async () => {
  await page.getByRole('button', { name: /^Tema saat ini/ }).click()
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'graphite')
  return 'data-theme=graphite'
})

await page.screenshot({ path: join(OUT, 'desktop-dark.png'), fullPage: true })

await step('Navigasi keyboard menampilkan fokus', async () => {
  await page.keyboard.press('Tab')
  const ring = await page.evaluate(() => {
    const active = document.activeElement
    if (!active) return 'tanpa fokus'
    const style = getComputedStyle(active)
    return style.boxShadow
  })
  if (ring === 'none' || ring === '' || ring === 'tanpa fokus') throw new Error(`fokus "${ring}"`)
  return `box-shadow fokus: ${ring}`
})

await step('Layar mobile tanpa overflow horizontal', async () => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(300)
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }))
  if (metrics.scrollWidth > metrics.innerWidth + 1) {
    throw new Error(`overflow: scrollWidth ${metrics.scrollWidth} > ${metrics.innerWidth}`)
  }
  await page.screenshot({ path: join(OUT, 'mobile-dark.png'), fullPage: true })
  return `scrollWidth=${metrics.scrollWidth} innerWidth=${metrics.innerWidth}`
})

await step('Tidak ada error konsol', async () => {
  if (consoleErrors.length > 0) throw new Error(consoleErrors.join(' | '))
  return '0 error'
})

await browser.close()
server.stop()

const failed = results.filter((result) => !result.ok)
console.log(`\nverifikasi: ${results.length - failed.length}/${results.length} lulus`)
console.log(`screenshot: ${OUT}`)
if (failed.length > 0) {
  console.error('GAGAL:')
  for (const item of failed) console.error(`  - ${item.name}: ${item.detail}`)
  process.exit(1)
}
