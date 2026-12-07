import { useEffect, useState } from 'react'
import {
  DEFAULT_DRIVE,
  DEFAULT_PORT,
  DRIVE_LETTERS,
  buildUnc,
  isValidHost,
  isValidPort,
  isValidToken,
  parseShareUrl,
} from '../lib/format'
import type { Bridge, MountRecord, Peer, PlatformInfo } from '../lib/types'
import { Button } from './Button'
import { Field } from './Field'
import { DriveIcon, LinkIcon, RefreshIcon, ServerIcon } from './icons'
import { Panel } from './Panel'
import { PairCodeInput } from './PairCodeInput'
import { Select } from './Select'
import { Alert, EmptyState, StatusDot, Tag } from './Status'

export interface MountPanelProps {
  bridge: Bridge
  platform: PlatformInfo | null
  peers: Peer[]
  onPlatformRefresh: () => Promise<void> | void
}

interface MountError {
  code: string
  message: string
}

function firstFreeDrive(records: MountRecord[]): string {
  const used = new Set(records.map((record) => record.drive))
  const start = DRIVE_LETTERS.indexOf(DEFAULT_DRIVE)
  const ordered = [...DRIVE_LETTERS.slice(start), ...DRIVE_LETTERS.slice(0, start)]
  return ordered.find((letter) => !used.has(letter)) ?? DEFAULT_DRIVE
}

