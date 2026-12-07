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
        if (command === 'share_status') return []
        if (command === 'list_mounts') return []
        if (command === 'take_share_requests') return []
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

await step('Panel bagikan menampilkan manajer folder kosong', async () => {
  const empty = page.locator('.empty').filter({ hasText: 'Belum ada folder' })
  if ((await empty.count()) === 0) throw new Error('empty state manajer tidak tampil')
  const meta = await page.locator('.panel').first().locator('.panel-meta').textContent()
  if (meta?.trim() !== 'belum ada folder') throw new Error(`meta "${meta}"`)
  return 'manajer tampil dengan daftar kosong'
})

await step('Tambah folder mengisi daftar dengan status berhenti', async () => {
  await page.getByRole('button', { name: 'Tambah folder' }).click()
  await page.waitForSelector('[role="dialog"]')
  const port = await page.inputValue('#share-port')
  if (port !== '8020') throw new Error(`port awal ${port}`)
  await page.getByRole('button', { name: 'Tambahkan' }).click()
  await page.waitForSelector('.share-card')
  const text = await page.locator('.share-card').innerText()
  if (!text.includes('berhenti')) throw new Error('status kartu bukan berhenti')
  const meta = await page.locator('.panel').first().locator('.panel-meta').textContent()
  if (!meta?.includes('1 folder')) throw new Error(`meta "${meta}"`)
  return `port=${port} status=berhenti`
})

await step('Mulai membagikan folder pertama', async () => {
  await page.locator('.share-card').getByRole('button', { name: 'Mulai' }).click()
  await page.waitForSelector('.share-card .unc-box code', { timeout: 5000 })
  const unc = (await page.locator('.share-card .unc-box code').first().textContent())?.trim() ?? ''
  if (!unc.startsWith('\\\\')) throw new Error(`alamat UNC "${unc}"`)
  return `unc=${unc}`
})

await page.screenshot({ path: join(OUT, 'share-live-dark.png'), fullPage: true })

await step('Folder kedua ditambahkan dari dialog', async () => {
  await page.getByRole('button', { name: 'Tambah folder' }).click()
  await page.waitForSelector('[role="dialog"]')
  const port = await page.inputValue('#share-port')
  if (port !== '8021') throw new Error(`port berikutnya ${port}`)
  await page.getByRole('button', { name: 'Pilih folder' }).click()
  await page.waitForFunction(
    () => document.querySelector('[role="dialog"] .path-display')?.textContent?.includes('arsip'),
    undefined,
    { timeout: 5000 },
  )
  await page.getByRole('button', { name: 'Tambahkan' }).click()
  await page.waitForFunction(() => document.querySelectorAll('.share-card').length === 2, undefined, {
    timeout: 5000,
  })
  return `folder kedua ditambahkan di port ${port}`
})

await step('Ubah folder mengganti path, port, dan mode', async () => {
  await page.locator('.share-card').nth(1).getByRole('button', { name: 'Ubah' }).click()
  await page.waitForSelector('[role="dialog"]')
  const title = (await page.locator('#folder-dialog-title').textContent())?.trim()
  if (title !== 'Ubah folder') throw new Error(`judul dialog "${title}"`)
  await page.getByRole('button', { name: 'Pilih folder' }).click()
  await page.waitForFunction(
    () => document.querySelector('[role="dialog"] .path-display')?.textContent?.includes('media'),
    undefined,
    { timeout: 5000 },
  )
  await page.fill('#share-port', '8030')
  await page.getByRole('switch', { name: 'Hanya baca' }).click()
  await page.getByRole('button', { name: 'Simpan', exact: true }).click()
  await page.waitForSelector('[role="dialog"]', { state: 'detached' })
  const text = await page.locator('.share-card').nth(1).innerText()
  if (!text.includes('media') || !text.includes(':8030') || !text.includes('hanya baca')) {
    throw new Error(`kartu: ${text.slice(0, 160)}`)
  }
  await page.waitForFunction(
    () => {
      const raw = window.localStorage.getItem('rdrive.presets')
      if (!raw) return false
      const presets = JSON.parse(raw) as Record<string, { port?: number; readOnly?: boolean }>
      return Object.values(presets).some(
        (preset) => preset.port === 8030 && preset.readOnly === true,
      )
    },
    undefined,
    { timeout: 5000 },
  )
  return 'path media, port 8030, hanya baca, preset tersimpan'
})

