export interface DriveTabProps {
  letter: string
  accent?: boolean
  mark?: boolean
  title?: string
}

export function DriveTab({ letter, accent = false, mark = false, title }: DriveTabProps) {
  const classes = ['drive-tab']
  if (accent) classes.push('drive-tab--accent')
  if (mark) classes.push('drive-tab--mark')
  return (
    <span className={classes.join(' ')} title={title ?? `Drive ${letter}:`}>
      {letter}:
    </span>
  )
}
