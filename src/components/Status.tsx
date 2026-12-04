import type { ReactNode } from 'react'

type Tone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger'

export function Tag({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  const classes = tone === 'neutral' ? 'tag' : `tag tag--${tone}`
  return <span className={classes}>{children}</span>
}

export function StatusDot({ tone }: { tone: 'live' | 'warn' | 'off' }) {
  return <span className={`status-dot status-dot--${tone}`} aria-hidden="true" />
}

export function EmptyState({ title, hint, children }: { title: string; hint: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <span className="drive-tab" aria-hidden="true">
        ?
      </span>
      <span className="empty-title">{title}</span>
      <span className="empty-hint">{hint}</span>
      {children}
    </div>
  )
}

export function Alert({
  tone,
  title,
  children,
  actions,
}: {
  tone: 'danger' | 'warning' | 'success'
  title: string
  children?: ReactNode
  actions?: ReactNode
}) {
  return (
    <div className={`alert alert--${tone}`} role={tone === 'danger' ? 'alert' : 'status'}>
      <span className="alert-title">{title}</span>
      {children ? <span>{children}</span> : null}
      {actions ? <span className="alert-actions">{actions}</span> : null}
    </div>
  )
}
