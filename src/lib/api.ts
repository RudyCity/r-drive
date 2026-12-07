import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { open } from '@tauri-apps/plugin-dialog'
import { createDemoBridge } from './mock'
import type {
  ActivityEvent,
  Bridge,
  MountRecord,
  MountRequest,
  MountResult,
  Peer,
  PlatformInfo,
  ShareSession,
  StartShareConfig,
} from './types'

export const HAS_TAURI =
  typeof window !== 'undefined' && Object.prototype.hasOwnProperty.call(window, '__TAURI_INTERNALS__')

function subscribe<T>(event: string, listener: (payload: T) => void): () => void {
  let dispose: (() => void) | null = null
  let cancelled = false
  void listen<T>(event, (message) => listener(message.payload)).then((unlisten) => {
    if (cancelled) unlisten()
    else dispose = unlisten
  })
  return () => {
    cancelled = true
    if (dispose) dispose()
  }
}

function createTauriBridge(): Bridge {
  return {
    mode: 'tauri',
    platform: () => invoke<PlatformInfo>('platform_info'),
    pickFolder: async () => {
      const picked = await open({ directory: true, multiple: false, title: 'Pilih folder yang dibagikan' })
      return typeof picked === 'string' ? picked : null
    },
    startShare: (config: StartShareConfig) => invoke<ShareSession>('start_share', { config }),
    stopShare: (port: number) => invoke<void>('stop_share', { port }),
    shareStatus: () => invoke<ShareSession[]>('share_status'),
    listPeers: () => invoke<Peer[]>('list_peers'),
    pairPeer: (host: string, port: number, code: string) => invoke<string>('pair_peer', { host, port, code }),
    mountDrive: (request: MountRequest) => invoke<MountResult>('mount_drive', { request }),
    unmountDrive: (drive: string) => invoke<MountResult>('unmount_drive', { request: { drive } }),
    listMounts: () => invoke<MountRecord[]>('list_mounts'),
    enableWebClient: () => invoke<MountResult>('enable_webclient'),
    controlWebClient: (action) => invoke<MountResult>('control_webclient', { action }),
    openPath: (path: string) => invoke<void>('open_path', { path }),
    checkFolders: (paths: string[]) => invoke<boolean[]>('check_folders', { folders: paths }),
    shellMenuEnabled: () => invoke<boolean>('shell_menu_enabled'),
    setShellMenu: (enabled: boolean) => invoke<boolean>('set_shell_menu', { enabled }),
    notifyMissingFolder: (folder: string) =>
      invoke<void>('notify_missing_folder', { folder }),
    notifyMessage: (title: string, body: string) =>
      invoke<void>('notify_message', { title, body }),
    exportPresets: (contents: string) =>
      invoke<string | null>('export_presets', { contents }),
    importPresets: () => invoke<string | null>('import_presets'),
    takeShareRequests: () => invoke<string[]>('take_share_requests'),
    acknowledgeShareRequest: (path: string) =>
      invoke<void>('acknowledge_share_request', { path }),
    onActivity: (listener) => subscribe<ActivityEvent>('rdrive://activity', listener),
    onPeers: (listener) => subscribe<Peer[]>('rdrive://peers', listener),
    onShareState: (listener) => subscribe<ShareSession[]>('rdrive://share', listener),
    onShareRequest: (listener) => subscribe<string>('rdrive://share-request', listener),
    onMountsChanged: (listener) => subscribe<null>('rdrive://mounts-changed', () => listener()),
    onStartAll: (listener) => subscribe<null>('rdrive://start-all', () => listener()),
    onHighlightFolder: (listener) => subscribe<string>('rdrive://highlight-folder', listener),
    onOpenPresets: (listener) => subscribe<null>('rdrive://open-presets', () => listener()),
  }
}

export function createBridge(): Bridge {
  return HAS_TAURI ? createTauriBridge() : createDemoBridge()
}
