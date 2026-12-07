export type ActivityLevel = 'info' | 'ok' | 'warn' | 'error'

export interface ActivityEvent {
  atMs: number
  kind: string
  message: string
  level: ActivityLevel
  detail?: string
}

export interface ActivityEntry extends ActivityEvent {
  id: number
}

export interface ShareSession {
  folder: string
  folderName: string
  port: number
  token: string
  pairingCode: string
  unc: string
  readOnly: boolean
  discoverable: boolean
  allowedIps: string[]
  requests: number
  startedAtMs: number
  urls: string[]
}

export interface StartShareConfig {
  folder: string
  port: number
  readOnly: boolean
  discoverable: boolean
  allowedIps: string[]
}

export interface Peer {
  id: string
  name: string
  host: string
  port: number
  folderName: string
  readOnly: boolean
  lastSeenMs: number
  /** Hanya ada di mode demo. Peer sungguhan selalu butuh kode pairing. */
  token?: string
}

export interface PlatformInfo {
  hostname: string
  addresses: string[]
  webClientRunning: boolean
  webClientStartType: 'automatic' | 'manual' | 'disabled' | 'unknown' | string
  backend: 'tauri' | 'demo'
  version: string
  os: string
}

export type MountState = 'idle' | 'mounting' | 'mounted' | 'unmounting' | 'error'

export interface MountRecord {
  drive: string
  unc: string
  state: MountState
  message?: string
}

export interface MountRequest {
  drive: string
  host: string
  port: number
  token: string
}

export interface MountResult {
  ok: boolean
  code: string
  message: string
  drive?: string
  unc?: string
}

export interface Bridge {
  mode: 'tauri' | 'demo'
  platform(): Promise<PlatformInfo>
  pickFolder(): Promise<string | null>
  startShare(config: StartShareConfig): Promise<ShareSession>
  stopShare(port: number): Promise<void>
  shareStatus(): Promise<ShareSession[]>
  listPeers(): Promise<Peer[]>
  pairPeer(host: string, port: number, code: string): Promise<string>
  mountDrive(request: MountRequest): Promise<MountResult>
  unmountDrive(drive: string): Promise<MountResult>
  listMounts(): Promise<MountRecord[]>
  enableWebClient(): Promise<MountResult>
  controlWebClient(action: 'start' | 'stop' | 'restart'): Promise<MountResult>
  openPath(path: string): Promise<void>
  checkFolders(paths: string[]): Promise<boolean[]>
  shellMenuEnabled(): Promise<boolean>
  setShellMenu(enabled: boolean): Promise<boolean>
  notifyMissingFolder(folder: string): Promise<void>
  notifyMessage(title: string, body: string): Promise<void>
  exportPresets(contents: string): Promise<string | null>
  importPresets(): Promise<string | null>
  takeShareRequests(): Promise<string[]>
  acknowledgeShareRequest(path: string): Promise<void>
  onActivity(listener: (event: ActivityEvent) => void): () => void
  onPeers(listener: (peers: Peer[]) => void): () => void
  onShareState(listener: (sessions: ShareSession[]) => void): () => void
  onShareRequest(listener: (path: string) => void): () => void
  onMountsChanged(listener: () => void): () => void
  onStartAll(listener: () => void): () => void
  onHighlightFolder(listener: (folder: string) => void): () => void
  onOpenPresets(listener: () => void): () => void
}
