import type { ButtonHTMLAttributes, ReactNode } from 'react'

type Variant = 'default' | 'quiet' | 'primary' | 'danger' | 'ghost'

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: 'md' | 'sm'
  block?: boolean
  icon?: ReactNode
  children?: ReactNode
}

export function Button({
  variant = 'default',
  size = 'md',
  block = false,
  icon,
  className,
  type = 'button',
  children,
  ...rest
}: ButtonProps) {
  const classes = ['btn']
  if (variant !== 'default' && variant !== 'quiet') classes.push(`btn--${variant}`)
  else classes.push('btn--quiet')
  if (size === 'sm') classes.push('btn--sm')
  if (block) classes.push('btn--block')
  if (className) classes.push(className)
  return (
    <button type={type} className={classes.join(' ')} {...rest}>
      {icon ? <span className="btn-icon">{icon}</span> : null}
      {children}
    </button>
  )
}
