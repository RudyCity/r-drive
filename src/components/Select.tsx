import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { ChevronDownIcon } from './icons'

export interface SelectOption {
  value: string
  label: string
}

export interface SelectProps {
  id: string
  value: string
  options: SelectOption[]
  onChange: (value: string) => void
  disabled?: boolean
  ariaLabel?: string
}

/**
 * Dropdown r-ui: popup sendiri, jadi tema gelap tidak bergantung pada menu OS.
 * Keyboard: panah, Home/End, Enter, Escape, dan Tab menutup.
 */
export function Select({ id, value, options, onChange, disabled = false, ariaLabel }: SelectProps) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)

  const selectedIndex = useMemo(() => {
    const index = options.findIndex((option) => option.value === value)
    return index < 0 ? 0 : index
  }, [options, value])

  useEffect(() => {
    if (!open) return
    setActive(selectedIndex)
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, selectedIndex])

  const commit = (index: number) => {
    const option = options[index]
    if (!option) return
    onChange(option.value)
    setOpen(false)
    triggerRef.current?.focus()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return

    if (event.key === 'Tab') {
      setOpen(false)
      return
    }

    if (event.key === 'Escape') {
      if (open) {
        event.preventDefault()
        setOpen(false)
      }
      return
    }

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!open) {
        setOpen(true)
        return
      }
      const step = event.key === 'ArrowDown' ? 1 : -1
      setActive((current) => (current + step + options.length) % options.length)
      return
    }

    if (event.key === 'Home' && open) {
      event.preventDefault()
      setActive(0)
      return
    }

    if (event.key === 'End' && open) {
      event.preventDefault()
      setActive(options.length - 1)
      return
    }

    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      if (open) commit(active)
      else setOpen(true)
    }
  }

  const activeOption = options[active]

  return (
    <div className="select" ref={rootRef}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        className="select-trigger"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={`${id}-listbox`}
        aria-activedescendant={open && activeOption ? `${id}-option-${activeOption.value}` : undefined}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={onKeyDown}
      >
        <span className="select-value">{options[selectedIndex]?.label ?? ''}</span>
        <span className={open ? 'select-chevron is-open' : 'select-chevron'}>
          <ChevronDownIcon size={14} />
        </span>
      </button>

      {open ? (
        <ul className="select-menu" id={`${id}-listbox`} role="listbox" aria-labelledby={id}>
          {options.map((option, index) => (
            <li
              key={option.value}
              id={`${id}-option-${option.value}`}
              role="option"
              aria-selected={option.value === value}
              className={index === active ? 'select-option is-active' : 'select-option'}
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => setActive(index)}
              onClick={() => commit(index)}
            >
              {option.label}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}
