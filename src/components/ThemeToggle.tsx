import { Button } from './Button'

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
      <span className="tag">{theme === 'graphite' ? 'Gelap' : 'Terang'}</span>
    </Button>
  )
}
