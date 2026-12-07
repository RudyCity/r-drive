import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { ActivityDock } from './components/ActivityDock'
import { DriveTab } from './components/DriveTab'
import { MountPanel } from './components/MountPanel'
import { SharePanel } from './components/SharePanel'
import { StatusDot, Tag } from './components/Status'
import { ThemeToggle } from './components/ThemeToggle'
import { WindowControls } from './components/WindowControls'
import { HAS_TAURI, createBridge } from './lib/api'
import type { ActivityEntry, ActivityEvent, Peer, PlatformInfo, ShareSession } from './lib/types'

type Theme = 'graphite' | 'paper'

const THEME_KEY = 'rdrive.theme'
const MAX_ACTIVITY = 200

function isInteractive(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    target.closest('button, a, input, select, textarea, [data-no-drag]') !== null
  )
}

function initialTheme(): Theme {
  const saved = window.localStorage.getItem(THEME_KEY)
  if (saved === 'graphite' || saved === 'paper') return saved
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'paper' : 'graphite'
}

export function App() {
  const bridge = useMemo(() => createBridge(), [])
  const [platform, setPlatform] = useState<PlatformInfo | null>(null)
  const [platformError, setPlatformError] = useState(false)
  const [sessions, setSessions] = useState<ShareSession[]>([])
  const [incoming, setIncoming] = useState<string[]>([])
  const [startAllSignal, setStartAllSignal] = useState(0)
  const [highlight, setHighlight] = useState<{ folder: string; at: number } | null>(null)
  const [openPresetsSignal, setOpenPresetsSignal] = useState(0)
  const [peers, setPeers] = useState<Peer[]>([])
  const [activities, setActivities] = useState<ActivityEntry[]>([])
  const [theme, setTheme] = useState<Theme>(initialTheme)
  const [nowMs, setNowMs] = useState(() => Date.now())
  const nextId = useRef(1)
  const dragOrigin = useRef<{ x: number; y: number } | null>(null)

  const onTitlebarPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (!HAS_TAURI || event.button !== 0 || isInteractive(event.target)) return
    dragOrigin.current = { x: event.clientX, y: event.clientY }
  }

  const onTitlebarPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    if (!HAS_TAURI || !dragOrigin.current) return
    if ((event.buttons & 1) !== 1) {
      dragOrigin.current = null
      return
    }
    const dx = event.clientX - dragOrigin.current.x
    const dy = event.clientY - dragOrigin.current.y
    if (Math.hypot(dx, dy) < 5) return
    dragOrigin.current = null
    void getCurrentWindow().startDragging().catch(() => undefined)
  }

  const onTitlebarPointerUp = () => {
    dragOrigin.current = null
  }

  const onTitlebarDoubleClick = (event: ReactMouseEvent<HTMLElement>) => {
    if (!HAS_TAURI || isInteractive(event.target)) return
    void getCurrentWindow().toggleMaximize().catch(() => undefined)
  }

  const pushActivity = useCallback((event: ActivityEvent) => {
    setActivities((current) => {
      const entry: ActivityEntry = { ...event, id: nextId.current }
      nextId.current += 1
      return [entry, ...current].slice(0, MAX_ACTIVITY)
    })
  }, [])

  const refreshPlatform = useCallback(async () => {
    try {
      const info = await bridge.platform()
      setPlatform(info)
      setPlatformError(false)
    } catch {
      setPlatformError(true)
    }
  }, [bridge])

  useEffect(() => {
    void refreshPlatform()
  }, [refreshPlatform])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    window.localStorage.setItem(THEME_KEY, theme)
  }, [theme])

  useEffect(() => {
    const offActivity = bridge.onActivity(pushActivity)
    const offPeers = bridge.onPeers(setPeers)
    const offShare = bridge.onShareState(setSessions)
    const offRequest = bridge.onShareRequest((path) => {
      setIncoming((current) => (current.includes(path) ? current : [...current, path]))
      void bridge.acknowledgeShareRequest(path).catch(() => undefined)
    })
    const offStartAll = bridge.onStartAll(() => {
      setStartAllSignal((current) => current + 1)
    })
    const offHighlight = bridge.onHighlightFolder((folder) => {
      setHighlight({ folder, at: Date.now() })
    })
    const offOpenPresets = bridge.onOpenPresets(() => {
      setOpenPresetsSignal((current) => current + 1)
    })
    void bridge
      .listPeers()
      .then(setPeers)
      .catch(() => setPeers([]))
    void bridge
      .shareStatus()
      .then(setSessions)
      .catch(() => setSessions([]))
    void bridge
      .takeShareRequests()
      .then((paths) => {
        if (paths.length === 0) return
        setIncoming((current) => {
          const merged = [...current]
          for (const path of paths) if (!merged.includes(path)) merged.push(path)
          return merged
        })
      })
      .catch(() => undefined)
    return () => {
      offActivity()
      offPeers()
      offShare()
      offRequest()
      offStartAll()
      offHighlight()
      offOpenPresets()
    }
  }, [bridge, pushActivity])

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    if (sessions.length === 0) return
    const timer = setInterval(() => {
      void bridge
        .shareStatus()
        .then(setSessions)
        .catch(() => undefined)
    }, 2500)
    return () => clearInterval(timer)
  }, [bridge, sessions.length])

  const webClientRunning = platform?.webClientRunning ?? false
  const isDemo = bridge.mode === 'demo'

  return (
    <div className="app">
      <header
        className="topbar"
        data-titlebar="custom"
        onPointerDown={onTitlebarPointerDown}
        onPointerMove={onTitlebarPointerMove}
        onPointerUp={onTitlebarPointerUp}
        onDoubleClick={onTitlebarDoubleClick}
      >
        <div className="brand">
          <DriveTab letter="r" mark accent />
          <span className="brand-name">
            r<span className="dot">.</span>drive
          </span>
        </div>
        <div className="hostline">
          <span className="hostline-label">PC ini</span>
          <span className="hostline-ip">
            {platform ? `${platform.hostname} / ${platform.addresses[0] ?? 'tanpa alamat IP'}` : 'mendeteksi...'}
          </span>
        </div>
        <div className="topbar-actions">
          {isDemo ? (
            <Tag tone="warning" >
              <StatusDot tone="warn" /> mode demo
            </Tag>
          ) : null}
          {platformError ? (
            <Tag tone="danger">
              <StatusDot tone="off" /> backend tidak terbaca
            </Tag>
          ) : (
            <span
              title={`Layanan WebClient ${
                webClientRunning ? 'berjalan' : 'berhenti'
              }, startup ${platform?.webClientStartType ?? 'tidak diketahui'}`}
            >
              <Tag tone={webClientRunning ? 'success' : 'neutral'}>
                <StatusDot tone={webClientRunning ? 'live' : 'off'} />
                {webClientRunning ? 'WebDAV aktif' : 'WebDAV belum aktif'}
              </Tag>
            </span>
          )}
          <ThemeToggle theme={theme} onToggle={() => setTheme(theme === 'graphite' ? 'paper' : 'graphite')} />
          <WindowControls />
        </div>
      </header>

      <main className="workspace">
        <SharePanel
          bridge={bridge}
          platform={platform}
          sessions={sessions}
          onSessions={setSessions}
          nowMs={nowMs}
          incomingFolder={incoming[0] ?? null}
          onIncomingHandled={() => setIncoming((current) => current.slice(1))}
          startAllSignal={startAllSignal}
          highlight={highlight}
          openPresetsSignal={openPresetsSignal}
        />
        <span className="route-marker" aria-hidden="true">
          {'\u25B8'}
        </span>
        <MountPanel bridge={bridge} platform={platform} peers={peers} onPlatformRefresh={refreshPlatform} />
      </main>

      <ActivityDock entries={activities} onClear={() => setActivities([])} />
    </div>
  )
}
