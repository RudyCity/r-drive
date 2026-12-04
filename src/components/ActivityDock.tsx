import { formatClock } from '../lib/format'
import type { ActivityEntry } from '../lib/types'
import { Button } from './Button'

const KIND_LABEL: Record<string, string> = {
  GET: 'GET',
  PUT: 'PUT',
  HEAD: 'HEAD',
  PROPFIND: 'PROPFIND',
  MKCOL: 'MKCOL',
  DELETE: 'DELETE',
  MOVE: 'MOVE',
  COPY: 'COPY',
  SHARE: 'SHARE',
  MOUNT: 'MOUNT',
  ERROR: 'ERROR',
  INFO: 'INFO',
  DEMO: 'DEMO',
}

export interface ActivityDockProps {
  entries: ActivityEntry[]
  onClear: () => void
}

export function ActivityDock({ entries, onClear }: ActivityDockProps) {
  return (
    <section className="dock" aria-label="Aktivitas terbaru">
      <header className="dock-head">
        <span className="dock-title">Aktivitas</span>
        <span className="dock-count">{entries.length} baris</span>
        <span className="spacer" />
        <Button variant="ghost" size="sm" onClick={onClear} disabled={entries.length === 0}>
          Bersihkan
        </Button>
      </header>
      <div className="dock-body" role="log" aria-live="polite" aria-relevant="additions">
        {entries.length === 0 ? (
          <div className="empty" style={{ border: 0, padding: '18px 12px' }}>
            <span className="empty-title">Belum ada aktivitas</span>
            <span className="empty-hint">
              Permintaan dari PC lain, status share, dan hasil pemasangan drive muncul di sini.
            </span>
          </div>
        ) : (
          entries.map((entry) => (
            <div className="log-row" key={entry.id} data-level={entry.level}>
              <span className="log-time">{formatClock(entry.atMs)}</span>
              <span className="log-kind">{KIND_LABEL[entry.kind] ?? entry.kind}</span>
              <span className="log-text">
                {entry.message}
                {entry.detail ? <span className="log-detail"> {entry.detail}</span> : null}
              </span>
              <span />
            </div>
          ))
        )}
      </div>
    </section>
  )
}