await step('Mulai folder kedua', async () => {
  await page.locator('.share-card').nth(1).getByRole('button', { name: 'Mulai' }).click()
  await page.waitForFunction(
    () => document.querySelectorAll('.share-card .unc-box').length === 2,
    undefined,
    { timeout: 5000 },
  )
  const ports = await page.locator('.share-port').allTextContents()
  return `dua folder aktif di ${ports.join(', ')}`
})

await step('Salin alamat memberi umpan balik', async () => {
  const card = page.locator('.share-card').first()
  await card.locator('.unc-box').getByRole('button', { name: 'Salin' }).click()
  await page.waitForFunction(
    () => {
      const first = document.querySelector('.share-card')
      return Array.from(first?.querySelectorAll('button') ?? []).some((button) =>
        button.textContent?.includes('Tersalin'),
      )
    },
    undefined,
    { timeout: 4000 },
  )
  return 'tombol berubah menjadi "Tersalin"'
})

await step('Dialog hentikan bisa ditutup Escape', async () => {
  await page.locator('.share-card').first().getByRole('button', { name: 'Hentikan' }).click()
  await page.waitForSelector('[role="dialog"]')
  const focused = await page.evaluate(() => document.activeElement?.textContent?.trim() ?? '')
  if (focused !== 'Batal') throw new Error(`fokus awal "${focused}"`)
  await page.keyboard.press('Escape')
  await page.waitForSelector('[role="dialog"]', { state: 'detached' })
  return 'fokus ke Batal, Escape menutup dialog'
})

await page.screenshot({ path: join(OUT, 'dialog-stop.png'), fullPage: true })

await step('Hentikan folder menyisakan kartu di daftar', async () => {
  await page
    .locator('.share-card')
    .filter({ hasText: ':8020' })
    .getByRole('button', { name: 'Hentikan' })
    .click()
  await page.getByRole('button', { name: 'Ya, hentikan' }).click()
  await page.waitForFunction(
    () =>
      document.querySelectorAll('.share-card').length === 2 &&
      document.querySelectorAll('.share-card .unc-box').length === 1,
    undefined,
    { timeout: 5000 },
  )
  const text = await page.locator('.share-card').filter({ hasText: ':8020' }).innerText()
  if (!text.includes('berhenti')) throw new Error('kartu tidak berstatus berhenti')
  return 'kartu tetap ada dengan status berhenti'
})

await step('Folder berhenti bisa dimulai lagi', async () => {
  await page
    .locator('.share-card')
    .filter({ hasText: ':8020' })
    .getByRole('button', { name: 'Mulai' })
    .click()
  await page.waitForFunction(
    () => document.querySelectorAll('.share-card .unc-box').length === 2,
    undefined,
    { timeout: 5000 },
  )
  return 'dua sesi berjalan lagi'
})

await step('Hapus folder menghentikan lalu menghapus dari daftar', async () => {
  await page
    .locator('.share-card')
    .filter({ hasText: ':8030' })
    .getByRole('button', { name: 'Hapus' })
    .click()
  await page.getByRole('button', { name: 'Ya, hapus' }).click()
  await page.waitForFunction(() => document.querySelectorAll('.share-card').length === 1, undefined, {
    timeout: 5000,
  })
  return 'satu folder tersisa'
})

await step('Hentikan folder terakhir tetap di daftar', async () => {
  await page.locator('.share-card').getByRole('button', { name: 'Hentikan' }).click()
  await page.getByRole('button', { name: 'Ya, hentikan' }).click()
  await page.waitForFunction(
    () => document.querySelectorAll('.share-card .unc-box').length === 0,
    undefined,
    { timeout: 5000 },
  )
  return 'tidak ada sesi berjalan'
})

await step('Daftar folder bertahan setelah halaman dimuat ulang', async () => {
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForSelector('.share-card')
  const cards = await page.locator('.share-card').count()
  if (cards !== 1) throw new Error(`jumlah kartu ${cards}`)
  const text = await page.locator('.share-card').innerText()
  if (!text.includes('berhenti')) throw new Error('status setelah muat ulang bukan berhenti')
  const meta = await page.locator('.panel').first().locator('.panel-meta').textContent()
  if (!meta?.includes('1 folder')) throw new Error(`meta "${meta}"`)
  return 'folder tersimpan di localStorage'
})

