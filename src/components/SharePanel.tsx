import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { DEFAULT_FOLDER, formatUptime, isValidPort, nextAvailablePort } from '../lib/format'
import type { Bridge, PlatformInfo, ShareSession } from '../lib/types'
import { Button } from './Button'
import { Field } from './Field'
import { CheckIcon, CopyIcon, FolderIcon, PowerIcon } from './icons'
import { Panel } from './Panel'
import { Select } from './Select'
import { Alert, EmptyState, StatusDot, Tag } from './Status'
import { Switch } from './Switch'

interface ShareFolder {
  id: string
  folder: string
  port: number
  readOnly: boolean
  discoverable: boolean
  allowedIps: string[]
}

interface Draft {
  folder: string
  port: string
  readOnly: boolean
  discoverable: boolean
  allowedIps: string
}

interface Confirm {
  kind: 'stop' | 'remove'
  id: string
}

interface Preset {
  port: number
  readOnly: boolean
  discoverable: boolean
  allowedIps: string[]
}

interface NamedPreset extends Preset {
  id: string
  name: string
}

interface CardError {
  message: string
  action: 'start' | 'stop' | 'remove'
  at: number
}

export interface SharePanelProps {
  bridge: Bridge
  platform: PlatformInfo | null
  sessions: ShareSession[]
  onSessions: (updater: ShareSession[] | ((current: ShareSession[]) => ShareSession[])) => void
  nowMs: number
  incomingFolder: string | null
  onIncomingHandled: () => void
  startAllSignal: number
  highlight: { folder: string; at: number } | null
  openPresetsSignal: number
}

const FOLDERS_KEY = 'rdrive.folders'
const PRESETS_KEY = 'rdrive.presets'
const NAMED_KEY = 'rdrive.namedPresets'
const INTERVAL_KEY = 'rdrive.checkInterval'
const LAN_KEY = 'rdrive.discoverable'
const ALLOW_KEY = 'rdrive.allowedIps'
const READ_ONLY_KEY = 'rdrive.readOnly'
const DEFAULT_INTERVAL = 30
const MIN_INTERVAL = 5
const MAX_INTERVAL = 3600

function readStore(key: string): string | null {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

function writeStore(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value)
  } catch {
    // Penyimpanan bisa ditolak; daftar tetap hidup selama sesi ini.
  }
}

function newId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

function savedDiscoverable(): boolean {
  return readStore(LAN_KEY) !== '0'
}

function savedReadOnly(): boolean {
  return readStore(READ_ONLY_KEY) === '1'
}

function savedAllowedIps(): string {
  return readStore(ALLOW_KEY) ?? ''
}

function sameFolder(left: string, right: string): boolean {
  return left.trim().toLowerCase() === right.trim().toLowerCase()
}

function folderName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? 'folder'
}

function parseFolders(raw: string | null): ShareFolder[] {
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    const ports = new Set<number>()
    const paths = new Set<string>()
    const out: ShareFolder[] = []
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue
      const value = item as Record<string, unknown>
      const folder = typeof value.folder === 'string' ? value.folder.trim() : ''
      const port = typeof value.port === 'number' ? value.port : Number(value.port)
      const key = folder.toLowerCase()
      if (!folder || !isValidPort(port) || ports.has(port) || paths.has(key)) continue
      ports.add(port)
      paths.add(key)
      out.push({
        id: typeof value.id === 'string' && value.id.length > 0 ? value.id : newId(),
        folder,
        port,
        readOnly: value.readOnly === true,
        discoverable: value.discoverable !== false,
        allowedIps: Array.isArray(value.allowedIps)
          ? value.allowedIps.filter((ip): ip is string => typeof ip === 'string' && ip.length > 0)
          : [],
      })
    }
    return out
  } catch {
    return []
  }
}

function splitIps(text: string): string[] {
  return text
    .split(',')
    .map((value) => value.trim())
    .filter((value) => value.length > 0)
}

function readInterval(): number {
  const raw = Number(readStore(INTERVAL_KEY) ?? String(DEFAULT_INTERVAL))
  return Number.isInteger(raw) && raw >= MIN_INTERVAL && raw <= MAX_INTERVAL
    ? raw
    : DEFAULT_INTERVAL
}

function parseNamedPresets(raw: string | null): NamedPreset[] {
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    const names = new Set<string>()
    const out: NamedPreset[] = []
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue
      const value = item as Record<string, unknown>
      const name = typeof value.name === 'string' ? value.name.trim() : ''
      const port = typeof value.port === 'number' ? value.port : Number(value.port)
      if (!name || !isValidPort(port) || names.has(name.toLowerCase())) continue
      names.add(name.toLowerCase())
      out.push({
        id: typeof value.id === 'string' && value.id.length > 0 ? value.id : newId(),
        name,
        port,
        readOnly: value.readOnly === true,
        discoverable: value.discoverable !== false,
        allowedIps: Array.isArray(value.allowedIps)
          ? value.allowedIps.filter(
              (ip): ip is string => typeof ip === 'string' && ip.length > 0,
            )
          : [],
      })
    }
    return out
  } catch {
    return []
  }
}

function parsePresets(raw: string | null): Record<string, Preset> {
  if (!raw) return {}
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const out: Record<string, Preset> = {}
    for (const [folder, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!value || typeof value !== 'object') continue
      const preset = value as Record<string, unknown>
      const port = typeof preset.port === 'number' ? preset.port : Number(preset.port)
      if (!folder.trim() || !isValidPort(port)) continue
      out[folder.trim().toLowerCase()] = {
        port,
        readOnly: preset.readOnly === true,
        discoverable: preset.discoverable !== false,
        allowedIps: Array.isArray(preset.allowedIps)
          ? preset.allowedIps.filter(
              (ip): ip is string => typeof ip === 'string' && ip.length > 0,
            )
          : [],
      }
    }
    return out
  } catch {
    return {}
  }
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

