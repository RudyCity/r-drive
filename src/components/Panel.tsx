import { useId, type ReactNode } from 'react'

export interface PanelProps {
  title: string
  meta?: string | undefined
  icon?: ReactNode
  children: ReactNode
  footer?: ReactNode
}

export function Panel({ title, meta, icon, children, footer }: PanelProps) {
  const titleId = useId()
  return (
    <section className="panel" aria-labelledby={titleId}>
      <header className="panel-head">
        {icon ? (
          <span className="panel-icon" aria-hidden="true">
            {icon}
          </span>
        ) : null}
        <h2 className="panel-title" id={titleId}>
          {title}
        </h2>
        {meta ? <span className="panel-meta">{meta}</span> : null}
      </header>
      <div className="panel-body">{children}</div>
      {footer ? <footer className="panel-foot">{footer}</footer> : null}
    </section>
  )
}