await step('Hapus folder terakhir mengosongkan manajer', async () => {
  await page.locator('.share-card').getByRole('button', { name: 'Hapus' }).click()
  await page.getByRole('button', { name: 'Ya, hapus' }).click()
  await page.waitForSelector('.share-card', { state: 'detached', timeout: 5000 })
  const empty = page.locator('.empty').filter({ hasText: 'Belum ada folder' })
  if ((await empty.count()) === 0) throw new Error('empty state tidak kembali')
  return 'daftar kosong lagi'
})

await step('Preset pengaturan per path terisi otomatis', async () => {
  await page.evaluate((folder) => {
    window.localStorage.setItem(
      'rdrive.presets',
      JSON.stringify({
        [folder.toLowerCase()]: {
          port: 8040,
          readOnly: true,
          discoverable: false,
          allowedIps: ['192.168.1.77'],
        },
      }),
    )
  }, 'D:\\rudy')
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForSelector('.brand-name')
  await page.getByRole('button', { name: 'Tambah folder' }).click()
  await page.waitForSelector('[role="dialog"]')
  const port = await page.inputValue('#share-port')
  const readOnly = await page.getByRole('switch', { name: 'Hanya baca' }).getAttribute('aria-checked')
  const lan = await page.getByRole('switch', { name: 'Umumkan share ke LAN' }).getAttribute('aria-checked')
  const ips = await page.inputValue('#share-allow')
  if (port !== '8040' || readOnly !== 'true' || lan !== 'false' || !ips.includes('192.168.1.77')) {
    throw new Error(`port=${port} baca=${readOnly} lan=${lan} ip=${ips}`)
  }
  await page.getByRole('button', { name: 'Batal' }).click()
  await page.waitForSelector('[role="dialog"]', { state: 'detached' })
  return 'port 8040, hanya baca, LAN mati, IP preset terisi'
})

await step('Preset bernama bisa disimpan dan dipakai lintas folder', async () => {
  await page.getByRole('button', { name: 'Tambah folder' }).click()
  await page.waitForSelector('[role="dialog"]')
  await page.fill('#share-port', '8045')
  await page.fill('#preset-name', 'Arsip baca')
  await page.getByRole('button', { name: 'Simpan preset' }).click()
  await page.waitForFunction(() => document.querySelector('#preset-name')?.value === '')
  await page.getByRole('button', { name: 'Batal' }).click()
  await page.waitForSelector('[role="dialog"]', { state: 'detached' })

  await page.getByRole('button', { name: 'Tambah folder' }).click()
  await page.waitForSelector('[role="dialog"]')
  await page.locator('#folder-preset').click()
  await page.getByRole('option', { name: 'Arsip baca' }).click()
  const port = await page.inputValue('#share-port')
  const readOnly = await page.getByRole('switch', { name: 'Hanya baca' }).getAttribute('aria-checked')
  const lan = await page.getByRole('switch', { name: 'Umumkan share ke LAN' }).getAttribute('aria-checked')
  if (port !== '8045' || readOnly !== 'true' || lan !== 'false') {
    throw new Error(`port=${port} baca=${readOnly} lan=${lan}`)
  }
  await page.getByRole('button', { name: 'Batal' }).click()
  return 'preset bernama diterapkan ke folder lain'
})

await step('Kelola preset bisa dilihat dan dihapus', async () => {
  await page.getByRole('button', { name: 'Kelola preset' }).click()
  await page.waitForSelector('#preset-manager-title')
  const dialog = page.locator('[role="dialog"]').filter({ hasText: 'Kelola preset' })
  const text = (await dialog.innerText()).toLowerCase()
  if (!text.includes('arsip baca') || !text.includes('d:\\rudy')) {
    throw new Error(`isi dialog: ${text.slice(0, 160)}`)
  }
  await dialog
    .locator('.peer')
    .filter({ hasText: 'Arsip baca' })
    .getByRole('button', { name: 'Hapus' })
    .click()
  await page.waitForFunction(
    () => !document.querySelector('[role="dialog"]')?.textContent?.includes('Arsip baca'),
  )
  await dialog.getByRole('button', { name: 'Tutup' }).click()
  return 'preset bernama terlihat lalu terhapus'
})

