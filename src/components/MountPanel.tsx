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
import { Panel } from './Panel'
import { Alert, EmptyState, Tag } from './Status'

export interface MountPanelProps {
  bridge: Bridge
  platform: PlatformInfo | null
  peers: Peer[]
  onPlatformRefresh: () => void
}

interface MountError {
  code: string
  message: string
}

export function MountPanel({ bridge, platform, peers, onPlatformRefresh }: MountPanelProps) {
  const [drive, setDrive] = useState(DEFAULT_DRIVE)
  const [host, setHost] = useState('')
  const [port, setPort] = useState(String(DEFAULT_PORT))
  const [token, setToken] = useState('')
  const [address, setAddress] = useState('')
  const [mounts, setMounts] = useState<MountRecord[]>([])
  const [busy, setBusy] = useState<'mount' | 'unmount' | 'enable' | 'address' | null>(null)
  const [error, setError] = useState<MountError | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const portError = port.trim().length === 0 || !isValidPort(Number(port)) ? 'Port 1024 sampai 65535.' : null
  const hostError = host.trim().length === 0 ? 'Isi alamat PC yang membagikan.' : isValidHost(host.trim()) ? null : 'Alamat hanya huruf, angka, titik, dan strip.'
  const tokenError = token.trim().length === 0 ? 'Token dari PC yang membagikan.' : isValidToken(token.trim()) ? null : 'Token 6 sampai 40 huruf kecil atau angka.'
  const formValid = portError === null && hostError === null && tokenError === null

  const refreshMounts = async () => {
    try {
      setMounts(await bridge.listMounts())
    } catch {
      setMounts([])
    }
  }

  useEffect(() => {
    void refreshMounts()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bridge])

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
    setHost(peer.host)
    setPort(String(peer.port))
    setToken(peer.token)
    setNotice(`Kolom terisi dari ${peer.name}.`)
    setError(null)
  }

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

  const open = async (target: string) => {
    try {
      await bridge.openPath(`${target}:\\`)
    } catch (cause) {
      setError({ code: 'OPEN', message: cause instanceof Error ? cause.message : 'Drive tidak bisa dibuka.' })
    }
  }

  return (
    <Panel
      title="Pasang sebagai drive"
      meta={mounts.length > 0 ? `${mounts.length} drive aktif` : 'belum ada drive'}
      footer={
        <>
          <Button variant="primary" onClick={mount} disabled={!formValid || busy !== null}>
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
                <Button size="sm" onClick={enableWebClient} disabled={busy !== null}>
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
            <Button size="sm" onClick={enableWebClient} disabled={busy !== null}>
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
            <Button size="sm" onClick={enableWebClient} disabled={busy !== null}>
              {busy === 'enable' ? 'Menyiapkan...' : enableLabel}
            </Button>
          }
        >
          Setelah PC dinyalakan ulang, layanan berhenti dan drive tidak bisa dipasang. Jadikan otomatis
          sekali saja lewat satu izin admin.
        </Alert>
      ) : null}

      <div>
        <span className="field-label">Share yang terdeteksi di LAN</span>
        <div className="peer-list" style={{ marginTop: 6 }}>
          {peers.length === 0 ? (
            <EmptyState
              title="Belum ada share terdeteksi"
              hint="Pastikan PC lain sudah menekan Mulai bagikan dan kedua PC ada di jaringan yang sama."
            />
          ) : (
            peers.map((peer) => {
              const mounted = mounts.find((record) => record.unc === peer.unc)
              return (
                <div className="peer" key={peer.id}>
                  <span className="drive-tab" aria-hidden="true">
                    {mounted ? mounted.drive : '?'}
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <div className="peer-name">
                      {peer.name}
                      {peer.readOnly ? (
                        <span style={{ marginLeft: 6 }}>
                          <Tag tone="warning">hanya baca</Tag>
                        </span>
                      ) : null}
                    </div>
                    <div className="peer-meta">
                      {peer.host}:{peer.port} / {peer.folderName}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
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

      <div className="field-row--3" style={{ display: 'grid', gap: 12 }}>
        <Field label="Drive" htmlFor="mount-drive">
          <select id="mount-drive" className="select" value={drive} onChange={(event) => setDrive(event.target.value)}>
            {DRIVE_LETTERS.map((letter) => (
              <option key={letter} value={letter}>
                {letter}:
              </option>
            ))}
          </select>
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
        <div>
          <span className="field-label">Drive terpasang di PC ini</span>
          <div className="peer-list" style={{ marginTop: 6 }}>
            {mounts.map((record) => (
              <div className="peer" key={record.drive}>
                <span className="drive-tab drive-tab--accent">{record.drive}:</span>
                <div style={{ minWidth: 0 }}>
                  <div className="peer-name">Drive {record.drive}:</div>
                  <div className="peer-meta">{record.unc}</div>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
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
  )
}
