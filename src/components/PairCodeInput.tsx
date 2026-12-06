import { useRef } from 'react'

const LENGTH = 6

export interface PairCodeInputProps {
  value: string
  onChange: (value: string) => void
  onSubmit?: (() => void) | undefined
  disabled?: boolean | undefined
  autoFocus?: boolean | undefined
}

/**
 * Enam kotak ketik untuk kode pairing. Satu input transparan menangani
 * pengetikan, tempel, dan backspace, jadi perilakunya sama di desktop dan layar
 * sentuh tanpa enam handler terpisah.
 */
export function PairCodeInput({
  value,
  onChange,
  onSubmit,
  disabled = false,
  autoFocus = false,
}: PairCodeInputProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const cells = Array.from({ length: LENGTH }, (_, index) => value[index] ?? '')
  const activeIndex = value.length < LENGTH ? value.length : -1

  return (
    <div className="pair-input" onClick={() => inputRef.current?.focus()} role="presentation">
      {cells.map((digit, index) => (
        <span key={index} className={index === activeIndex ? 'pair-cell is-active' : 'pair-cell'} aria-hidden="true">
          {digit}
        </span>
      ))}
      <input
        ref={inputRef}
        className="pair-input-field"
        value={value}
        inputMode="numeric"
        autoComplete="one-time-code"
        aria-label="Kode pairing"
        maxLength={LENGTH}
        disabled={disabled}
        autoFocus={autoFocus}
        onChange={(event) => onChange(event.target.value.replace(/[^0-9]/g, '').slice(0, LENGTH))}
        onKeyDown={(event) => {
          if (event.key === 'Enter') onSubmit?.()
        }}
      />
    </div>
  )
}