await step('Impor dan ekspor preset lewat berkas JSON', async () => {
  await page.getByRole('button', { name: 'Kelola preset' }).click()
  await page.waitForSelector('#preset-manager-title')
  const dialog = page.locator('[role="dialog"]').filter({ hasText: 'Kelola preset' })
  await dialog.getByRole('button', { name: 'Impor' }).click()
  await page.waitForFunction(
    () => document.querySelector('[role="dialog"]')?.textContent?.includes('Impor uji'),
    undefined,
    { timeout: 5000 },
  )
  const imported = await dialog.innerText()
  if (!imported.includes('Impor selesai') || !imported.includes('d:\\impor')) {
    throw new Error(`isi setelah impor: ${imported.slice(0, 160)}`)
  }
  await dialog.getByRole('button', { name: 'Ekspor' }).click()
  await page.waitForFunction(
    () => document.querySelector('[role="dialog"]')?.textContent?.includes('diekspor'),
    undefined,
    { timeout: 5000 },
  )
  await dialog.getByRole('button', { name: 'Tutup' }).click()
  return 'impor menambah preset, ekspor memberi path'
})

await step('Interval cek folder bisa diatur dan tersimpan', async () => {
  await page.fill('#check-interval', '45')
  await page.locator('#check-interval').blur()
  if ((await page.inputValue('#check-interval')) !== '45') throw new Error('nilai tidak tersimpan')
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForSelector('#check-interval')
  if ((await page.inputValue('#check-interval')) !== '45') {
    throw new Error('nilai hilang setelah muat ulang')
  }
  return 'interval 45 detik tersimpan'
})

await step('Error Mulai tampil di kartu dengan tombol Coba lagi', async () => {
  await page.evaluate((folder) => {
    window.localStorage.setItem(
      'rdrive.folders',
      JSON.stringify([
        { id: 'gagal-1', folder, port: 8036, readOnly: false, discoverable: true, allowedIps: [] },
      ]),
    )
  }, 'D:\\gagal')
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForSelector('.share-card')
  await page.locator('.share-card').getByRole('button', { name: 'Mulai' }).click()
  await page.waitForSelector('.share-card .alert--danger', { timeout: 5000 })
  const text = await page.locator('.share-card .alert--danger').innerText()
  if (!text.includes('sengaja gagal')) throw new Error(`isi error "${text}"`)
  const global = await page.locator('.panel-body > .alert--danger').count()
  if (global !== 0) throw new Error('alert global ikut muncul')
  if ((await page.getByRole('button', { name: 'Coba lagi' }).count()) === 0) {
    throw new Error('tombol Coba lagi tidak ada')
  }
  return 'error di kartu, tombol Coba lagi ada'
})

await step('Coba lagi memulai folder yang gagal', async () => {
  await page.getByRole('button', { name: 'Coba lagi' }).click()
  await page.waitForSelector('.share-card .unc-box code', { timeout: 5000 })
  if ((await page.locator('.share-card .alert--danger').count()) !== 0) {
    throw new Error('error lama masih tampil')
  }
  return 'retry berhasil, error hilang'
})

await step('Hentikan dan hapus folder gagal', async () => {
  await page.locator('.share-card').getByRole('button', { name: 'Hentikan' }).click()
  await page.getByRole('button', { name: 'Ya, hentikan' }).click()
  await page.waitForSelector('[role="dialog"]', { state: 'detached' })
  await page.locator('.share-card').getByRole('button', { name: 'Hapus' }).click()
  await page.getByRole('button', { name: 'Ya, hapus' }).click()
  await page.waitForSelector('.share-card', { state: 'detached', timeout: 5000 })
  return 'folder gagal dibersihkan'
})

await step('Error kartu hilang otomatis setelah 10 detik', async () => {
  await page.evaluate((folder) => {
    window.localStorage.setItem(
      'rdrive.folders',
      JSON.stringify([
        { id: 'gagal-2', folder, port: 8037, readOnly: false, discoverable: true, allowedIps: [] },
      ]),
    )
  }, 'D:\\gagal2')
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForSelector('.share-card')
  await page.locator('.share-card').getByRole('button', { name: 'Mulai' }).click()
  await page.waitForSelector('.share-card .alert--danger', { timeout: 5000 })
  await page.waitForTimeout(11_000)
  if ((await page.locator('.share-card .alert--danger').count()) !== 0) {
    throw new Error('error belum hilang setelah 11 detik')
  }
  return 'error hilang otomatis'
})

await step('Hapus folder gagal kedua', async () => {
  await page.locator('.share-card').getByRole('button', { name: 'Hapus' }).click()
  await page.getByRole('button', { name: 'Ya, hapus' }).click()
  await page.waitForSelector('.share-card', { state: 'detached', timeout: 5000 })
  return 'daftar bersih'
})

