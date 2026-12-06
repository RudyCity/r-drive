import { useEffect, useState } from 'react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { HAS_TAURI } from '../lib/api'
import { CloseIcon, MaximizeIcon, MinimizeIcon, RestoreIcon } from './icons'

/**
 * Kontrol jendela untuk title bar kustom. Di browser mode demo tombol tampil
 * nonaktif karena tidak ada jendela Tauri yang bisa dikendalikan.
 */
export function WindowControls() {
  const [maximized, setMaximized] = useState(false)

  useEffect(() => {
    if (!HAS_TAURI) return
    const appWindow = getCurrentWindow()
    let disposed = false
    let unlisten: (() => void) | undefined

    const read = () => {
      void appWindow
        .isMaximized()
        .then((value) => {
          if (!disposed) setMaximized(value)
        })
        .catch(() => undefined)
    }

    read()
    void appWindow
      .onResized(read)
      .then((stop) => {
        if (disposed) stop()
        else unlisten = stop
      })
      .catch(() => undefined)

    return () => {
      disposed = true
      unlisten?.()
    }
  }, [])

  const minimize = () => {
    if (HAS_TAURI) void getCurrentWindow().minimize().catch(() => undefined)
  }

  const toggleMaximize = () => {
    if (HAS_TAURI) void getCurrentWindow().toggleMaximize().catch(() => undefined)
  }

  const close = () => {
    if (HAS_TAURI) void getCurrentWindow().close().catch(() => undefined)
  }

  const desktopOnly = 'Hanya tersedia di aplikasi desktop'

  return (
    <div className="window-controls" data-window-controls role="group" aria-label="Kontrol jendela">
      <button
        type="button"
        className="window-btn"
        aria-label="Perkecil jendela"
        title={HAS_TAURI ? 'Perkecil' : desktopOnly}
        disabled={!HAS_TAURI}
        onClick={minimize}
      >
        <MinimizeIcon size={12} />
      </button>
      <button
        type="button"
        className="window-btn"
        aria-label={maximized ? 'Kembalikan jendela' : 'Perbesar jendela'}
        title={HAS_TAURI ? (maximized ? 'Kembalikan' : 'Perbesar') : desktopOnly}
        disabled={!HAS_TAURI}
        onClick={toggleMaximize}
      >
        {maximized ? <RestoreIcon size={12} /> : <MaximizeIcon size={12} />}
      </button>
      <button
        type="button"
        className="window-btn window-btn--close"
        aria-label="Tutup jendela"
        title={HAS_TAURI ? 'Tutup' : desktopOnly}
        disabled={!HAS_TAURI}
        onClick={close}
      >
        <CloseIcon size={12} strokeWidth={1.9} />
      </button>
    </div>
  )
}
