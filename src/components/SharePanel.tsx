import { useEffect, useState } from 'react'
import { DEFAULT_FOLDER, DEFAULT_PORT, formatUptime, isValidPort } from '../lib/format'
import type { Bridge, PlatformInfo, ShareSession } from '../lib/types'
import { Button } from './Button'
import { Field } from './Field'
import { CheckIcon, CopyIcon, FolderIcon, PowerIcon } from './icons'
import { Panel } from './Panel'
import { Alert, StatusDot, Tag } from './Status'
import { Switch } from './Switch'

export interface SharePanelProps {
  bridge: Bridge
  platform: PlatformInfo | null
  session: ShareSession | null
  onSession: (session: ShareSession | null) => void
  nowMs: number
}

const LAN_KEY = 'rdrive.discoverable'
const ALLOW_KEY = 'rdrive.allowedIps'

function savedDiscoverable(): boolean {
  return window.localStorage.getItem(LAN_KEY) !== '0'
}

function savedAllowedIps(): string {
  return window.localStorage.getItem(ALLOW_KEY) ?? ''
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

export function SharePanel({ bridge, platform, session, onSession, nowMs }: SharePanelProps) {
  const [folder, setFolder] = useState(DEFAULT_FOLDER)
  const [port, setPort] = useState(String(DEFAULT_PORT))
  const [readOnly, setReadOnly] = useState(false)
  const [discoverable, setDiscoverable] = useState(savedDiscoverable)
  const [allowedIps, setAllowedIps] = useState(savedAllowedIps)
  const [busy, setBusy] = useState<'pick' | 'start' | 'stop' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState<'unc' | 'token' | null>(null)
  const [confirmStop, setConfirmStop] = useState(false)

  const portNumber = Number(port)
  const portError = port.trim().length === 0 || !isValidPort(portNumber) ? 'Port harus 1024 sampai 65535.' : null
  const folderError = folder.trim().length === 0 ? 'Pilih folder yang mau dibagikan.' : null

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(null), 1600)
    return () => clearTimeout(timer)
  }, [copied])

  useEffect(() => {
    window.localStorage.setItem(LAN_KEY, discoverable ? '1' : '0')
  }, [discoverable])

  useEffect(() => {
    window.localStorage.setItem(ALLOW_KEY, allowedIps)
  }, [allowedIps])

  useEffect(() => {
    if (!confirmStop) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setConfirmStop(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [confirmStop])

  const pickFolder = async () => {
    setBusy('pick')
    setError(null)
    try {
      const picked = await bridge.pickFolder()
      if (picked) setFolder(picked)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Folder tidak bisa dipilih.')
    } finally {
      setBusy(null)
    }
  }

  const start = async () => {
    if (portError || folderError) return
    setBusy('start')
    setError(null)
    try {
      const created = await bridge.startShare({
        folder: folder.trim(),
        port: portNumber,
        readOnly,
        discoverable,
        allowedIps: allowedIps
          .split(',')
          .map((value) => value.trim())
          .filter((value) => value.length > 0),
      })
      onSession(created)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Sesi gagal dimulai.')
    } finally {
      setBusy(null)
    }
  }

  const stop = async () => {
    setBusy('stop')
    setError(null)
    try {
      await bridge.stopShare()
      onSession(null)
      setConfirmStop(false)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Sesi gagal dihentikan.')
    } finally {
      setBusy(null)
    }
  }

  const copy = async (kind: 'unc' | 'token', text: string) => {
    const ok = await copyText(text)
    setCopied(ok ? kind : null)
    if (!ok) setError('Clipboard ditolak sistem. Salin manual dari kotak alamat.')
  }

  const footer = session ? (
    <>
      <Button
        variant="danger"
        icon={<PowerIcon size={14} />}
        onClick={() => setConfirmStop(true)}
        disabled={busy !== null}
      >
        {busy === 'stop' ? 'Menghentikan...' : 'Hentikan sesi'}
      </Button>
      <span className="spacer" />
      <Tag tone="success">
        <StatusDot tone="live" /> berjalan
      </Tag>
    </>
  ) : (
    <>
      <Button variant="primary" onClick={start} disabled={busy !== null || portError !== null || folderError !== null}>
        {busy === 'start' ? 'Memulai...' : 'Mulai bagikan'}
      </Button>
      <span className="spacer" />
      <span className="field-hint">Port {portNumber || 0} di firewall lokal</span>
    </>
  )

  return (
    <>
      <Panel
        title="Bagikan folder"
        meta={session ? `${session.folderName} pada port ${session.port}` : 'belum berjalan'}
        icon={<FolderIcon size={14} />}
        footer={footer}
      >
        {error ? (
          <Alert tone="danger" title="Gagal">
            {error}
          </Alert>
        ) : null}

        {session ? (
          <>
            <div className="stack-6">
              <span className="field-label">Alamat untuk PC tujuan</span>
              <div className="unc-box">
                <code>{session.unc}</code>
                <Button
                  size="sm"
                  variant="quiet"
                  icon={copied === 'unc' ? <CheckIcon size={13} /> : <CopyIcon size={13} />}
                  onClick={() => void copy('unc', session.unc)}
                >
                  {copied === 'unc' ? 'Tersalin' : 'Salin'}
                </Button>
              </div>
              <p className="field-hint hint-block">
                Di PC tujuan, buka panel Pasang lalu tempel alamat ini, atau ketik host dan tokennya manual.
              </p>
            </div>

            <div className="session-grid">
              <Field label="Token sesi" htmlFor="share-token">
                <div className="input-group">
                  <input
                    id="share-token"
                    className="input input--data"
                    value={session.token}
                    readOnly
                    onFocus={(event) => event.currentTarget.select()}
                  />
                  <Button
                    size="md"
                    variant="quiet"
                    icon={copied === 'token' ? <CheckIcon size={13} /> : <CopyIcon size={13} />}
                    onClick={() => void copy('token', session.token)}
                  >
                    {copied === 'token' ? 'Tersalin' : 'Salin'}
                  </Button>
                </div>
              </Field>
              <Tag tone={session.readOnly ? 'warning' : 'neutral'}>{session.readOnly ? 'hanya baca' : 'baca tulis'}</Tag>
            </div>

            <div className="stat-row">
              <div className="stat">
                <span className="stat-label">Folder</span>
                <span className="stat-value" title={session.folder}>
                  {session.folder}
                </span>
              </div>
              <div className="stat">
                <span className="stat-label">Permintaan</span>
                <span className="stat-value">{session.requests}</span>
              </div>
              <div className="stat">
                <span className="stat-label">Berjalan</span>
                <span className="stat-value">{formatUptime(session.startedAtMs, nowMs)}</span>
              </div>
            </div>

            <div className="section">
              <span className="section-label">Kode pairing untuk PC tujuan</span>
              <div className="pair-code">
                <code>{session.pairingCode}</code>
                <span className="field-hint">
                  {session.discoverable
                    ? 'Share ini disiarkan di LAN. Pilih dari daftar di PC tujuan, lalu ketik kode ini.'
                    : 'Share ini tidak disiarkan. Isi alamat manual di PC tujuan, lalu ketik kode ini.'}
                </span>
              </div>
              <div className="row-wrap">
                <Tag tone="neutral">
                  {session.allowedIps.length > 0
                    ? `batas ${session.allowedIps.length} IP`
                    : 'semua IP LAN'}
                </Tag>
                <Tag tone={session.discoverable ? 'success' : 'neutral'}>
                  {session.discoverable ? 'siaran LAN aktif' : 'siaran LAN mati'}
                </Tag>
              </div>
            </div>

            <Alert tone="warning" title="Lalu lintas tidak terenkripsi">
              WebDAV berjalan tanpa TLS. Siapa pun yang bisa menyadap jaringan ini dapat membaca token
              dan isi file. Pakai hanya di LAN yang Anda percaya.
            </Alert>
          </>
        ) : (
          <>
            <Field
              label="Folder yang dibagikan"
              htmlFor="share-folder"
              hint="Folder ini dibaca PC lain lewat LAN. Tidak ada data yang naik ke internet."
              error={folderError ?? undefined}
            >
              <div className="path-row">
                <div className="path-display" data-empty={folder.trim().length === 0}>
                  <span>{folder.trim().length > 0 ? folder : 'Belum dipilih'}</span>
                </div>
                <Button icon={<FolderIcon size={14} />} onClick={pickFolder} disabled={busy !== null}>
                  {busy === 'pick' ? 'Membuka...' : 'Pilih folder'}
                </Button>
              </div>
            </Field>

            <div className="field-row">
              <Field label="Port" htmlFor="share-port" hint="Samakan di kedua PC." error={portError ?? undefined}>
                <input
                  id="share-port"
                  className="input input--data"
                  inputMode="numeric"
                  value={port}
                  onChange={(event) => setPort(event.target.value.replace(/[^0-9]/g, '').slice(0, 5))}
                  aria-invalid={portError !== null}
                />
              </Field>
              <Field label="Alamat PC ini" htmlFor="share-address" hint="Dipakai PC tujuan untuk menyambung.">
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
              checked={readOnly}
              onChange={setReadOnly}
              disabled={busy !== null}
            />

            <Switch
              label="Umumkan share ke LAN"
              description="Kalau dimatikan, PC tujuan harus memakai alamat manual dan kode pairing. Tidak ada beacon yang disiarkan."
              checked={discoverable}
              onChange={setDiscoverable}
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
                value={allowedIps}
                placeholder="192.168.1.24, 192.168.1.31"
                onChange={(event) => setAllowedIps(event.target.value)}
              />
            </Field>

            <Alert tone="warning" title="Sebelum mulai">
              Izinkan port ini di Windows Firewall untuk jaringan privat, atau PC tujuan tidak akan bisa
              menyambung.
            </Alert>
          </>
        )}
      </Panel>

      {confirmStop ? (
        <div className="dialog-backdrop" role="presentation" onClick={() => setConfirmStop(false)}>
          <div
            className="dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="stop-share-title"
            onClick={(event) => event.stopPropagation()}
          >
            <h3 className="dialog-title" id="stop-share-title">
              Hentikan sesi bagikan?
            </h3>
            <p className="dialog-text">
              Drive yang sudah terpasang di PC lain akan berhenti bisa dibuka sampai sesi dimulai lagi.
            </p>
            <div className="dialog-actions">
              <Button autoFocus onClick={() => setConfirmStop(false)}>
                Batal
              </Button>
              <Button variant="danger" onClick={stop} disabled={busy !== null}>
                {busy === 'stop' ? 'Menghentikan...' : 'Ya, hentikan'}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  )
}