await step('Folder hilang ditandai dan Mulai dinonaktifkan', async () => {
  await page.evaluate((folder) => {
    window.localStorage.setItem(
      'rdrive.folders',
      JSON.stringify([
        { id: 'missing-1', folder, port: 8035, readOnly: false, discoverable: true, allowedIps: [] },
      ]),
    )
  }, 'Z:\\hilang')
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForSelector('.share-card')
  await page.waitForFunction(() => document.body.innerText.includes('folder tidak ditemukan'), undefined, {
    timeout: 5000,
  })
  const start = page.locator('.share-card').getByRole('button', { name: 'Mulai' })
  if (!(await start.isDisabled())) throw new Error('tombol Mulai masih aktif')
  return 'tag muncul dan Mulai nonaktif'
})

await step('Hapus folder hilang membersihkan daftar', async () => {
  await page.locator('.share-card').getByRole('button', { name: 'Hapus' }).click()
  await page.getByRole('button', { name: 'Ya, hapus' }).click()
  await page.waitForSelector('.share-card', { state: 'detached', timeout: 5000 })
  return 'daftar kosong'
})

await step('Sakelar menu klik kanan bisa dimatikan dan dinyalakan', async () => {
  await page.waitForFunction(
    () => document.querySelector('[aria-label="Menu klik kanan Explorer"]')?.getAttribute('aria-checked') === 'true',
    undefined,
    { timeout: 5000 },
  )
  const toggle = page.getByRole('switch', { name: 'Menu klik kanan Explorer' })
  await toggle.click()
  await page.waitForFunction(
    () => document.querySelector('[aria-label="Menu klik kanan Explorer"]')?.getAttribute('aria-checked') === 'false',
  )
  const off = await page.locator('.section').filter({ hasText: 'Integrasi Explorer' }).innerText()
  if (!off.includes('mati')) throw new Error('tag tidak berubah menjadi mati')
  await toggle.click()
  await page.waitForFunction(
    () => document.querySelector('[aria-label="Menu klik kanan Explorer"]')?.getAttribute('aria-checked') === 'true',
  )
  return 'mati lalu aktif lagi'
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

await step('Pasang drive pertama berhasil', async () => {
  await page.getByRole('button', { name: 'Pasang drive' }).click()
  await page.waitForFunction(
    () => document.querySelectorAll('.peer .drive-tab--accent').length === 1,
    undefined,
    { timeout: 5000 },
  )
  const mounted = await page.locator('.peer-meta').filter({ hasText: '@8020' }).count()
  if (mounted < 1) throw new Error('drive tidak tercatat')
  return 'satu drive terpasang'
})

await step('Huruf drive berikutnya dipilih otomatis', async () => {
  const drive = await page.locator('#mount-drive .select-value').textContent()
  if (drive?.trim() !== 'H:') throw new Error(`drive berikutnya ${drive}`)
  return 'drive H: menunggu pemasangan berikutnya'
})

await step('Pasang drive kedua dari peer lain', async () => {
  const peer = page.locator('.peer').filter({ hasText: 'PC-STUDIO' })
  await peer.getByRole('button', { name: 'Pakai' }).click()
  await page.getByRole('button', { name: 'Pasang drive' }).click()
  await page.waitForFunction(
    () => document.querySelectorAll('.peer .drive-tab--accent').length === 2,
    undefined,
    { timeout: 5000 },
  )
  const rows = await page.locator('.peer .drive-tab--accent').allTextContents()
  return `dua drive terpasang: ${rows.join(', ')}`
})

await step('Lepas satu drive menyisakan drive lain', async () => {
  const row = page
    .locator('.peer')
    .filter({ has: page.locator('.drive-tab--accent') })
    .first()
  await row.getByRole('button', { name: 'Lepas' }).click()
  await page.waitForFunction(
    () => document.querySelectorAll('.peer .drive-tab--accent').length === 1,
    undefined,
    { timeout: 5000 },
  )
  return 'satu drive tersisa'
})

await step('Lepas drive terakhir menghapus daftar', async () => {
  const row = page
    .locator('.peer')
    .filter({ has: page.locator('.drive-tab--accent') })
    .first()
  await row.getByRole('button', { name: 'Lepas' }).click()
  await page.waitForFunction(
    () => document.querySelectorAll('.peer .drive-tab--accent').length === 0,
    undefined,
    { timeout: 5000 },
  )
  return 'daftar drive terpasang kosong'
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
