export interface SwitchProps {
  label: string
  description?: string | undefined
  checked: boolean
  onChange: (checked: boolean) => void
  disabled?: boolean
}

export function Switch({ label, description, checked, onChange, disabled = false }: SwitchProps) {
  return (
    <div className="switch-row">
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        className="switch"
        onClick={() => onChange(!checked)}
        disabled={disabled}
      >
        <span className="switch-knob" aria-hidden="true" />
      </button>
      <span className="switch-copy">
        <span className="switch-label">{label}</span>
        {description ? <span className="field-hint">{description}</span> : null}
      </span>
    </div>
  )
}
