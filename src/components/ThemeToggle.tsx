import { Button } from './Button'
import { MoonIcon, SunIcon } from './icons'

export interface ThemeToggleProps {
  theme: 'graphite' | 'paper'
  onToggle: () => void
}

export function ThemeToggle({ theme, onToggle }: ThemeToggleProps) {
  const next = theme === 'graphite' ? 'terang' : 'gelap'
  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={onToggle}
      title={`Ganti ke tema ${next}`}
      aria-label={`Tema saat ini ${theme === 'graphite' ? 'gelap' : 'terang'}, ganti ke tema ${next}`}
    >
      <span className="btn-icon">{theme === 'graphite' ? <MoonIcon size={14} /> : <SunIcon size={14} />}</span>
      <span className="tag">{theme === 'graphite' ? 'Gelap' : 'Terang'}</span>
    </Button>
  )
}