export function SharePanel({
  bridge,
  platform,
  sessions,
  onSessions,
  nowMs,
  incomingFolder,
  onIncomingHandled,
  startAllSignal,
  highlight,
  openPresetsSignal,
}: SharePanelProps) {
  const [folders, setFolders] = useState<ShareFolder[]>(() => parseFolders(readStore(FOLDERS_KEY)))
  const [presets, setPresets] = useState<Record<string, Preset>>(() =>
    parsePresets(readStore(PRESETS_KEY)),
  )
  const [namedPresets, setNamedPresets] = useState<NamedPreset[]>(() =>
    parseNamedPresets(readStore(NAMED_KEY)),
  )
  const [draft, setDraft] = useState<Draft | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [dialogError, setDialogError] = useState<string | null>(null)
  const [cardErrors, setCardErrors] = useState<Record<string, CardError>>({})
  const [notice, setNotice] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<Confirm | null>(null)
  const [missing, setMissing] = useState<Set<string>>(new Set())
  const [shellMenu, setShellMenu] = useState<boolean | null>(null)
  const [intervalSeconds, setIntervalSeconds] = useState(readInterval)
  const [intervalText, setIntervalText] = useState(() => String(readInterval()))
  const [presetManagerOpen, setPresetManagerOpen] = useState(false)
  const [selectedPresetId, setSelectedPresetId] = useState('')
  const [presetName, setPresetName] = useState('')
  const [presetError, setPresetError] = useState<string | null>(null)
  const [presetNotice, setPresetNotice] = useState<string | null>(null)
  const [presetFileNotice, setPresetFileNotice] = useState<string | null>(null)
  const [presetFileError, setPresetFileError] = useState<string | null>(null)
  const [highlightedId, setHighlightedId] = useState<string | null>(null)
  const checkSeq = useRef(0)
  const foldersRef = useRef(folders)
  foldersRef.current = folders
  const notifiedRef = useRef<Set<string>>(new Set())
  const cardRefs = useRef<Record<string, HTMLElement | null>>({})

  const sessionByPort = useMemo(
    () => new Map(sessions.map((session) => [session.port, session])),
    [sessions],
  )
  const runningCount = folders.filter((entry) => sessionByPort.has(entry.port)).length

  useEffect(() => {
    writeStore(FOLDERS_KEY, JSON.stringify(folders))
  }, [folders])

  useEffect(() => {
    writeStore(PRESETS_KEY, JSON.stringify(presets))
  }, [presets])

  useEffect(() => {
    writeStore(NAMED_KEY, JSON.stringify(namedPresets))
  }, [namedPresets])

  // Sesi yang berjalan tanpa entri di daftar (misalnya dari versi lama) tetap
  // ditampilkan supaya bisa dihentikan dari sini.
  useEffect(() => {
    if (sessions.length === 0) return
    const known = new Set(folders.map((entry) => entry.port))
    if (sessions.every((session) => known.has(session.port))) return
    setFolders((current) => {
      let changed = false
      const next = [...current]
      for (const session of sessions) {
        if (next.some((entry) => entry.port === session.port)) continue
        next.push({
          id: newId(),
          folder: session.folder,
          port: session.port,
          readOnly: session.readOnly,
          discoverable: session.discoverable,
          allowedIps: session.allowedIps,
        })
        changed = true
      }
      return changed ? next : current
    })
  }, [sessions, folders])

  useEffect(() => {
    if (!incomingFolder) return
    const existing = folders.find((entry) => sameFolder(entry.folder, incomingFolder))
    if (existing) {
      setNotice(`Folder ini sudah ada di daftar pada port ${existing.port}.`)
    } else {
      const preset = presets[incomingFolder.trim().toLowerCase()]
      const usedPorts = folders.map((item) => item.port)
      const entry: ShareFolder = {
        id: newId(),
        folder: incomingFolder,
        port:
          preset && !usedPorts.includes(preset.port)
            ? preset.port
            : nextAvailablePort(usedPorts),
        readOnly: preset?.readOnly ?? savedReadOnly(),
        discoverable: preset?.discoverable ?? savedDiscoverable(),
        allowedIps: preset?.allowedIps ?? splitIps(savedAllowedIps()),
      }
      setFolders((current) => [...current, entry])
      setNotice(`Folder ${folderName(entry.folder)} ditambahkan ke daftar. Tekan Mulai untuk membagikan.`)
    }
    onIncomingHandled()
  }, [incomingFolder, folders, presets, onIncomingHandled])

  useEffect(() => {
    let active = true
    void bridge
      .shellMenuEnabled()
      .then((enabled) => {
        if (active) setShellMenu(enabled)
      })
      .catch(() => {
        if (active) setShellMenu(null)
      })
    return () => {
      active = false
    }
  }, [bridge])

  const checkMissing = useCallback(() => {
    const paths = foldersRef.current.map((entry) => entry.folder)
    if (paths.length === 0) {
      setMissing((previous) => (previous.size === 0 ? previous : new Set()))
      return
    }
    const seq = checkSeq.current + 1
    checkSeq.current = seq
    void bridge
      .checkFolders(paths)
      .then((flags) => {
        if (seq !== checkSeq.current) return
        const next = new Set<string>()
        paths.forEach((path, index) => {
          if (!flags[index]) next.add(path.toLowerCase())
        })
        setMissing((previous) => {
          if (previous.size === next.size && [...next].every((path) => previous.has(path))) {
            return previous
          }
          return next
        })
      })
      .catch(() => undefined)
  }, [bridge])

  useEffect(() => {
    checkMissing()
  }, [folders, checkMissing])

  useEffect(() => {
    const onFocus = () => checkMissing()
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [checkMissing])

  useEffect(() => {
    const timer = setInterval(() => checkMissing(), intervalSeconds * 1000)
    return () => clearInterval(timer)
  }, [checkMissing, intervalSeconds])

  // Error kartu hilang sendiri setelah 10 detik; tombol Coba lagi tetap ada
  // selama error tampil.
  useEffect(() => {
    if (Object.keys(cardErrors).length === 0) return
    const timer = setInterval(() => {
      const now = Date.now()
      setCardErrors((current) => {
        let changed = false
        const next = { ...current }
        for (const [id, item] of Object.entries(current)) {
          if (now - item.at >= 10_000) {
            delete next[id]
            changed = true
          }
        }
        return changed ? next : current
      })
    }, 1000)
    return () => clearInterval(timer)
  }, [cardErrors])

  // Sorot kartu saat notifikasi folder hilang diklik.
  useEffect(() => {
    if (!highlight) return
    const key = highlight.folder.toLowerCase()
    const entry = foldersRef.current.find((item) => item.folder.toLowerCase() === key)
    if (!entry) return
    cardRefs.current[entry.id]?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    setHighlightedId(entry.id)
    const timer = setTimeout(() => setHighlightedId(null), 4000)
    return () => clearTimeout(timer)
  }, [highlight])

  // Aksi tray "Kelola preset".
  useEffect(() => {
    if (openPresetsSignal === 0) return
    setPresetFileNotice(null)
    setPresetFileError(null)
    setPresetManagerOpen(true)
  }, [openPresetsSignal])

  // Notifikasi hanya sekali saat folder berjalan berubah dari ada menjadi hilang.
  useEffect(() => {
    const runningPorts = new Set(sessions.map((session) => session.port))
    for (const entry of folders) {
      const key = entry.folder.toLowerCase()
      if (!missing.has(key)) {
        notifiedRef.current.delete(key)
        continue
      }
      if (!runningPorts.has(entry.port)) continue
      if (notifiedRef.current.has(key)) continue
      notifiedRef.current.add(key)
      void bridge.notifyMissingFolder(entry.folder).catch(() => undefined)
    }
  }, [missing, folders, sessions, bridge])

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(null), 1600)
    return () => clearTimeout(timer)
  }, [copied])

  useEffect(() => {
    if (!draft && !confirm && !presetManagerOpen) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (confirm) setConfirm(null)
      else if (presetManagerOpen) setPresetManagerOpen(false)
      else {
        setDraft(null)
        setEditingId(null)
        setDialogError(null)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [draft, confirm, presetManagerOpen])

  const editingEntry = editingId === null ? null : folders.find((entry) => entry.id === editingId) ?? null
  const draftFolder = draft?.folder.trim() ?? ''
  const draftPortNumber = draft ? Number(draft.port) : Number.NaN
  const draftDuplicateFolder =
    draft !== null &&
    draftFolder.length > 0 &&
    folders.some((entry) => entry.id !== editingId && sameFolder(entry.folder, draftFolder))
  const draftPortUsed =
    draft !== null && folders.some((entry) => entry.id !== editingId && entry.port === draftPortNumber)
  const draftFolderError = draftDuplicateFolder ? 'Folder ini sudah ada di daftar.' : null
  const draftPortError =
    draft === null || draft.port.trim().length === 0
      ? null
      : !isValidPort(draftPortNumber)
        ? 'Port harus 1024 sampai 65535.'
        : draftPortUsed
          ? 'Port ini sudah dipakai folder lain di daftar.'
          : null
  const canSave =
    draft !== null &&
    draftFolder.length > 0 &&
    !draftDuplicateFolder &&
    isValidPort(draftPortNumber) &&
    !draftPortUsed

  const intervalNumber = Number(intervalText)
  const intervalError =
    intervalText.trim().length === 0 ||
    !Number.isInteger(intervalNumber) ||
    intervalNumber < MIN_INTERVAL ||
    intervalNumber > MAX_INTERVAL
      ? `Isi ${MIN_INTERVAL} sampai ${MAX_INTERVAL} detik.`
      : null

  const setCardError = (
    id: string,
    message: string | null,
    action: CardError['action'] = 'start',
  ) => {
    setCardErrors((current) => {
      if (message === null) {
        if (!(id in current)) return current
        const next = { ...current }
        delete next[id]
        return next
      }
      const existing = current[id]
      if (existing && existing.message === message && existing.action === action) return current
      return { ...current, [id]: { message, action, at: Date.now() } }
    })
  }

  const rememberPreset = (folder: string, preset: Preset) => {
    const key = folder.trim().toLowerCase()
    if (!key) return
    setPresets((current) => {
      const existing = current[key]
      if (
        existing &&
        existing.port === preset.port &&
        existing.readOnly === preset.readOnly &&
        existing.discoverable === preset.discoverable &&
        existing.allowedIps.join(',') === preset.allowedIps.join(',')
      ) {
        return current
      }
      return { ...current, [key]: preset }
    })
  }

  const applySettings = (current: Draft, preset: Preset): Draft => {
    const usedPorts = folders
      .filter((entry) => entry.id !== editingId)
      .map((entry) => entry.port)
    const port = usedPorts.includes(preset.port)
      ? nextAvailablePort(usedPorts)
      : preset.port
    return {
      ...current,
      port: String(port),
      readOnly: preset.readOnly,
      discoverable: preset.discoverable,
      allowedIps: preset.allowedIps.join(', '),
    }
  }

  const applyPreset = (current: Draft, folder: string): Draft => {
    const preset = presets[folder.trim().toLowerCase()]
    return preset ? { ...applySettings(current, preset), folder } : { ...current, folder }
  }

  const openAdd = () => {
    setError(null)
    setDialogError(null)
    setPresetError(null)
    setPresetNotice(null)
    setPresetName('')
    setSelectedPresetId('')
    setEditingId(null)
    const base: Draft = {
      folder: folders.some((entry) => sameFolder(entry.folder, DEFAULT_FOLDER)) ? '' : DEFAULT_FOLDER,
      port: String(nextAvailablePort(folders.map((entry) => entry.port))),
      readOnly: savedReadOnly(),
      discoverable: savedDiscoverable(),
      allowedIps: savedAllowedIps(),
    }
    setDraft(base.folder && presets[base.folder.toLowerCase()] ? applyPreset(base, base.folder) : base)
  }

  const openEdit = (entry: ShareFolder) => {
    setError(null)
    setDialogError(null)
    setPresetError(null)
    setPresetNotice(null)
    setPresetName('')
    setSelectedPresetId('')
    setEditingId(entry.id)
    setDraft({
      folder: entry.folder,
      port: String(entry.port),
      readOnly: entry.readOnly,
      discoverable: entry.discoverable,
      allowedIps: entry.allowedIps.join(', '),
    })
  }

  const pickDraftFolder = async () => {
    setBusy('pick')
    setDialogError(null)
    try {
      const picked = await bridge.pickFolder()
      if (picked) {
        setSelectedPresetId('')
        setDraft((current) => (current ? applyPreset(current, picked) : current))
      }
    } catch (cause) {
      setDialogError(cause instanceof Error ? cause.message : 'Folder tidak bisa dipilih.')
    } finally {
      setBusy(null)
    }
  }

  const applyNamedPreset = (id: string) => {
    setSelectedPresetId(id)
    if (!id) return
    const preset = namedPresets.find((item) => item.id === id)
    if (!preset) return
    setDraft((current) => (current ? applySettings(current, preset) : current))
  }

  const saveNamedPreset = () => {
    if (!draft) return
    const name = presetName.trim()
    if (!name) {
      setPresetError('Nama preset masih kosong.')
      return
    }
    if (!isValidPort(draftPortNumber)) {
      setPresetError('Port belum valid.')
      return
    }
    const settings: Preset = {
      port: draftPortNumber,
      readOnly: draft.readOnly,
      discoverable: draft.discoverable,
      allowedIps: splitIps(draft.allowedIps),
    }
    const existing = namedPresets.find(
      (item) => item.name.toLowerCase() === name.toLowerCase(),
    )
    const id = existing?.id ?? newId()
    setNamedPresets((current) => [
      ...current.filter((item) => item.id !== id),
      { id, name, ...settings },
    ])
    setSelectedPresetId(id)
    setPresetName('')
    setPresetError(null)
    setPresetNotice(`Preset ${name} disimpan.`)
  }

  const removeNamedPreset = (id: string) => {
    setNamedPresets((current) => current.filter((item) => item.id !== id))
    if (selectedPresetId === id) setSelectedPresetId('')
  }

  const removePathPreset = (key: string) => {
    setPresets((current) => {
      if (!(key in current)) return current
      const next = { ...current }
      delete next[key]
      return next
    })
  }

  const exportPresetFile = async () => {
    setBusy('preset-export')
    setPresetFileError(null)
    setPresetFileNotice(null)
    try {
      const payload = {
        app: 'r-drive',
        version: 1,
        pathPresets: presets,
        namedPresets: namedPresets.map((preset) => ({
          name: preset.name,
          port: preset.port,
          readOnly: preset.readOnly,
          discoverable: preset.discoverable,
          allowedIps: preset.allowedIps,
        })),
      }
      const path = await bridge.exportPresets(JSON.stringify(payload, null, 2))
      if (path) setPresetFileNotice(`Preset diekspor ke ${path}.`)
    } catch (cause) {
      setPresetFileError(cause instanceof Error ? cause.message : 'Preset gagal diekspor.')
    } finally {
      setBusy(null)
    }
  }

  const importPresetFile = async () => {
    setBusy('preset-import')
    setPresetFileError(null)
    setPresetFileNotice(null)
    try {
      const raw = await bridge.importPresets()
      if (!raw) return
      const parsed = JSON.parse(raw) as {
        pathPresets?: unknown
        namedPresets?: unknown
      }
      const importedPaths = parsePresets(JSON.stringify(parsed.pathPresets ?? {}))
      const importedNamed = parseNamedPresets(
        JSON.stringify(parsed.namedPresets ?? []),
      ).map((preset) => ({ ...preset, id: newId() }))
      if (Object.keys(importedPaths).length === 0 && importedNamed.length === 0) {
        throw new Error('Berkas tidak berisi preset yang dikenali.')
      }
      setPresets((current) => ({ ...current, ...importedPaths }))
      setNamedPresets((current) => {
        const importedNames = new Set(importedNamed.map((preset) => preset.name.toLowerCase()))
        return [
          ...current.filter((preset) => !importedNames.has(preset.name.toLowerCase())),
          ...importedNamed,
        ]
      })
      setPresetFileNotice(
        `Impor selesai: ${Object.keys(importedPaths).length} preset path, ${importedNamed.length} preset bernama.`,
      )
    } catch (cause) {
      setPresetFileError(cause instanceof Error ? cause.message : 'Berkas preset tidak bisa diimpor.')
    } finally {
      setBusy(null)
    }
  }

  const onIntervalChange = (value: string) => {
    const digits = value.replace(/[^0-9]/g, '').slice(0, 4)
    setIntervalText(digits)
    const number = Number(digits)
    if (Number.isInteger(number) && number >= MIN_INTERVAL && number <= MAX_INTERVAL) {
      setIntervalSeconds(number)
      writeStore(INTERVAL_KEY, String(number))
    }
  }

  const saveDialog = async () => {
    if (!draft || !canSave) return
    const allowedIps = splitIps(draft.allowedIps)
    setDialogError(null)
    writeStore(LAN_KEY, draft.discoverable ? '1' : '0')
    writeStore(ALLOW_KEY, draft.allowedIps)
    writeStore(READ_ONLY_KEY, draft.readOnly ? '1' : '0')

    if (editingEntry) {
      const running = sessionByPort.has(editingEntry.port)
      setBusy(`save:${editingEntry.id}`)
      setError(null)
      try {
        if (running) {
          await bridge.stopShare(editingEntry.port)
          onSessions((current) => current.filter((session) => session.port !== editingEntry.port))
        }
        setFolders((current) =>
          current.map((item) =>
            item.id === editingEntry.id
              ? {
                  ...item,
                  folder: draftFolder,
                  port: draftPortNumber,
                  readOnly: draft.readOnly,
                  discoverable: draft.discoverable,
                  allowedIps,
                }
              : item,
          ),
        )
        rememberPreset(draftFolder, {
          port: draftPortNumber,
          readOnly: draft.readOnly,
          discoverable: draft.discoverable,
          allowedIps,
        })
        setNotice(
          running
            ? `Sesi folder ${folderName(draftFolder)} dihentikan karena pengaturan berubah. Tekan Mulai lagi.`
            : `Pengaturan folder ${folderName(draftFolder)} disimpan.`,
        )
        setDraft(null)
        setEditingId(null)
      } catch (cause) {
        setDialogError(cause instanceof Error ? cause.message : 'Pengaturan folder gagal disimpan.')
      } finally {
        setBusy(null)
      }
      return
    }

    const entry: ShareFolder = {
      id: newId(),
      folder: draftFolder,
      port: draftPortNumber,
      readOnly: draft.readOnly,
      discoverable: draft.discoverable,
      allowedIps,
    }
    setFolders((current) => [...current, entry])
    rememberPreset(draftFolder, {
      port: draftPortNumber,
      readOnly: draft.readOnly,
      discoverable: draft.discoverable,
      allowedIps,
    })
    setDraft(null)
    setEditingId(null)
    setNotice(`Folder ${folderName(entry.folder)} ditambahkan ke daftar. Tekan Mulai untuk membagikan.`)
  }

  const start = async (entry: ShareFolder): Promise<boolean> => {
    if (missing.has(entry.folder.toLowerCase())) return false
    setBusy(`start:${entry.id}`)
    setError(null)
    setCardError(entry.id, null)
    setNotice(null)
    try {
      const created = await bridge.startShare({
        folder: entry.folder,
        port: entry.port,
        readOnly: entry.readOnly,
        discoverable: entry.discoverable,
        allowedIps: entry.allowedIps,
      })
      onSessions((current) =>
        current.some((session) => session.port === created.port) ? current : [...current, created],
      )
      setNotice(`Folder ${created.folderName} dibagikan di port ${created.port}.`)
      return true
    } catch (cause) {
      setCardError(
        entry.id,
        cause instanceof Error ? cause.message : 'Sesi gagal dimulai.',
        'start',
      )
      return false
    } finally {
      setBusy(null)
    }
  }

  const stopEntry = async (entry: ShareFolder) => {
    setBusy(`stop:${entry.id}`)
    setError(null)
    setCardError(entry.id, null)
    try {
      await bridge.stopShare(entry.port)
      onSessions((current) => current.filter((session) => session.port !== entry.port))
      setNotice(`Folder ${folderName(entry.folder)} di port ${entry.port} dihentikan.`)
      setConfirm(null)
    } catch (cause) {
      setCardError(
        entry.id,
        cause instanceof Error ? cause.message : 'Sesi gagal dihentikan.',
        'stop',
      )
    } finally {
      setBusy(null)
    }
  }

  const removeEntry = async (entry: ShareFolder) => {
    const running = sessionByPort.has(entry.port)
    setBusy(`remove:${entry.id}`)
    setError(null)
    setCardError(entry.id, null)
    try {
      if (running) {
        await bridge.stopShare(entry.port)
        onSessions((current) => current.filter((session) => session.port !== entry.port))
      }
      setFolders((current) => current.filter((item) => item.id !== entry.id))
      setNotice(`Folder ${folderName(entry.folder)} dihapus dari daftar.`)
      setConfirm(null)
    } catch (cause) {
      setCardError(
        entry.id,
        cause instanceof Error ? cause.message : 'Folder gagal dihapus.',
        'remove',
      )
    } finally {
      setBusy(null)
    }
  }

  const retryCardError = (entry: ShareFolder) => {
    const item = cardErrors[entry.id]
    if (!item) return
    setCardError(entry.id, null)
    if (item.action === 'start') void start(entry)
    else if (item.action === 'stop') void stopEntry(entry)
    else void removeEntry(entry)
  }

  const toggleShellMenu = async (enabled: boolean) => {
    setBusy('shell')
    setError(null)
    try {
      const applied = await bridge.setShellMenu(enabled)
      setShellMenu(applied)
      setNotice(applied ? 'Menu klik kanan Explorer diaktifkan.' : 'Menu klik kanan Explorer dimatikan.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Preferensi menu klik kanan gagal disimpan.')
    } finally {
      setBusy(null)
    }
  }

  const copy = async (key: string, text: string) => {
    const ok = await copyText(text)
    setCopied(ok ? key : null)
    if (!ok) setError('Clipboard ditolak sistem. Salin manual dari kotak alamat.')
  }

  const confirmEntry = confirm ? folders.find((entry) => entry.id === confirm.id) ?? null : null
  const confirmRunning = confirmEntry ? sessionByPort.has(confirmEntry.port) : false

  const runConfirm = async () => {
    if (!confirmEntry || !confirm) return
    if (confirm.kind === 'stop') await stopEntry(confirmEntry)
    else await removeEntry(confirmEntry)
  }

  // Aksi tray "Mulai semua folder". Daftar folder hanya ada di UI, jadi backend
  // mengirim sinyal dan UI yang memulai sesi satu per satu.
  useEffect(() => {
    if (startAllSignal === 0) return
    const entries = foldersRef.current.filter(
      (entry) => !sessionByPort.has(entry.port) && !missing.has(entry.folder.toLowerCase()),
    )
    if (entries.length === 0) {
      setNotice('Tidak ada folder berhenti yang bisa dimulai.')
      return
    }
    setNotice(`Memulai ${entries.length} folder...`)
    void (async () => {
      let started = 0
      let failed = 0
      for (const entry of entries) {
        if (await start(entry)) started += 1
        else failed += 1
      }
      const summary = `${started} folder berbagi${failed > 0 ? `, ${failed} gagal` : ''}.`
      setNotice(`Mulai semua selesai. ${summary}`)
      void bridge
        .notifyMessage('Mulai semua selesai', summary)
        .catch(() => undefined)
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startAllSignal])

  return (
    <>
      <Panel
        title="Bagikan folder"
        meta={folders.length === 0 ? 'belum ada folder' : `${folders.length} folder, ${runningCount} berjalan`}
        icon={<FolderIcon size={14} />}
        footer={
          <>
            <Button
              variant="primary"
              icon={<FolderIcon size={14} />}
              onClick={openAdd}
              disabled={busy !== null}
            >
              Tambah folder
            </Button>
            <span className="spacer" />
            <span className="field-hint">Tiap folder memakai port sendiri</span>
          </>
        }
      >
        {error ? (
          <Alert tone="danger" title="Gagal">
            {error}
          </Alert>
        ) : null}

        {notice ? (
          <Alert tone="success" title="Selesai">
            {notice}
          </Alert>
        ) : null}

        <div className="section">
          <div className="row-wrap">
            <span className="section-label">Folder dibagikan</span>
            <Tag tone={runningCount > 0 ? 'success' : 'neutral'}>
              {runningCount > 0 ? (
                <>
                  <StatusDot tone="live" /> {runningCount} berjalan
                </>
              ) : (
                `${folders.length} folder`
              )}
            </Tag>
          </div>

          {folders.length === 0 ? (
            <EmptyState
              title="Belum ada folder"
              hint="Tekan Tambah folder, pilih foldernya, lalu tekan Mulai di kartu folder untuk membagikan."
            />
          ) : (
            <div className="share-list">
              {folders.map((entry) => {
                const session = sessionByPort.get(entry.port) ?? null
                const isMissing = missing.has(entry.folder.toLowerCase())
                const cardError = cardErrors[entry.id]
                const uncKey = `${entry.port}:unc`
                const tokenKey = `${entry.port}:token`
                return (
                  <article
                    ref={(node) => {
                      cardRefs.current[entry.id] = node
                    }}
                    className={`share-card${highlightedId === entry.id ? ' is-highlighted' : ''}`}
                    data-running={session ? 'true' : 'false'}
                    data-missing={isMissing ? 'true' : 'false'}
                    key={entry.id}
                  >
                    <div className="share-card-head">
                      <div className="share-card-title">
                        <span className="share-name">{folderName(entry.folder)}</span>
                        <Tag tone={session ? 'success' : 'neutral'}>
                          {session ? (
                            <>
                              <StatusDot tone="live" /> berjalan
                            </>
                          ) : (
                            'berhenti'
                          )}
                        </Tag>
                        <Tag tone={entry.readOnly ? 'warning' : 'neutral'}>
                          {entry.readOnly ? 'hanya baca' : 'baca tulis'}
                        </Tag>
                        {isMissing ? <Tag tone="danger">folder tidak ditemukan</Tag> : null}
                      </div>
                      <div className="share-card-actions">
                        <span className="share-port">:{entry.port}</span>
                        <Button
                          size="sm"
                          variant="quiet"
                          onClick={() => openEdit(entry)}
                          disabled={busy !== null}
                        >
                          Ubah
                        </Button>
                        {session ? (
                          <Button
                            size="sm"
                            variant="danger"
                            icon={<PowerIcon size={13} />}
                            onClick={() => setConfirm({ kind: 'stop', id: entry.id })}
                            disabled={busy !== null}
                          >
                            Hentikan
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="quiet"
                            icon={<PowerIcon size={13} />}
                            onClick={() => void start(entry)}
                            disabled={busy !== null || isMissing}
                            title={isMissing ? 'Folder tidak ditemukan.' : undefined}
                          >
                            {busy === `start:${entry.id}` ? 'Memulai...' : 'Mulai'}
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="quiet"
                          onClick={() => setConfirm({ kind: 'remove', id: entry.id })}
                          disabled={busy !== null}
                        >
                          Hapus
                        </Button>
                      </div>
                    </div>

                    <div className="share-path" title={entry.folder}>
                      {entry.folder}
                    </div>

                    {cardError ? (
                      <Alert
                        tone="danger"
                        title="Gagal"
                        actions={
                          <>
                            <Button size="sm" onClick={() => retryCardError(entry)}>
                              Coba lagi
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setCardError(entry.id, null)}
                            >
                              Tutup
                            </Button>
                          </>
                        }
                      >
                        {cardError.message}
                      </Alert>
                    ) : null}

                    {session ? (
                      <>
                        <div className="unc-box">
                          <code>{session.unc}</code>
                          <Button
                            size="sm"
                            variant="quiet"
                            icon={copied === uncKey ? <CheckIcon size={13} /> : <CopyIcon size={13} />}
                            onClick={() => void copy(uncKey, session.unc)}
                          >
                            {copied === uncKey ? 'Tersalin' : 'Salin'}
                          </Button>
                        </div>

                        <div className="share-secrets">
                          <Field label="Token sesi" htmlFor={`share-token-${entry.port}`}>
                            <div className="input-group">
                              <input
                                id={`share-token-${entry.port}`}
                                className="input input--data"
                                value={session.token}
                                readOnly
                                onFocus={(event) => event.currentTarget.select()}
                              />
                              <Button
                                size="md"
                                variant="quiet"
                                icon={copied === tokenKey ? <CheckIcon size={13} /> : <CopyIcon size={13} />}
                                onClick={() => void copy(tokenKey, session.token)}
                              >
                                {copied === tokenKey ? 'Tersalin' : 'Salin'}
                              </Button>
                            </div>
                          </Field>
                          <div className="field">
                            <span className="field-label">Kode pairing</span>
                            <div className="share-pair">
                              <code>{session.pairingCode}</code>
                              <span className="field-hint">Diketik di PC tujuan.</span>
                            </div>
                          </div>
                        </div>

                        <div className="row-wrap">
                          <Tag tone="neutral">{session.requests} permintaan</Tag>
                          <Tag tone="neutral">{formatUptime(session.startedAtMs, nowMs)}</Tag>
                          <Tag tone={session.discoverable ? 'success' : 'neutral'}>
                            {session.discoverable ? 'siaran LAN aktif' : 'siaran LAN mati'}
                          </Tag>
                          <Tag tone="neutral">
                            {session.allowedIps.length > 0
                              ? `batas ${session.allowedIps.length} IP`
                              : 'semua IP LAN'}
                          </Tag>
                        </div>

                        <p className="field-hint">
                          Di PC tujuan, pakai alamat di atas lalu ketik kode pairing. Token berganti tiap sesi.
                        </p>
                      </>
                    ) : (
                      <>
                        <div className="row-wrap">
                          <Tag tone={entry.discoverable ? 'success' : 'neutral'}>
                            {entry.discoverable ? 'siaran LAN aktif' : 'siaran LAN mati'}
                          </Tag>
                          <Tag tone="neutral">
                            {entry.allowedIps.length > 0
                              ? `batas ${entry.allowedIps.length} IP`
                              : 'semua IP LAN'}
                          </Tag>
                        </div>
                        {isMissing ? (
                          <p className="field-hint">
                            Path folder tidak ditemukan. Pindahkan folder kembali ke path ini, atau hapus dari daftar.
                          </p>
                        ) : (
                          <p className="field-hint">
                            Folder ini ada di daftar tetapi belum dibagikan. Tekan Mulai untuk memulai sesi.
                          </p>
                        )}
                      </>
                    )}
                  </article>
                )
              })}
            </div>
          )}
        </div>

        <div className="section">
          <div className="row-wrap">
            <span className="section-label">Pemeriksaan folder</span>
            <Tag tone="neutral">tiap {intervalSeconds} detik</Tag>
          </div>
          <Field
            label="Periksa folder tiap (detik)"
            htmlFor="check-interval"
            hint="5 sampai 3600 detik."
            error={intervalError ?? undefined}
          >
            <input
              id="check-interval"
              className="input input--data"
              inputMode="numeric"
              value={intervalText}
              onChange={(event) => onIntervalChange(event.target.value)}
              onBlur={() => {
                if (intervalError) setIntervalText(String(intervalSeconds))
              }}
              aria-invalid={intervalError !== null}
            />
          </Field>
        </div>

        <div className="section">
          <div className="row-wrap">
            <span className="section-label">Integrasi Explorer</span>
            <Tag tone={shellMenu ? 'success' : 'neutral'}>
              {shellMenu === null ? 'tidak diketahui' : shellMenu ? 'aktif' : 'mati'}
            </Tag>
          </div>
          <Switch
            label="Menu klik kanan Explorer"
            description="Tampilkan Tambah ke r-drive pada klik kanan folder, dan aksi buka atau lepas pada drive r-drive."
            checked={shellMenu === true}
            onChange={(checked) => void toggleShellMenu(checked)}
            disabled={busy !== null || shellMenu === null}
          />
        </div>

        <div className="section">
          <div className="row-wrap">
            <span className="section-label">Preset pengaturan</span>
            <Tag tone="neutral">
              {namedPresets.length} bernama, {Object.keys(presets).length} per path
            </Tag>
          </div>
          <div className="actions-row">
            <Button
              size="sm"
              variant="quiet"
              onClick={() => {
                setPresetFileNotice(null)
                setPresetFileError(null)
                setPresetManagerOpen(true)
              }}
              disabled={busy !== null}
            >
              Kelola preset
            </Button>
          </div>
          <p className="field-hint">
            Preset per path terisi otomatis. Preset bernama bisa dipakai ke folder lain lewat dialog
            Tambah atau Ubah.
          </p>
        </div>

        {runningCount > 0 ? (
          <Alert tone="warning" title="Lalu lintas tidak terenkripsi">
            WebDAV berjalan tanpa TLS. Siapa pun yang bisa menyadap jaringan ini dapat membaca token
            dan isi file. Pakai hanya di LAN yang Anda percaya.
          </Alert>
        ) : null}
      </Panel>

      {draft ? (
        <div
          className="dialog-backdrop"
          role="presentation"
          onClick={() => {
            setDraft(null)
            setEditingId(null)
            setDialogError(null)
          }}
        >
          <div
            className="dialog dialog--form"
            role="dialog"
            aria-modal="true"
            aria-labelledby="folder-dialog-title"
            onClick={(event) => event.stopPropagation()}
          >
            <h3 className="dialog-title" id="folder-dialog-title">
              {editingEntry ? 'Ubah folder' : 'Tambah folder'}
            </h3>
            <p className="dialog-text">
              {editingEntry
                ? 'Perubahan pada folder yang sedang berjalan akan menghentikan sesinya. Tekan Mulai lagi setelah disimpan.'
                : 'Folder masuk ke daftar dengan status berhenti. Tekan Mulai di kartunya untuk membagikan.'}
            </p>

            {dialogError ? (
              <Alert tone="danger" title="Gagal">
                {dialogError}
              </Alert>
            ) : null}

            <div className="field">
              <span className="field-label">Folder</span>
              <div className="path-row">
                <div className="path-display" data-empty={draft.folder.trim().length === 0}>
                  <span>{draft.folder.trim() || 'Belum dipilih'}</span>
                </div>
                <Button icon={<FolderIcon size={14} />} onClick={pickDraftFolder} disabled={busy !== null}>
                  {busy === 'pick' ? 'Membuka...' : 'Pilih folder'}
                </Button>
              </div>
              {draftFolderError ? (
                <p className="field-error" role="alert">
                  {draftFolderError}
                </p>
              ) : null}
            </div>

            <Field
              label="Preset bernama"
              htmlFor="folder-preset"
              hint="Pilih preset untuk mengisi port, mode, dan batas IP."
            >
              <Select
                id="folder-preset"
                value={selectedPresetId}
                onChange={applyNamedPreset}
                ariaLabel="Preset bernama"
                options={[
                  { value: '', label: 'Tidak pakai preset' },
                  ...namedPresets.map((preset) => ({ value: preset.id, label: preset.name })),
                ]}
              />
            </Field>

            <div className="field-row">
              <Field label="Port" htmlFor="share-port" hint="Samakan di kedua PC." error={draftPortError ?? undefined}>
                <input
                  id="share-port"
                  className="input input--data"
                  inputMode="numeric"
                  value={draft.port}
                  onChange={(event) =>
                    setDraft({ ...draft, port: event.target.value.replace(/[^0-9]/g, '').slice(0, 5) })
                  }
                  aria-invalid={draftPortError !== null}
                />
              </Field>
              <Field label="Alamat PC ini" htmlFor="share-address">
                <input
                  id="share-address"
                  className="input input--data"
                  value={platform?.addresses[0] ?? 'mendeteksi...'}
                  readOnly
                />
              </Field>
            </div>

            <Switch
              label="Hanya baca"
              description="PC lain boleh membuka dan menyalin file, tidak boleh mengubah atau menghapus."
              checked={draft.readOnly}
              onChange={(checked) => setDraft({ ...draft, readOnly: checked })}
              disabled={busy !== null}
            />

            <Switch
              label="Umumkan share ke LAN"
              description="Kalau dimatikan, PC tujuan harus memakai alamat manual dan kode pairing. Tidak ada beacon yang disiarkan."
              checked={draft.discoverable}
              onChange={(checked) => setDraft({ ...draft, discoverable: checked })}
              disabled={busy !== null}
            />

            <Field
              label="Batasi ke IP (opsional)"
              htmlFor="share-allow"
              hint="Pisahkan dengan koma. Kosong berarti semua PC di LAN boleh mencoba, tetap dengan kode pairing."
            >
              <input
                id="share-allow"
                className="input input--data"
                value={draft.allowedIps}
                placeholder="192.168.1.24, 192.168.1.31"
                onChange={(event) => setDraft({ ...draft, allowedIps: event.target.value })}
              />
            </Field>

            <div className="field">
              <span className="field-label">Simpan sebagai preset bernama</span>
              <div className="input-group">
                <input
                  id="preset-name"
                  className="input"
                  value={presetName}
                  placeholder="Nama preset"
                  onChange={(event) => setPresetName(event.target.value)}
                />
                <Button
                  variant="quiet"
                  onClick={saveNamedPreset}
                  disabled={busy !== null || presetName.trim().length === 0}
                >
                  Simpan preset
                </Button>
              </div>
              {presetError ? (
                <p className="field-error" role="alert">
                  {presetError}
                </p>
              ) : null}
              {presetNotice ? <p className="field-hint">{presetNotice}</p> : null}
            </div>

            <div className="dialog-actions">
              <Button
                autoFocus
                onClick={() => {
                  setDraft(null)
                  setEditingId(null)
                  setDialogError(null)
                }}
              >
                Batal
              </Button>
              <Button variant="primary" onClick={() => void saveDialog()} disabled={busy !== null || !canSave}>
                {busy?.startsWith('save:') ? 'Menyimpan...' : editingEntry ? 'Simpan' : 'Tambahkan'}
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {presetManagerOpen ? (
        <div
          className="dialog-backdrop"
          role="presentation"
          onClick={() => setPresetManagerOpen(false)}
        >
          <div
            className="dialog dialog--form"
            role="dialog"
            aria-modal="true"
            aria-labelledby="preset-manager-title"
            onClick={(event) => event.stopPropagation()}
          >
            <h3 className="dialog-title" id="preset-manager-title">
              Kelola preset
            </h3>
            <p className="dialog-text">
              Preset per path terisi otomatis saat folder itu ditambahkan. Preset bernama bisa
              dipakai ke folder mana pun lewat dialog Tambah atau Ubah.
            </p>

            <div className="section">
              <div className="row-wrap">
                <span className="section-label">Preset bernama</span>
                <Tag tone="neutral">{namedPresets.length}</Tag>
              </div>
              {namedPresets.length === 0 ? (
                <p className="field-hint">Belum ada preset bernama.</p>
              ) : (
                <div className="peer-list preset-list">
                  {namedPresets.map((preset) => (
                    <div className="peer" key={preset.id}>
                      <div className="peer-body">
                        <div className="peer-name">
                          {preset.name}
                          <Tag tone={preset.readOnly ? 'warning' : 'neutral'}>
                            {preset.readOnly ? 'hanya baca' : 'baca tulis'}
                          </Tag>
                        </div>
                        <div className="peer-meta">
                          :{preset.port} / {preset.discoverable ? 'LAN aktif' : 'LAN mati'} /{' '}
                          {preset.allowedIps.length > 0
                            ? `${preset.allowedIps.length} IP`
                            : 'semua IP'}
                        </div>
                      </div>
                      <div className="peer-actions">
                        <Button
                          size="sm"
                          variant="quiet"
                          onClick={() => removeNamedPreset(preset.id)}
                        >
                          Hapus
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="section">
              <div className="row-wrap">
                <span className="section-label">Preset per path</span>
                <Tag tone="neutral">{Object.keys(presets).length}</Tag>
              </div>
              {Object.keys(presets).length === 0 ? (
                <p className="field-hint">Belum ada preset per path.</p>
              ) : (
                <div className="peer-list preset-list">
                  {Object.entries(presets).map(([key, preset]) => (
                    <div className="peer" key={key}>
                      <div className="peer-body">
                        <div className="peer-name">{folderName(key)}</div>
                        <div className="peer-meta">
                          {key} / :{preset.port} /{' '}
                          {preset.readOnly ? 'hanya baca' : 'baca tulis'} /{' '}
                          {preset.discoverable ? 'LAN aktif' : 'LAN mati'}
                        </div>
                      </div>
                      <div className="peer-actions">
                        <Button
                          size="sm"
                          variant="quiet"
                          onClick={() => removePathPreset(key)}
                        >
                          Hapus
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {presetFileNotice ? <p className="field-hint">{presetFileNotice}</p> : null}
            {presetFileError ? (
              <p className="field-error" role="alert">
                {presetFileError}
              </p>
            ) : null}

            <div className="dialog-actions">
              <Button
                variant="quiet"
                onClick={() => void exportPresetFile()}
                disabled={
                  busy !== null ||
                  (Object.keys(presets).length === 0 && namedPresets.length === 0)
                }
              >
                {busy === 'preset-export' ? 'Mengekspor...' : 'Ekspor'}
              </Button>
              <Button
                variant="quiet"
                onClick={() => void importPresetFile()}
                disabled={busy !== null}
              >
                {busy === 'preset-import' ? 'Mengimpor...' : 'Impor'}
              </Button>
              <span className="spacer" />
              <Button autoFocus onClick={() => setPresetManagerOpen(false)}>
                Tutup
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {confirm && confirmEntry ? (
        <div className="dialog-backdrop" role="presentation" onClick={() => setConfirm(null)}>
          <div
            className="dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-folder-title"
            onClick={(event) => event.stopPropagation()}
          >
            <h3 className="dialog-title" id="confirm-folder-title">
              {confirm.kind === 'stop'
                ? 'Hentikan folder ini?'
                : confirmRunning
                  ? 'Hentikan dan hapus folder?'
                  : 'Hapus folder dari daftar?'}
            </h3>
            <p className="dialog-text">
              {confirm.kind === 'stop'
                ? `Folder ${folderName(confirmEntry.folder)} di port ${confirmEntry.port} berhenti dibagikan. Drive yang terpasang di PC lain akan terputus sampai sesi dimulai lagi.`
                : confirmRunning
                  ? `Sesi folder ${folderName(confirmEntry.folder)} dihentikan, lalu foldernya dihapus dari daftar.`
                  : `Folder ${folderName(confirmEntry.folder)} dihapus dari daftar. File di disk tidak diubah.`}
            </p>
            <div className="dialog-actions">
              <Button autoFocus onClick={() => setConfirm(null)}>
                Batal
              </Button>
              <Button variant="danger" onClick={() => void runConfirm()} disabled={busy !== null}>
                {busy?.startsWith('stop') || busy?.startsWith('remove')
                  ? 'Memproses...'
                  : confirm.kind === 'stop'
                    ? 'Ya, hentikan'
                    : 'Ya, hapus'}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  )
}