export function MountPanel({ bridge, platform, peers, onPlatformRefresh }: MountPanelProps) {
  const [drive, setDrive] = useState(DEFAULT_DRIVE)
  const [host, setHost] = useState('')
  const [port, setPort] = useState(String(DEFAULT_PORT))
  const [token, setToken] = useState('')
  const [address, setAddress] = useState('')
  const [mounts, setMounts] = useState<MountRecord[]>([])
  const [busy, setBusy] = useState<
    'mount' | 'unmount' | 'enable' | 'address' | 'refresh' | 'stop' | 'restart' | 'pair' | null
  >(null)
  const [error, setError] = useState<MountError | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [confirmStopService, setConfirmStopService] = useState(false)
  const [pairTarget, setPairTarget] = useState<Peer | null>(null)
  const [pairCode, setPairCode] = useState('')
  const [pairError, setPairError] = useState<string | null>(null)

  const portError = port.trim().length === 0 || !isValidPort(Number(port)) ? 'Port 1024 sampai 65535.' : null
  const hostError = host.trim().length === 0 ? 'Isi alamat PC yang membagikan.' : isValidHost(host.trim()) ? null : 'Alamat hanya huruf, angka, titik, dan strip.'
  const tokenError = token.trim().length === 0 ? 'Token dari PC yang membagikan.' : isValidToken(token.trim()) ? null : 'Token 6 sampai 40 huruf kecil atau angka.'
  const driveError = mounts.some((record) => record.drive === drive)
    ? `Drive ${drive}: sudah terpasang. Pilih huruf lain.`
    : null
  const formValid = portError === null && hostError === null && tokenError === null && driveError === null

  const refreshMounts = async () => {
    try {
      const next = await bridge.listMounts()
      setMounts(next)
      setDrive((current) => {
        if (!next.some((record) => record.drive === current)) return current
        return firstFreeDrive(next)
      })
    } catch {
      setMounts([])
    }
  }

  useEffect(() => {
    void refreshMounts()
    const offMounts = bridge.onMountsChanged(() => {
      void refreshMounts()
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
    return offMounts
  }, [bridge])

  useEffect(() => {
    if (!confirmStopService && !pairTarget) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (pairTarget) setPairTarget(null)
      else setConfirmStopService(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [confirmStopService, pairTarget])

  const webClientReady = platform?.webClientRunning ?? false
  const startType = platform?.webClientStartType ?? 'unknown'
  const startLabel =
    startType === 'automatic'
      ? 'otomatis'
      : startType === 'manual'
        ? 'manual'
        : startType === 'disabled'
          ? 'dimatikan oleh kebijakan'
          : 'tidak diketahui'
  const webClientDisabled = startType === 'disabled'
  const webClientNeedsAuto = webClientReady && startType !== 'automatic' && !webClientDisabled
  const enableLabel = webClientReady ? 'Jadikan otomatis' : 'Aktifkan layanan'

  const applyAddress = async () => {
    setBusy('address')
    setError(null)
    const parsed = parseShareUrl(address)
    if (!parsed) {
      setError({ code: 'ADDRESS', message: 'Alamat tidak dikenali. Contoh: \\\\192.168.1.10@8020\\token' })
    } else {
      setHost(parsed.host)
      setPort(String(parsed.port))
      setToken(parsed.token)
      setNotice(`Kolom terisi dari alamat ${parsed.host}:${parsed.port}.`)
      setAddress('')
    }
    setBusy(null)
  }

  const usePeer = (peer: Peer) => {
    setNotice(null)
    setError(null)
    if (!peer.token) {
      setPairTarget(peer)
      setPairCode('')
      setPairError(null)
      return
    }
    setHost(peer.host)
    setPort(String(peer.port))
    setToken(peer.token)
    setNotice(`Kolom terisi dari ${peer.name}.`)
  }

  const submitPairing = async () => {
    if (!pairTarget) return
    const code = pairCode.trim()
    if (!/^\d{6}$/.test(code)) {
      setPairError('Kode pairing harus 6 angka.')
      return
    }
    setBusy('pair')
    setPairError(null)
    try {
      const token = await bridge.pairPeer(pairTarget.host, pairTarget.port, code)
      setHost(pairTarget.host)
      setPort(String(pairTarget.port))
      setToken(token)
      setNotice(`Kode dari ${pairTarget.name} diterima. Token sudah terisi, tekan Pasang drive.`)
      setPairTarget(null)
      setPairCode('')
    } catch (cause) {
      setPairError(cause instanceof Error ? cause.message : 'Pairing gagal.')
    } finally {
      setBusy(null)
    }
  }

  const mountedFor = (peer: Peer) =>
    mounts.find((record) => record.unc.startsWith(`\\\\${peer.host}@${peer.port}\\`)) ?? null

  const mount = async () => {
    if (!formValid) return
    setBusy('mount')
    setError(null)
    setNotice(null)
    try {
      const result = await bridge.mountDrive({ drive, host: host.trim(), port: Number(port), token: token.trim() })
      if (result.ok) {
        setNotice(result.message)
        await refreshMounts()
      } else {
        setError({ code: result.code, message: result.message })
      }
    } catch (cause) {
      setError({ code: 'IPC', message: cause instanceof Error ? cause.message : 'Pemasangan gagal.' })
    } finally {
      setBusy(null)
    }
  }

  const unmount = async (target: string) => {
    setBusy('unmount')
    setError(null)
    try {
      const result = await bridge.unmountDrive(target)
      if (result.ok) setNotice(result.message)
      else setError({ code: result.code, message: result.message })
      await refreshMounts()
    } catch (cause) {
      setError({ code: 'IPC', message: cause instanceof Error ? cause.message : 'Pelepasan gagal.' })
    } finally {
      setBusy(null)
    }
  }

  const enableWebClient = async () => {
    setBusy('enable')
    setError(null)
    try {
      const result = await bridge.enableWebClient()
      if (result.ok) {
        setNotice(result.message)
        onPlatformRefresh()
      } else {
        setError({ code: result.code, message: result.message })
      }
    } catch (cause) {
      setError({ code: 'IPC', message: cause instanceof Error ? cause.message : 'Layanan gagal dinyalakan.' })
    } finally {
      setBusy(null)
    }
  }

  const refreshService = async () => {
    setBusy('refresh')
    setError(null)
    try {
      await onPlatformRefresh()
      await refreshMounts()
      setNotice('Status layanan diperiksa ulang.')
    } catch {
      setError({ code: 'REFRESH', message: 'Status layanan tidak bisa dibaca.' })
    } finally {
      setBusy(null)
    }
  }

  const controlService = async (action: 'stop' | 'restart') => {
    setBusy(action)
    setError(null)
    setNotice(null)
    try {
      const result = await bridge.controlWebClient(action)
      if (result.ok) {
        setNotice(result.message)
        await onPlatformRefresh()
        await refreshMounts()
      } else {
        setError({ code: result.code, message: result.message })
      }
    } catch (cause) {
      setError({
        code: 'IPC',
        message: cause instanceof Error ? cause.message : 'Aksi layanan gagal.',
      })
    } finally {
      setBusy(null)
      setConfirmStopService(false)
    }
  }

  const open = async (target: string) => {
    try {
      await bridge.openPath(`${target}:\\`)
    } catch (cause) {
      setError({ code: 'OPEN', message: cause instanceof Error ? cause.message : 'Drive tidak bisa dibuka.' })
    }
  }

  return (
    <>
      <Panel
      title="Pasang sebagai drive"
      meta={mounts.length > 0 ? `${mounts.length} drive aktif` : 'belum ada drive'}
      icon={<DriveIcon size={14} />}
      footer={
        <>
          <Button
            variant="primary"
            icon={<LinkIcon size={14} />}
            onClick={mount}
            disabled={!formValid || busy !== null}
          >
            {busy === 'mount' ? 'Memasang...' : 'Pasang drive'}
          </Button>
          <span className="spacer" />
          <Tag tone="neutral">{buildUnc(host.trim() || 'host', Number(port) || 0, token.trim() || 'token')}</Tag>
        </>
      }
    >
      {error ? (
        <Alert
          tone="danger"
          title="Gagal memasang"
          actions={
            <>
              {error.code === 'WEBCLIENT_STOPPED' || error.code === 'WEBCLIENT_MANUAL' ? (
                <Button
                  size="sm"
                  icon={<ServerIcon size={13} />}
                  onClick={enableWebClient}
                  disabled={busy !== null}
                >
                  {enableLabel}
                </Button>
              ) : null}
              <Button size="sm" variant="ghost" onClick={() => setError(null)}>
                Tutup
              </Button>
            </>
          }
        >
          {error.message}
        </Alert>
      ) : null}

      {notice ? (
        <Alert tone="success" title="Selesai">
          {notice}
        </Alert>
      ) : null}

      {webClientDisabled ? (
        <Alert tone="warning" title="Layanan WebDAV dimatikan oleh kebijakan">
          Status WebClient Disabled, biasanya diatur admin atau Group Policy kantor. Aplikasi tidak bisa
          menyalakannya. Minta admin mengubah startup layanan menjadi otomatis.
        </Alert>
      ) : !webClientReady ? (
        <Alert
          tone="warning"
          title="Layanan WebDAV Windows belum jalan"
          actions={
            <Button
                  size="sm"
                  icon={<ServerIcon size={13} />}
                  onClick={enableWebClient}
                  disabled={busy !== null}
                >
              {busy === 'enable' ? 'Menyiapkan...' : enableLabel}
            </Button>
          }
        >
          Startup layanan sekarang {startLabel}. Sekali saja per PC, Windows akan meminta izin admin,
          lalu layanan disetel otomatis.
        </Alert>
      ) : webClientNeedsAuto ? (
        <Alert
          tone="warning"
          title="Layanan berjalan, tapi tidak otomatis"
          actions={
            <Button
                  size="sm"
                  icon={<ServerIcon size={13} />}
                  onClick={enableWebClient}
                  disabled={busy !== null}
                >
              {busy === 'enable' ? 'Menyiapkan...' : enableLabel}
            </Button>
          }
        >
          Setelah PC dinyalakan ulang, layanan berhenti dan drive tidak bisa dipasang. Jadikan otomatis
          sekali saja lewat satu izin admin.
        </Alert>
      ) : null}

      <div className="section">
        <div className="row-wrap">
          <StatusDot tone={webClientReady ? 'live' : 'off'} />
          <span className="section-label">Layanan WebDAV Windows</span>
          <Tag tone={webClientReady ? 'success' : 'neutral'}>
            {webClientReady ? 'berjalan' : 'berhenti'}
          </Tag>
          <Tag tone="neutral">startup {startLabel}</Tag>
        </div>
        <div className="actions-row">
          <Button size="sm" variant="quiet" icon={<RefreshIcon size={13} />} onClick={refreshService} disabled={busy !== null}>
            {busy === 'refresh' ? 'Memeriksa...' : 'Periksa ulang'}
          </Button>
          {webClientReady && !webClientDisabled ? (
            <>
              <Button
                size="sm"
                variant="quiet"
                onClick={() => void controlService('restart')}
                disabled={busy !== null}
              >
                {busy === 'restart' ? 'Memulai ulang...' : 'Mulai ulang'}
              </Button>
              <Button
                size="sm"
                variant="danger"
                onClick={() => setConfirmStopService(true)}
                disabled={busy !== null}
              >
                Hentikan
              </Button>
            </>
          ) : null}
        </div>
        <p className="field-hint hint-block">
          Menghentikan layanan memutus semua drive jaringan yang sedang dipakai di PC ini.
        </p>
      </div>

      <div className="section">
        <span className="section-label">Share yang terdeteksi di LAN</span>
        <div className="peer-list">
          {peers.length === 0 ? (
            <EmptyState
              title="Belum ada share terdeteksi"
              hint="Pastikan PC lain sudah menekan Mulai bagikan dan kedua PC ada di jaringan yang sama."
            />
          ) : (
            peers.map((peer) => {
              const mounted = mountedFor(peer)
              return (
                <div className="peer" key={peer.id}>
                  <span className="drive-tab" aria-hidden="true">
                    {mounted ? mounted.drive : '?'}
                  </span>
                  <div className="peer-body">
                    <div className="peer-name">
                      {peer.name}
                      {peer.readOnly ? <Tag tone="warning">hanya baca</Tag> : null}
                    </div>
                    <div className="peer-meta">
                      {peer.host}:{peer.port} / {peer.folderName}
                    </div>
                  </div>
                  <div className="peer-actions">
                    {mounted ? (
                      <>
                        <Button size="sm" variant="quiet" onClick={() => void open(mounted.drive)}>
                          Buka
                        </Button>
                        <Button size="sm" variant="danger" onClick={() => void unmount(mounted.drive)} disabled={busy !== null}>
                          Lepas
                        </Button>
                      </>
                    ) : (
                      <Button size="sm" variant="quiet" onClick={() => usePeer(peer)}>
                        Pakai
                      </Button>
                    )}
                  </div>
                </div>
              )
            })
          )}
        </div>
      </div>

      <div>
        <Field label="Tempel alamat lengkap" htmlFor="mount-address" hint="Contoh: \\\\192.168.1.24@8020\\demotoken1">
          <div className="input-group">
            <input
              id="mount-address"
              className="input input--data"
              value={address}
              placeholder="\\\\host@port\\token"
              onChange={(event) => setAddress(event.target.value)}
            />
            <Button variant="quiet" onClick={applyAddress} disabled={address.trim().length === 0 || busy !== null}>
              {busy === 'address' ? 'Mengisi...' : 'Isi kolom'}
            </Button>
          </div>
        </Field>
      </div>

      <div className="field-row--3">
        <Field label="Drive" htmlFor="mount-drive" error={driveError ?? undefined}>
          <Select
            id="mount-drive"
            value={drive}
            onChange={setDrive}
            ariaLabel="Huruf drive"
            options={DRIVE_LETTERS.map((letter) => ({ value: letter, label: `${letter}:` }))}
          />
        </Field>
        <Field label="PC yang membagikan" htmlFor="mount-host" error={hostError ?? undefined}>
          <input
            id="mount-host"
            className="input input--data"
            value={host}
            placeholder="192.168.1.24"
            onChange={(event) => setHost(event.target.value)}
            aria-invalid={hostError !== null}
          />
        </Field>
        <Field label="Port" htmlFor="mount-port" error={portError ?? undefined}>
          <input
            id="mount-port"
            className="input input--data"
            inputMode="numeric"
            value={port}
            onChange={(event) => setPort(event.target.value.replace(/[^0-9]/g, '').slice(0, 5))}
            aria-invalid={portError !== null}
          />
        </Field>
      </div>

      <Field label="Token sesi" htmlFor="mount-token" error={tokenError ?? undefined} hint="Ada di panel Bagikan pada PC sumber.">
        <input
          id="mount-token"
          className="input input--data"
          value={token}
          placeholder="token dari PC sumber"
          onChange={(event) => setToken(event.target.value.trim().toLowerCase())}
          aria-invalid={tokenError !== null}
        />
      </Field>

      {mounts.length > 0 ? (
        <div className="section">
          <span className="section-label">Drive terpasang di PC ini</span>
          <div className="peer-list">
            {mounts.map((record) => (
              <div className="peer" key={record.drive}>
                <span className="drive-tab drive-tab--accent">{record.drive}:</span>
                <div className="peer-body">
                  <div className="peer-name">Drive {record.drive}:</div>
                  <div className="peer-meta">{record.unc}</div>
                </div>
                <div className="peer-actions">
                  <Button size="sm" variant="quiet" onClick={() => void open(record.drive)}>
                    Buka
                  </Button>
                  <Button size="sm" variant="danger" onClick={() => void unmount(record.drive)} disabled={busy !== null}>
                    Lepas
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </Panel>

      {confirmStopService ? (
        <div className="dialog-backdrop" role="presentation" onClick={() => setConfirmStopService(false)}>
          <div
            className="dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="stop-service-title"
            onClick={(event) => event.stopPropagation()}
          >
            <h3 className="dialog-title" id="stop-service-title">
              Hentikan layanan WebDAV?
            </h3>
            <p className="dialog-text">
              Semua drive jaringan yang terpasang lewat r-drive akan terputus sampai layanan dinyalakan
              lagi.
            </p>
            <div className="dialog-actions">
              <Button autoFocus onClick={() => setConfirmStopService(false)}>
                Batal
              </Button>
              <Button variant="danger" onClick={() => void controlService('stop')} disabled={busy !== null}>
                {busy === 'stop' ? 'Menghentikan...' : 'Ya, hentikan'}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
      {pairTarget ? (
        <div className="dialog-backdrop" role="presentation" onClick={() => setPairTarget(null)}>
          <div
            className="dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pair-title"
            onClick={(event) => event.stopPropagation()}
          >
            <h3 className="dialog-title" id="pair-title">
              Kode pairing dari {pairTarget.name}
            </h3>
            <p className="dialog-text">
              Kode 6 angka tampil di panel Bagikan pada PC sumber. Kode berganti setiap sesi baru.
            </p>
            {pairError ? (
              <p className="field-error" role="alert">
                {pairError}
              </p>
            ) : null}
            <PairCodeInput
              value={pairCode}
              onChange={setPairCode}
              onSubmit={() => void submitPairing()}
              disabled={busy !== null}
              autoFocus
            />
            <div className="dialog-actions">
              <Button onClick={() => setPairTarget(null)}>Batal</Button>
              <Button
                variant="primary"
                onClick={() => void submitPairing()}
                disabled={busy !== null || pairCode.length !== 6}
              >
                {busy === 'pair' ? 'Menghubungkan...' : 'Hubungkan'}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  )
}
