import { useQuery } from '@tanstack/react-query'
import { Camera, CirclePlay, FileVideo, SquareDashedMousePointer, Square, VideoOff } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Button, Segmented, SimulatedTag, Switch } from '@/components/ui'
import { site } from '@/config/site'
import { STATUS } from '@/config/status'
import { vision, type CaptureRequest, type PrivacyMode } from '@/services/liveSource'
import { useNow } from '@/hooks/useNow'
import { formatAgo } from '@/lib/time'
import { PageHeader } from '@/pages/PageHeader'
import { useParkingStore } from '@/stores/parkingStore'
import { reportError, useUiStore } from '@/stores/uiStore'
import type { Calibration } from '@/types/domain'
import { loadCalibration } from './calibrationStorage'
import { VirtualFeed } from './VirtualFeed'

const FIELD = 'h-10 w-full rounded-xl tile px-3 text-sm'

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-[13px] font-medium">{label}</span>
      {children}
    </label>
  )
}

/** Poligonos calibrados sobre la imagen, con el estado actual de cada espacio. */
function PolygonOverlay({ calibration }: { calibration: Calibration }) {
  const spots = useParkingStore((state) => state.spots)
  return (
    <svg viewBox="0 0 1 1" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 size-full">
      {calibration.spots.map(({ spotId, polygon }) => {
        const status = spots[spotId]?.status ?? 'UNKNOWN'
        const color = STATUS[status].scene
        return <polygon key={spotId} points={polygon.map((p) => p.join(',')).join(' ')} fill={color} fillOpacity={status === 'AVAILABLE' ? 0.3 : 0.1} stroke={color} strokeWidth="2" strokeDasharray={status === 'UNKNOWN' ? '6 5' : undefined} vectorEffect="non-scaling-stroke" />
      })}
    </svg>
  )
}

function DemoCamera({ cameraId }: { cameraId: string }) {
  const [overlay, setOverlay] = useState(true)
  const offline = useParkingStore((state) => state.connection === 'disconnected')
  const setCalibrating = useUiStore((state) => state.setCalibrating)
  const { data: calibration } = useQuery({ queryKey: ['calibration', 'demo', cameraId], queryFn: () => loadCalibration('demo', cameraId), staleTime: 0 })
  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
      <div className="relative aspect-video overflow-hidden rounded-card bg-[#2a2a30]">
        {offline ? (
          <div className="grid size-full place-items-center text-center text-white">
            <div>
              <VideoOff size={28} className="mx-auto mb-3" aria-hidden />
              <p className="font-medium">Señal perdida (simulado)</p>
              <p className="mt-1 text-[13px] text-white/70">Los espacios quedan por verificar hasta reconectar.</p>
            </div>
          </div>
        ) : (
          <>
            <VirtualFeed cameraId={cameraId} />
            {overlay && calibration && <PolygonOverlay calibration={calibration} />}
            <span className="absolute top-3 left-3 rounded-full bg-white px-2.5 py-1 text-xs font-medium text-primary-dark">Vista simulada</span>
          </>
        )}
      </div>
      <div className="flex flex-col gap-4">
        <p className="text-[13px] text-muted">
          Esta imagen se genera con el modelo 3D desde la posición prevista de la cámara. No es video real ni usa inteligencia artificial.
        </p>
        <div className="flex items-center justify-between">
          <span className="text-[13px] font-medium">Mostrar espacios</span>
          <Switch label="Mostrar espacios" checked={overlay} onChange={setOverlay} />
        </div>
        <Button onClick={() => setCalibrating(true)}><SquareDashedMousePointer size={16} aria-hidden /> Practicar calibración</Button>
        <p className="border-t border-line pt-4 text-[13px] text-muted">
          Para conectar una webcam, cambia a <strong className="font-medium text-ink">En vivo</strong> e inicia los servicios locales con{' '}
          <code className="rounded bg-black/[0.06] px-1.5 py-0.5 text-xs text-ink">infrastructure\dev-all.ps1</code>.
        </p>
      </div>
    </div>
  )
}

type SourceKind = 'camera' | 'file'
const RESOLUTIONS = ['1920x1080', '1280x720', '640x480']

