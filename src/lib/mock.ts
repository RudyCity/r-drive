import { DEFAULT_FOLDER, buildUnc } from './format'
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
  const share = makeChannel<ShareSession | null>()

  let session: ShareSession | null = null
  let mounts: MountRecord[] = []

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
      unc: buildUnc('192.168.1.24', 8020, 'demotoken1'),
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
      unc: buildUnc('192.168.1.31', 8020, 'demotoken2'),
    },
  ]

  const push = (kind: string, message: string, level: ActivityEvent['level'], detail?: string) => {
    activity.emit({ atMs: Date.now(), kind, message, level, ...(detail ? { detail } : {}) })
  }

  const currentPeers = () => demoPeers.map((peer) => ({ ...peer, lastSeenMs: Date.now() }))

  const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

  return {
    mode: 'demo',
    async platform() {
      return {
        hostname: 'PC-DEMO',
        addresses: ['192.168.1.10'],
        webClientRunning: false,
        webClientStartType: 'manual',
        backend: 'demo',
        version: '0.1.0',
        os: 'Mode demo browser',
      }
    },
    async pickFolder() {
      push('DEMO', 'Pemilih folder hanya tersedia saat aplikasi berjalan.', 'warn')
      return DEFAULT_FOLDER
    },
    async startShare(config) {
      if (session) throw new Error('Sudah ada sesi berjalan.')
      await wait(350)
      const token = `demo${Math.random().toString(36).slice(2, 8)}`
      const folderName = config.folder.split(/[\\/]/).filter(Boolean).pop() ?? 'folder'
      session = {
        folder: config.folder,
        folderName,
        port: config.port,
        token,
        unc: buildUnc('192.168.1.10', config.port, token),
        readOnly: config.readOnly,
        requests: 0,
        startedAtMs: Date.now(),
        urls: [`http://192.168.1.10:${config.port}/${token}`],
      }
      share.emit(session)
      push('SHARE', `Mode demo: sesi untuk ${config.folder} dibuat tanpa server sungguhan.`, 'warn')
      return session
    },
    async stopShare() {
      if (!session) return
      session = null
      share.emit(null)
      push('SHARE', 'Sesi demo dihentikan.', 'info')
    },
    async shareStatus() {
      return session
    },
    async listPeers() {
      return currentPeers()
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
      return { ok: true, code: 'OK', message: 'Mode demo: drive dilepas.', drive }
    },
    async listMounts() {
      return mounts
    },
    async enableWebClient(): Promise<MountResult> {
      push('DEMO', 'Mode demo: layanan WebClient tidak diubah.', 'warn')
      return { ok: false, code: 'DEMO', message: 'Mode demo: layanan tidak bisa diubah dari browser.' }
    },
    async openPath() {
      push('DEMO', 'Mode demo: membuka path hanya tersedia di aplikasi.', 'warn')
    },
    onActivity(listener) {
      return activity.on(listener)
    },
    onPeers(listener) {
      listener(currentPeers())
      return peers.on(listener)
    },
    onShareState(listener) {
      listener(session)
      return share.on(listener)
    },
  }
}
