export const DRIVE_LETTERS = ['E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z']

export const DEFAULT_PORT = 8020
export const DEFAULT_DRIVE = 'G'
export const DEFAULT_FOLDER = 'D:\\rudy'

export function formatClock(atMs: number): string {
  const date = new Date(atMs)
  const hours = String(date.getHours()).padStart(2, '0')
  const minutes = String(date.getMinutes()).padStart(2, '0')
  const seconds = String(date.getSeconds()).padStart(2, '0')
  return `${hours}:${minutes}:${seconds}`
}

export function formatUptime(startedAtMs: number, nowMs: number): string {
  const total = Math.max(0, Math.floor((nowMs - startedAtMs) / 1000))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60
  if (hours > 0) return `${hours}j ${String(minutes).padStart(2, '0')}m`
  if (minutes > 0) return `${minutes}m ${String(seconds).padStart(2, '0')}d`
  return `${seconds}d`
}

export function isValidPort(value: number): boolean {
  return Number.isInteger(value) && value >= 1024 && value <= 65535
}

/** Port bebas berikutnya, dipakai supaya tiap folder dapat port sendiri. */
export function nextAvailablePort(used: number[], start = DEFAULT_PORT): number {
  const taken = new Set(used)
  let candidate = start
  while (taken.has(candidate) && candidate < 65535) candidate += 1
  return candidate
}

export function isValidToken(value: string): boolean {
  return /^[a-z0-9]{6,40}$/.test(value)
}

export function isValidHost(value: string): boolean {
  if (value.length === 0 || value.length > 253) return false
  if (/[\s\\/@#$%^&*()+=[\]{}|;:,?<>"]/.test(value)) return false
  return /^[a-zA-Z0-9]([a-zA-Z0-9.-]*[a-zA-Z0-9])?$/.test(value)
}

export function buildUnc(host: string, port: number, token: string): string {
  return `\\\\${host}@${port}\\${token}`
}

export function parseShareUrl(input: string): { host: string; port: number; token: string } | null {
  const trimmed = input.trim()
  if (trimmed.length === 0) return null

  const uncMatch = /^\\\\([^@\\]+)@(\d{2,5})\\([a-z0-9]+)$/i.exec(trimmed)
  if (uncMatch) {
    const [, host, port, token] = uncMatch
    if (host && port && token) return { host, port: Number(port), token }
  }

  const httpMatch = /^https?:\/\/([^:/]+):(\d{2,5})\/([a-z0-9]+)\/?$/i.exec(trimmed)
  if (httpMatch) {
    const [, host, port, token] = httpMatch
    if (host && port && token) return { host, port: Number(port), token }
  }

  return null
}
