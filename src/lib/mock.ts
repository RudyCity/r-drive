import { buildUnc } from './format'
import type {
  ActivityEvent,
  Bridge,
  MountRecord,
  MountRequest,
  MountResult,
  Peer,
  ShareSession,
} from './types'

/**
 * Bridge mode demo: dipakai saat UI dibuka di browser biasa, tanpa backend Tauri.
 * Semua aksi disimulasikan dan ditandai "demo" di antarmuka, tidak menyentuh sistem.
 */

type Emitter<T> = (payload: T) => void

function makeChannel<T>() {
  const listeners = new Set<Emitter<T>>()
  return {
    emit(payload: T) {
      for (const listener of listeners) listener(payload)
    },
    on(listener: Emitter<T>) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

export function createDemoBridge(): Bridge {
  const activity = makeChannel<ActivityEvent>()
  const peers = makeChannel<Peer[]>()
  const share = makeChannel<ShareSession[]>()
  const shareRequest = makeChannel<string>()
  const mountsChanged = makeChannel<void>()

  let sessions: ShareSession[] = []
  let mounts: MountRecord[] = []
  let pickCount = 0
  let shellMenu = true
  const failedOnce = new Set<string>()

  const demoFolders = ['D:\\arsip', 'E:\\media', 'D:\\kerja']

  const demoPeers: Peer[] = [
    {
      id: 'demo-laptop',
      name: 'PC-DEMO',
      host: '192.168.1.24',
      port: 8020,
      token: 'demotoken1',
      folderName: 'rudy',
      readOnly: false,
      lastSeenMs: Date.now(),
    },
    {
      id: 'demo-studio',
      name: 'PC-STUDIO',
      host: '192.168.1.31',
      port: 8020,
      token: 'demotoken2',
      folderName: 'arsip',
      readOnly: true,
      lastSeenMs: Date.now(),
    },
    {
      id: 'demo-arsip',
      name: 'PC-ARSIP',
      host: '192.168.1.44',
      port: 8020,
      folderName: 'arsip-lama',
      readOnly: true,
      lastSeenMs: Date.now(),
    },
  ]

  const DEMO_PAIRING_CODE = '135790'

  const push = (kind: string, message: string, level: ActivityEvent['level'], detail?: string) => {
    activity.emit({ atMs: Date.now(), kind, message, level, ...(detail ? { detail } : {}) })
  }

  const currentPeers = () => demoPeers.map((peer) => ({ ...peer, lastSeenMs: Date.now() }))

  const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

  return {
    mode: 'demo',
    async platform() {
      // Mode demo bisa dipaksa lewat URL untuk menguji tiap status layanan.
      const forced = new URLSearchParams(window.location.search).get('webclient')
      let webClientRunning = false
      let webClientStartType: 'automatic' | 'manual' | 'disabled' = 'manual'
      if (forced === 'disabled') {
        webClientStartType = 'disabled'
      } else if (forced === 'running-manual') {
        webClientRunning = true
        webClientStartType = 'manual'
      } else if (forced === 'automatic') {
        webClientRunning = true
        webClientStartType = 'automatic'
      }
      return {
        hostname: 'PC-DEMO',
        addresses: ['192.168.1.10'],
        webClientRunning,
        webClientStartType,
        backend: 'demo',
        version: '0.1.0',
        os: 'Mode demo browser',
      }
    },
    async pickFolder() {
      const folder = demoFolders[pickCount % demoFolders.length] ?? 'D:\\arsip'
      pickCount += 1
      push('DEMO', `Mode demo: folder ${folder} dipilih.`, 'warn')
      return folder
    },
    async startShare(config) {
      const key = config.folder.toLowerCase()
      if (key.includes('gagal') && !failedOnce.has(key)) {
        failedOnce.add(key)
        await wait(200)
        throw new Error('Mode demo: folder ini sengaja gagal dibagikan.')
      }
      if (sessions.some((item) => item.port === config.port)) {
        throw new Error(`Port ${config.port} sudah dipakai folder lain.`)
      }
      await wait(350)
      const token = `demo${Math.random().toString(36).slice(2, 8)}`
      const folderName = config.folder.split(/[\\/]/).filter(Boolean).pop() ?? 'folder'
      const created: ShareSession = {
        folder: config.folder,
        folderName,
        port: config.port,
        token,
        pairingCode: '135790',
        unc: buildUnc('192.168.1.10', config.port, token),
        readOnly: config.readOnly,
        discoverable: config.discoverable,
        allowedIps: config.allowedIps,
        requests: 0,
        startedAtMs: Date.now(),
        urls: [`http://192.168.1.10:${config.port}/${token}`],
      }
      sessions = [...sessions, created]
      share.emit(sessions)
      push('SHARE', `Mode demo: sesi untuk ${config.folder} dibuat tanpa server sungguhan.`, 'warn')
      return created
    },
    async stopShare(port) {
      const found = sessions.find((item) => item.port === port)
      if (!found) return
      sessions = sessions.filter((item) => item.port !== port)
      share.emit(sessions)
      push('SHARE', `Sesi demo di port ${port} dihentikan.`, 'info')
    },
    async shareStatus() {
      return sessions
    },
    async listPeers() {
      return currentPeers()
    },
    async pairPeer(host: string, port: number, code: string) {
      await wait(250)
      if (code !== DEMO_PAIRING_CODE) {
        push('PAIR', `Mode demo: kode pairing salah untuk ${host}:${port}.`, 'warn')
        throw new Error('Kode pairing salah. Periksa kode di PC sumber.')
      }
      const token = `demo${Math.random().toString(36).slice(2, 8)}`
      push('PAIR', `Mode demo: pairing ke ${host}:${port} berhasil.`, 'ok')
      return token
    },
    async mountDrive(request: MountRequest): Promise<MountResult> {
      if (mounts.some((record) => record.drive === request.drive)) {
        return { ok: false, code: 'DRIVE_IN_USE', message: `Drive ${request.drive}: sudah dipakai.` }
      }
      await wait(450)
      const unc = buildUnc(request.host, request.port, request.token)
      mounts = [
        ...mounts,
        { drive: request.drive, unc, state: 'mounted' },
      ]
      push('MOUNT', `Mode demo: ${request.drive}: dipetakan ke ${unc}.`, 'warn')
      mountsChanged.emit()
      return { ok: true, code: 'OK', message: 'Mode demo: drive disimulasikan.', drive: request.drive, unc }
    },
    async unmountDrive(drive: string): Promise<MountResult> {
      const found = mounts.find((record) => record.drive === drive)
      if (!found) {
        return { ok: false, code: 'NOT_MOUNTED', message: `Drive ${drive}: tidak sedang dipetakan.` }
      }
      await wait(250)
      mounts = mounts.filter((record) => record.drive !== drive)
      push('MOUNT', `Mode demo: ${drive}: dilepas.`, 'warn')
      mountsChanged.emit()
      return { ok: true, code: 'OK', message: 'Mode demo: drive dilepas.', drive }
    },
    async listMounts() {
      return mounts
    },
    async enableWebClient(): Promise<MountResult> {
      push('DEMO', 'Mode demo: layanan WebClient tidak diubah.', 'warn')
      return { ok: false, code: 'DEMO', message: 'Mode demo: layanan tidak bisa diubah dari browser.' }
    },
    async controlWebClient(): Promise<MountResult> {
      push('DEMO', 'Mode demo: layanan WebClient tidak dikendalikan.', 'warn')
      return { ok: false, code: 'DEMO', message: 'Mode demo: aksi layanan tidak tersedia di browser.' }
    },
    async openPath() {
      push('DEMO', 'Mode demo: membuka path hanya tersedia di aplikasi.', 'warn')
    },
    async checkFolders(paths: string[]) {
      return paths.map((path) => !path.toLowerCase().startsWith('z:'))
    },
    async shellMenuEnabled() {
      return shellMenu
    },
    async setShellMenu(enabled: boolean) {
      shellMenu = enabled
      push('DEMO', `Mode demo: menu klik kanan ${enabled ? 'diaktifkan' : 'dimatikan'}.`, 'warn')
      return shellMenu
    },
    async notifyMissingFolder(folder: string) {
      push('DEMO', `Mode demo: folder ${folder} hilang.`, 'warn')
    },
    async notifyMessage(title: string, body: string) {
      push('DEMO', `Mode demo: ${title}. ${body}`, 'warn')
    },
    async exportPresets() {
      push('DEMO', 'Mode demo: preset diekspor.', 'warn')
      return 'D:\\demo-preset.json'
    },
    async importPresets() {
      push('DEMO', 'Mode demo: preset diimpor dari berkas contoh.', 'warn')
      return JSON.stringify({
        app: 'r-drive',
        version: 1,
        pathPresets: {
          'd:\\impor': { port: 8051, readOnly: false, discoverable: true, allowedIps: [] },
        },
        namedPresets: [
          { name: 'Impor uji', port: 8050, readOnly: true, discoverable: false, allowedIps: [] },
        ],
      })
    },
    async takeShareRequests() {
      return []
    },
    async acknowledgeShareRequest() {
      return
    },
    onActivity(listener) {
      return activity.on(listener)
    },
    onPeers(listener) {
      listener(currentPeers())
      return peers.on(listener)
    },
    onShareState(listener) {
      listener(sessions)
      return share.on(listener)
    },
    onShareRequest(listener) {
      return shareRequest.on(listener)
    },
    onMountsChanged(listener) {
      return mountsChanged.on(listener)
    },
    onStartAll() {
      return () => undefined
    },
    onHighlightFolder() {
      return () => undefined
    },
    onOpenPresets() {
      return () => undefined
    },
  }
}
