import type { ReactNode, SVGProps } from 'react'

interface IconProps extends Omit<SVGProps<SVGSVGElement>, 'children'> {
  size?: number | undefined
  label?: string | undefined
  strokeWidth?: number | undefined
  children: ReactNode
}

/**
 * Ikon dibuat tangan di grid 24x24, stroke 1.5, tanpa filter.
 * Dekoratif secara default; beri label hanya bila ikon berdiri sendiri.
 */
export function RUiIcon({ size = 16, label, strokeWidth = 1.5, children, ...rest }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden={label ? undefined : true}
      role={label ? 'img' : 'presentation'}
      focusable="false"
      style={{ display: 'inline-block', verticalAlign: 'middle', flexShrink: 0 }}
      {...rest}
    >
      {label ? <title>{label}</title> : null}
      {children}
    </svg>
  )
}

export function FolderIcon({ size }: { size?: number | undefined }) {
  return (
    <RUiIcon size={size}>
      <path d="M3 7.5A1.5 1.5 0 0 1 4.5 6h4l2 2h9A1.5 1.5 0 0 1 21 9.5v8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z" />
    </RUiIcon>
  )
}

export function DriveIcon({ size }: { size?: number | undefined }) {
  return (
    <RUiIcon size={size}>
      <rect x="3" y="6" width="18" height="12" rx="2" />
      <path d="M3 11h18" />
      <path d="M7 14.5h3" />
    </RUiIcon>
  )
}

export function CopyIcon({ size }: { size?: number | undefined }) {
  return (
    <RUiIcon size={size}>
      <rect x="9" y="9" width="11" height="11" rx="1.5" />
      <path d="M15 9V5.5A1.5 1.5 0 0 0 13.5 4h-8A1.5 1.5 0 0 0 4 5.5v8A1.5 1.5 0 0 0 5.5 15H9" />
    </RUiIcon>
  )
}

export function CheckIcon({ size }: { size?: number | undefined }) {
  return (
    <RUiIcon size={size}>
      <path d="M5 12.5 9.5 17 19 7" />
    </RUiIcon>
  )
}

export function ChevronDownIcon({ size }: { size?: number | undefined }) {
  return (
    <RUiIcon size={size}>
      <path d="m6 9 6 6 6-6" />
    </RUiIcon>
  )
}

export function RefreshIcon({ size }: { size?: number | undefined }) {
  return (
    <RUiIcon size={size}>
      <path d="M4 12a8 8 0 0 1 13.7-5.6L20 8" />
      <path d="M20 4v4h-4" />
      <path d="M20 12a8 8 0 0 1-13.7 5.6L4 16" />
      <path d="M4 20v-4h4" />
    </RUiIcon>
  )
}

export function PowerIcon({ size }: { size?: number | undefined }) {
  return (
    <RUiIcon size={size}>
      <path d="M12 3v8" />
      <path d="M6.5 6.5a8 8 0 1 0 11 0" />
    </RUiIcon>
  )
}

export function LinkIcon({ size }: { size?: number | undefined }) {
  return (
    <RUiIcon size={size}>
      <path d="M10 13.5a3.5 3.5 0 0 0 5 0l3-3a3.5 3.5 0 0 0-5-5l-1.5 1.5" />
      <path d="M14 10.5a3.5 3.5 0 0 0-5 0l-3 3a3.5 3.5 0 0 0 5 5l1.5-1.5" />
    </RUiIcon>
  )
}

export function ServerIcon({ size }: { size?: number | undefined }) {
  return (
    <RUiIcon size={size}>
      <rect x="4" y="4" width="16" height="7" rx="1.5" />
      <rect x="4" y="13" width="16" height="7" rx="1.5" />
      <path d="M7.5 7.5h.01M7.5 16.5h.01" />
    </RUiIcon>
  )
}

export function SunIcon({ size }: { size?: number | undefined }) {
  return (
    <RUiIcon size={size}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 3v1.5M12 19.5V21M3 12h1.5M19.5 12H21M5.6 5.6l1.1 1.1M17.3 17.3l1.1 1.1M18.4 5.6l-1.1 1.1M6.7 17.3l-1.1 1.1" />
    </RUiIcon>
  )
}

export function MoonIcon({ size }: { size?: number | undefined }) {
  return (
    <RUiIcon size={size}>
      <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />
    </RUiIcon>
  )
}

export function CloseIcon({ size, strokeWidth }: { size?: number | undefined; strokeWidth?: number | undefined }) {
  return (
    <RUiIcon size={size} strokeWidth={strokeWidth}>
      <path d="M18 6 6 18M6 6l12 12" />
    </RUiIcon>
  )
}

export function MinimizeIcon({ size }: { size?: number | undefined }) {
  return (
    <RUiIcon size={size} strokeWidth={1.9}>
      <path d="M5 12h14" />
    </RUiIcon>
  )
}

export function MaximizeIcon({ size }: { size?: number | undefined }) {
  return (
    <RUiIcon size={size} strokeWidth={1.9}>
      <rect x="5" y="5" width="14" height="14" rx="1.5" />
    </RUiIcon>
  )
}

export function RestoreIcon({ size }: { size?: number | undefined }) {
  return (
    <RUiIcon size={size} strokeWidth={1.9}>
      <rect x="4" y="8" width="12" height="12" rx="1.5" />
      <path d="M8 8V6a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2" />
    </RUiIcon>
  )
}

export function ArrowRightIcon({ size }: { size?: number | undefined }) {
  return (
    <RUiIcon size={size}>
      <path d="M5 12h14M13 6l6 6-6 6" />
    </RUiIcon>
  )
}