function LiveCamera({ cameraId }: { cameraId: string }) {
  const status = useParkingStore((state) => state.vision)
  const setCalibrating = useUiStore((state) => state.setCalibrating)
  const now = useNow()
  const [kind, setKind] = useState<SourceKind>('camera')
  const [index, setIndex] = useState('0')
  const [resolution, setResolution] = useState(RESOLUTIONS[1]!)
  const [fps, setFps] = useState('15')
  const [upload, setUpload] = useState<{ fileId: string; kind: 'video' | 'image'; name: string } | null>(null)
  const [overlay, setOverlay] = useState(true)
  const [privacy, setPrivacy] = useState<PrivacyMode>('masks')
  const [busy, setBusy] = useState<string | null>(null)
  const [streamKey, setStreamKey] = useState(1)
  const fileInput = useRef<HTMLInputElement>(null)

  const health = useQuery({ queryKey: ['vision-health'], queryFn: vision.health, refetchInterval: 5000, retry: false })
  const online = health.isSuccess
  const cameras = useQuery({ queryKey: ['vision-cameras'], queryFn: vision.cameras, enabled: online, retry: false })
  const local = useQuery({ queryKey: ['vision-status'], queryFn: vision.status, enabled: online, refetchInterval: 2000, retry: false })
  const current = local.data ?? status
  const running = online && current.running && current.cameraId === cameraId

  const run = useCallback(async (label: string, task: () => Promise<unknown>) => {
    setBusy(label)
    try {
      await task()
      await local.refetch()
      setStreamKey((key) => key + 1)
    } catch (error) {
      reportError(error)
    } finally {
      setBusy(null)
    }
  }, [local])

  const start = () => {
    const [width, height] = resolution.split('x').map(Number)
    let source: CaptureRequest['source']
    if (kind === 'camera') source = { kind: 'camera', index: Number(index) }
    else if (upload) source = { kind: upload.kind, fileId: upload.fileId }
    else return reportError(new Error('Elige primero un video o una imagen de prueba.'))
    void run('start', () => vision.start({ cameraId, source, width, height, fps: Number(fps), loop: true }))
  }

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
      <div className="flex flex-col gap-3">
        <div className="relative aspect-video overflow-hidden rounded-card bg-[#2a2a30]">
          {running ? (
            <img key={streamKey} src={vision.streamUrl(overlay, privacy, streamKey)} alt="Transmisión local de la cámara" className="size-full object-contain" />
          ) : (
            <div className="grid size-full place-items-center p-6 text-center text-white">
              <div>
                <VideoOff size={28} className="mx-auto mb-3" aria-hidden />
                <p className="font-medium">{online ? 'No hay captura activa' : 'El servicio de visión no responde'}</p>
                <p className="mt-1 max-w-sm text-[13px] text-white/70">
                  {online ? 'Elige una fuente e inicia la captura. El video se procesa en este equipo.' : 'Inícialo con infrastructure\\dev-vision.ps1 y vuelve a esta pantalla.'}
                </p>
              </div>
            </div>
          )}
        </div>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-[13px] sm:grid-cols-4">
          {[
            ['Procesador', current.device === 'cuda' ? 'GPU (CUDA)' : current.device === 'cpu' ? 'CPU' : 'Sin datos'],
            ['Modelo', current.model ?? health.data?.detector.model ?? 'Sin datos'],
            ['Análisis', current.fpsInference ? `${current.fpsInference.toFixed(1)} por segundo` : 'Detenido'],
            ['Último fotograma', current.lastFrameAt ? formatAgo(current.lastFrameAt, now) : 'Ninguno'],
          ].map(([term, value]) => (
            <div key={term}>
              <dt className="text-muted">{term}</dt>
              <dd className="tabular truncate font-medium">{value}</dd>
            </div>
          ))}
        </dl>
        {(current.error || health.data?.detector.error) && <p className="rounded-xl bg-[#fdf4e4] p-3 text-[13px] text-[#7a4d0c]">{current.error ?? health.data?.detector.error}</p>}
      </div>

      <form className="flex flex-col gap-4" onSubmit={(event) => { event.preventDefault(); start() }}>
        <Segmented label="Fuente" value={kind} onChange={setKind} options={[{ value: 'camera', label: 'Webcam', icon: <Camera size={14} /> }, { value: 'file', label: 'Archivo', icon: <FileVideo size={14} /> }]} />
        {kind === 'camera' ? (
          <Field label="Cámara">
            <select value={index} onChange={(event) => setIndex(event.target.value)} disabled={!online} className={FIELD}>
              {(cameras.data ?? []).map((camera) => <option key={camera.index} value={camera.index}>{camera.name}</option>)}
              {(cameras.data ?? []).length === 0 && <option value="0">Índice 0</option>}
            </select>
          </Field>
        ) : (
          <div>
            <Button className="w-full" disabled={!online || busy !== null} onClick={() => fileInput.current?.click()}>
              {busy === 'upload' ? 'Cargando' : (upload?.name ?? 'Elegir video o imagen')}
            </Button>
            <input
              ref={fileInput}
              type="file"
              accept="video/*,image/jpeg,image/png,image/webp"
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0]
                event.target.value = ''
                if (file) void run('upload', async () => setUpload(await vision.upload(file)))
              }}
            />
            <p className="mt-1.5 text-xs text-muted">Se copia al servicio local y se borra al detener la captura.</p>
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Resolución">
            <select value={resolution} onChange={(event) => setResolution(event.target.value)} className={FIELD}>
              {RESOLUTIONS.map((value) => <option key={value} value={value}>{value.replace('x', ' × ')}</option>)}
            </select>
          </Field>
          <Field label="FPS">
            <select value={fps} onChange={(event) => setFps(event.target.value)} className={FIELD}>
              {['5', '10', '15', '24', '30'].map((value) => <option key={value}>{value}</option>)}
            </select>
          </Field>
        </div>
        {running ? (
          <Button variant="danger" disabled={busy !== null} onClick={() => void run('stop', vision.stop)}><Square size={14} fill="currentColor" aria-hidden /> Detener captura</Button>
        ) : (
          <Button type="submit" variant="primary" disabled={!online || busy !== null}><CirclePlay size={16} aria-hidden /> {busy === 'start' ? 'Iniciando' : 'Iniciar captura'}</Button>
        )}
        <div className="flex flex-col gap-3 border-t border-line pt-4">
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-medium">Mostrar detecciones</span>
            <Switch label="Mostrar detecciones" checked={overlay} onChange={setOverlay} />
          </div>
          <Field label="Privacidad de la imagen">
            <select value={privacy} onChange={(event) => setPrivacy(event.target.value as PrivacyMode)} className={FIELD}>
              <option value="masks">Máscaras manuales</option>
              <option value="auto">Máscaras y difuminado automático</option>
              <option value="off">Sin protección</option>
            </select>
          </Field>
          <p className="text-xs text-muted">El difuminado automático puede fallar. Para publicar, usa máscaras manuales o graba solo el modelo 3D.</p>
          <Button onClick={() => setCalibrating(true)}><SquareDashedMousePointer size={16} aria-hidden /> Calibrar espacios</Button>
        </div>
      </form>
    </div>
  )
}

export function CamerasPage() {
  const mode = useParkingStore((state) => state.mode)
  const requested = useUiStore((state) => state.cameraId)
  const [cameraId, setCameraId] = useState(requested ?? site.cameras[0]!.id)
  useEffect(() => {
    if (requested) setCameraId(requested)
  }, [requested])
  return (
    <div className="p-7 max-md:p-4">
      <PageHeader title="Cámaras" description="Todo el video se procesa en este equipo. No se guardan grabaciones.">
        {mode === 'demo' && <SimulatedTag />}
        <Segmented label="Cámara" value={cameraId} onChange={(id) => { setCameraId(id); useUiStore.setState({ cameraId: id }) }} options={site.cameras.map((camera) => ({ value: camera.id, label: camera.name }))} />
      </PageHeader>
      {mode === 'demo' ? <DemoCamera key={cameraId} cameraId={cameraId} /> : <LiveCamera key={cameraId} cameraId={cameraId} />}
    </div>
  )
}
