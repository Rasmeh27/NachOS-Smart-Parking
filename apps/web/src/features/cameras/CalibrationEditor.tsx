import { ArrowLeft, Check, Download, EyeOff, ImageUp, RefreshCw, ScanSearch, Trash2, Upload } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { Button, cx, IconButton } from '@/components/ui'
import { site } from '@/config/site'
import { director } from '@/scene/cameras/director'
import { TOP } from '@/scene/cameras/shots'
import { vision } from '@/services/liveSource'
import { clamp01, parseCalibration, polygonProblem } from '@/lib/polygon'
import { useParkingStore } from '@/stores/parkingStore'
import { useSelectionStore } from '@/stores/selectionStore'
import { reportError, useUiStore } from '@/stores/uiStore'
import type { Calibration, Detection, Point2 } from '@/types/domain'
import { loadCalibration, projectedCalibration, saveCalibration } from './calibrationStorage'
import { subscribeFeed } from '@/scene/cameras/virtualFeed'

interface Frame {
  url: string
  width: number
  height: number
  source: 'virtual' | 'live' | 'file'
}

type Target = { kind: 'spot'; id: string } | { kind: 'mask'; id: string }

async function captureVirtual(cameraId: string): Promise<Frame> {
  const canvas = document.createElement('canvas')
  canvas.width = 1280
  canvas.height = 720
  const drawn = new Promise<void>((resolve, reject) => {
    canvas.addEventListener('feedframe', () => resolve(), { once: true })
    window.setTimeout(() => reject(new Error('La escena 3D aún se está preparando. Pulsa Capturar de nuevo.')), 6000)
  })
  const release = subscribeFeed(cameraId, canvas)
  try {
    await drawn
  } finally {
    release()
  }
  return { url: canvas.toDataURL('image/jpeg', 0.9), width: 1280, height: 720, source: 'virtual' }
}

async function captureLive(): Promise<Frame> {
  const missing = new Error('No hay imagen de la cámara. Inicia la captura o usa una imagen local.')
  if (!(await vision.status()).running) throw missing
  const response = await fetch(vision.snapshotUrl(Date.now())).catch(() => null)
  if (!response?.ok) throw missing
  return fromBlob(await response.blob(), 'live')
}

async function fromBlob(blob: Blob, source: Frame['source']): Promise<Frame> {
  const url = URL.createObjectURL(blob)
  const image = new Image()
  image.src = url
  try {
    await image.decode()
  } catch {
    URL.revokeObjectURL(url)
    throw new Error('No se pudo leer la imagen. Usa un archivo JPG, PNG o WebP.')
  }
  return { url, width: image.naturalWidth, height: image.naturalHeight, source }
}

const spotIds = new Set(site.spots.map((spot) => spot.id))

export function CalibrationEditor({ cameraId }: { cameraId: string }) {
  const mode = useParkingStore((state) => state.mode)
  const setCalibrating = useUiStore((state) => state.setCalibrating)
  const selectedId = useSelectionStore((state) => state.selectedId)
  const [calibration, setCalibration] = useState<Calibration | null>(null)
  const [frame, setFrame] = useState<Frame | null>(null)
  const [frameError, setFrameError] = useState<string | null>(null)
  const [mask, setMask] = useState<string | null>(null)
  const [detections, setDetections] = useState<Detection[]>([])
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const surface = useRef<SVGSVGElement>(null)
  const imageInput = useRef<HTMLInputElement>(null)
  const jsonInput = useRef<HTMLInputElement>(null)

  const target: Target | null = mask ? { kind: 'mask', id: mask } : selectedId ? { kind: 'spot', id: selectedId } : null

  const refresh = useCallback(async () => {
    setFrameError(null)
    try {
      setFrame(mode === 'demo' ? await captureVirtual(cameraId) : await captureLive())
      setDetections([])
      setFile(null)
    } catch (error) {
      setFrameError(error instanceof Error ? error.message : 'No se pudo capturar la imagen.')
    }
  }, [cameraId, mode])

  useEffect(() => {
    let active = true
    loadCalibration(mode, cameraId)
      .then((loaded) => {
        // Una importacion hecha mientras cargaba tiene prioridad sobre lo guardado
        if (active) setCalibration((current) => (current ? { ...current, version: loaded.version } : loaded))
      })
      .catch((error: unknown) => {
        if (!active) return
        reportError(error)
        setCalibration((current) => current ?? { cameraId, version: 0, updatedAt: null, frame: null, spots: [], privacyMasks: [] })
      })
    void refresh()
    director.fly(TOP)
    const zone = site.zones.find((item) => item.cameraId === cameraId)
    useSelectionStore.setState({ selectedId: site.spots.find((spot) => spot.zoneId === zone?.id)?.id ?? null })
    return () => {
      active = false
      useSelectionStore.setState({ selectedId: null })
    }
  }, [cameraId, mode, refresh])
  useEffect(() => () => {
    if (frame?.url.startsWith('blob:')) URL.revokeObjectURL(frame.url)
  }, [frame])
  // Elegir un espacio en el mapa 3D sale del modo mascara
  useEffect(() => useSelectionStore.subscribe((state, previous) => state.focusToken !== previous.focusToken && setMask(null)), [])

  const points: Point2[] =
    (target?.kind === 'spot'
      ? calibration?.spots.find((item) => item.spotId === target.id)?.polygon
      : calibration?.privacyMasks.find((item) => item.id === target?.id)?.polygon) ?? []

  const setPoints = (next: Point2[]) => {
    if (!calibration || !target) return
    setDirty(true)
    if (target.kind === 'spot') {
      const rest = calibration.spots.filter((item) => item.spotId !== target.id)
      setCalibration({ ...calibration, spots: next.length > 0 ? [...rest, { spotId: target.id, polygon: next }] : rest })
    } else {
      setCalibration({ ...calibration, privacyMasks: calibration.privacyMasks.map((item) => (item.id === target.id ? { ...item, polygon: next } : item)) })
    }
  }

  const locate = (event: { clientX: number; clientY: number }): Point2 => {
    const box = surface.current!.getBoundingClientRect()
    return [clamp01((event.clientX - box.left) / box.width), clamp01((event.clientY - box.top) / box.height)]
  }

  const dragVertex = (index: number) => (event: ReactPointerEvent<SVGElement>) => {
    event.stopPropagation()
    if (event.button !== 0) return
    const element = event.currentTarget
    element.setPointerCapture(event.pointerId)
    let current = points
    const move = (e: PointerEvent) => {
      current = current.map((point, i) => (i === index ? locate(e) : point))
      setPoints(current)
    }
    const up = () => {
      element.removeEventListener('pointermove', move)
      element.removeEventListener('pointerup', up)
    }
    element.addEventListener('pointermove', move)
    element.addEventListener('pointerup', up)
  }

  const nudge = (index: number) => (event: React.KeyboardEvent) => {
    const step = event.shiftKey ? 0.01 : 0.002
    const delta: Record<string, Point2> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
    const change = delta[event.key]
    if (change) {
      event.preventDefault()
      setPoints(points.map((p, i): Point2 => (i === index ? [clamp01(p[0] + change[0]), clamp01(p[1] + change[1])] : p)))
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault()
      setPoints(points.filter((_, i) => i !== index))
    }
  }

  const problems = calibration
    ? [
        ...calibration.spots.map((item) => ({ name: item.spotId, problem: polygonProblem(item.polygon) })),
        ...calibration.privacyMasks.map((item, i) => ({ name: `Máscara ${i + 1}`, problem: polygonProblem(item.polygon) })),
      ].filter((item) => item.problem)
    : []

  const save = async () => {
    if (!calibration || !frame) return
    setSaving(true)
    try {
      const saved = await saveCalibration(mode, { ...calibration, frame: { width: frame.width, height: frame.height } })
      setCalibration(saved)
      setDirty(false)
      useUiStore.getState().toast({ tone: 'success', title: 'Calibración guardada', detail: mode === 'demo' ? 'Solo en este navegador' : `Versión ${saved.version}` })
    } catch (error) {
      reportError(error)
    } finally {
      setSaving(false)
    }
  }

  const exportJson = () => {
    if (!calibration) return
    const url = URL.createObjectURL(new Blob([JSON.stringify(calibration, null, 2)], { type: 'application/json' }))
    const link = Object.assign(document.createElement('a'), { href: url, download: `calibracion-${cameraId}.json` })
    link.click()
    URL.revokeObjectURL(url)
  }

  const importJson = async (picked: File | undefined) => {
    if (!picked) return
    try {
      setCalibration({ ...parseCalibration(await picked.text(), cameraId, spotIds), version: calibration?.version ?? 0 })
      setDirty(true)
    } catch (error) {
      reportError(error)
    }
  }

  const addMask = () => {
    if (!calibration) return
    const id = `mask-${Date.now()}`
    setCalibration({ ...calibration, privacyMasks: [...calibration.privacyMasks, { id, polygon: [] }] })
    setMask(id)
    setDirty(true)
  }

  const analyze = async () => {
    if (!file) return
    try {
      const result = await vision.analyze(file)
      setDetections(result.detections)
      useUiStore.getState().toast({ tone: 'neutral', title: `${result.detections.length} vehículos detectados`, detail: 'La imagen no se guardó' })
    } catch (error) {
      reportError(error)
    }
  }

  const saved = calibration?.frame
  const aspectChanged = saved && frame && calibration.version > 0 && Math.abs(saved.width / saved.height - frame.width / frame.height) > 0.02
  const problem = points.length > 0 ? polygonProblem(points) : null
  const label = target?.kind === 'spot' ? target.id : 'la máscara'

  return (
    <div className="flex h-full flex-col gap-4 p-5 max-md:p-4">
      <header className="flex flex-wrap items-center gap-2">
        <IconButton label="Volver a cámaras" tip={false} onClick={() => setCalibrating(false)}><ArrowLeft size={18} /></IconButton>
        <div className="mr-auto">
          <h1 className="text-lg leading-tight font-semibold">Calibrar {site.cameras.find((camera) => camera.id === cameraId)?.name}</h1>
          <p className="text-[13px] text-muted">Elige un espacio en el mapa y marca su superficie en el suelo.</p>
        </div>
        <Button small onClick={() => jsonInput.current?.click()}><Upload size={14} aria-hidden /> Importar</Button>
        <Button small onClick={exportJson} disabled={!calibration || calibration.spots.length === 0}><Download size={14} aria-hidden /> Exportar</Button>
        <Button small variant="primary" onClick={save} disabled={!dirty || saving || problems.length > 0 || !frame || !calibration}>
          <Check size={14} aria-hidden /> {saving ? 'Guardando' : 'Guardar'}
        </Button>
        <input ref={jsonInput} type="file" accept="application/json,.json" hidden onChange={(event) => { void importJson(event.target.files?.[0]); event.target.value = '' }} />
      </header>

      <div role="group" aria-label="Espacio a calibrar" className="flex flex-wrap gap-1.5">
        {site.spots.map((spot) => {
          const done = calibration?.spots.some((item) => item.spotId === spot.id && !polygonProblem(item.polygon))
          const active = target?.kind === 'spot' && target.id === spot.id
          return (
            <button
              key={spot.id}
              type="button"
              aria-pressed={active}
              onClick={() => { setMask(null); useSelectionStore.setState({ selectedId: spot.id }) }}
              className={cx('tabular flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[13px] font-medium', active ? 'border-primary bg-primary text-white' : 'border-line bg-white')}
            >
              {spot.id}
              {done && <Check size={13} strokeWidth={3} className={active ? 'text-white' : 'text-available'} aria-label="calibrado" />}
            </button>
          )
        })}
        {calibration?.privacyMasks.map((item, i) => (
          <button key={item.id} type="button" aria-pressed={mask === item.id} onClick={() => setMask(item.id)} className={cx('flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[13px] font-medium', mask === item.id ? 'border-ink bg-ink text-white' : 'border-line bg-white')}>
            <EyeOff size={13} aria-hidden /> Máscara {i + 1}
          </button>
        ))}
        <button type="button" onClick={addMask} className="flex h-8 items-center gap-1.5 rounded-lg border border-dashed border-[#cfcfdb] px-2.5 text-[13px] font-medium text-muted hover:text-ink">
          <EyeOff size={13} aria-hidden /> Añadir máscara
        </button>
      </div>

      <div className="relative flex min-h-0 flex-1 items-center justify-center">
        {frame ? (
          <div className="relative max-h-full max-w-full overflow-hidden rounded-card bg-[#2a2a30]" style={{ aspectRatio: `${frame.width} / ${frame.height}`, ...(frame.height > frame.width ? { height: '100%' } : { width: '100%' }) }}>
            <img src={frame.url} alt="Fotograma para calibrar" draggable={false} className="block size-full select-none" />
            <svg
              ref={surface}
              viewBox="0 0 1 1"
              preserveAspectRatio="none"
              className={cx('absolute inset-0 size-full touch-none', target && 'cursor-crosshair')}
              onPointerDown={(event) => target && event.button === 0 && setPoints([...points, locate(event)])}
            >
              {calibration?.spots.filter((item) => !(target?.kind === 'spot' && target.id === item.spotId)).map((item) => (
                <polygon key={item.spotId} points={item.polygon.map((p) => p.join(',')).join(' ')} fill="#fff" fillOpacity="0.1" stroke="#fff" strokeOpacity="0.8" strokeWidth="1.5" vectorEffect="non-scaling-stroke" pointerEvents="none" />
              ))}
              {calibration?.privacyMasks.filter((item) => item.id !== mask).map((item) => (
                <polygon key={item.id} points={item.polygon.map((p) => p.join(',')).join(' ')} fill="#18181b" fillOpacity="0.55" stroke="#18181b" strokeWidth="1.5" vectorEffect="non-scaling-stroke" pointerEvents="none" />
              ))}
              {detections.map((d, i) => (
                <rect key={i} x={d.box[0]} y={d.box[1]} width={d.box[2] - d.box[0]} height={d.box[3] - d.box[1]} fill="none" stroke="#E9A23B" strokeWidth="2" vectorEffect="non-scaling-stroke" pointerEvents="none" />
              ))}
              {points.length > 1 && (
                <polygon points={points.map((p) => p.join(',')).join(' ')} fill={target?.kind === 'mask' ? '#18181b' : '#9639fe'} fillOpacity={target?.kind === 'mask' ? 0.6 : 0.28} stroke={problem ? '#E05252' : target?.kind === 'mask' ? '#fff' : '#b06bff'} strokeWidth="2.5" vectorEffect="non-scaling-stroke" pointerEvents="none" />
              )}
            </svg>
            {/* Los vertices van en HTML para que no se deformen con la relacion de aspecto */}
            {points.map(([x, y], i) => (
              <span
                key={i}
                role="button"
                tabIndex={0}
                aria-label={`Vértice ${i + 1} de ${label}. Flechas para mover, Supr para borrar.`}
                onPointerDown={dragVertex(i) as unknown as React.PointerEventHandler<HTMLSpanElement>}
                onDoubleClick={() => setPoints(points.filter((_, k) => k !== i))}
                onKeyDown={nudge(i)}
                className="absolute grid size-7 -translate-1/2 cursor-grab touch-none place-items-center active:cursor-grabbing"
                style={{ left: `${x * 100}%`, top: `${y * 100}%` }}
              >
                <span className="size-3.5 rounded-full border-[3px] border-primary bg-white shadow" />
              </span>
            ))}
            {calibration?.spots.map((item) => {
              const cx0 = item.polygon.reduce((sum, p) => sum + p[0], 0) / item.polygon.length
              const cy0 = item.polygon.reduce((sum, p) => sum + p[1], 0) / item.polygon.length
              return (
                <span key={item.spotId} className="tabular pointer-events-none absolute -translate-1/2 rounded-md bg-white/90 px-1.5 text-[11px] font-semibold" style={{ left: `${cx0 * 100}%`, top: `${cy0 * 100}%` }}>
                  {item.spotId}
                </span>
              )
            })}
            {frame.source === 'virtual' && <span className="absolute top-3 left-3 rounded-full bg-white px-2.5 py-1 text-xs font-medium text-primary-dark">Imagen simulada</span>}
          </div>
        ) : (
          <div className="grid h-full min-h-60 w-full place-items-center rounded-card border border-dashed border-line bg-white p-6 text-center">
            <p className="max-w-sm text-[13px] text-muted">{frameError ?? 'Capturando fotograma'}</p>
          </div>
        )}
      </div>

      <footer className="flex flex-wrap items-center gap-2">
        <p className={cx('mr-auto min-h-5 text-[13px]', problem || aspectChanged ? 'text-[#a35c08]' : 'text-muted')} role="status">
          {aspectChanged
            ? 'La proporción de la imagen cambió desde la última calibración. Revisa todos los espacios.'
            : (problem ??
              (target ? (points.length === 0 ? `Pulsa sobre la imagen para marcar las esquinas de ${label}.` : `Arrastra los vértices para ajustar ${label}. Doble clic borra uno.`) : 'Elige un espacio para empezar.'))}
        </p>
        <Button small onClick={() => setPoints([])} disabled={points.length === 0}><Trash2 size={14} aria-hidden /> Borrar</Button>
        {mode === 'demo' && (
          <Button small onClick={() => { setCalibration({ ...projectedCalibration(cameraId), version: calibration?.version ?? 0 }); setDirty(true) }}>Restaurar inicial</Button>
        )}
        <Button small onClick={() => void refresh()}><RefreshCw size={14} aria-hidden /> Capturar</Button>
        <Button small onClick={() => imageInput.current?.click()}><ImageUp size={14} aria-hidden /> Imagen local</Button>
        {mode === 'live' && file && <Button small onClick={() => void analyze()}><ScanSearch size={14} aria-hidden /> Detectar</Button>}
        <input
          ref={imageInput}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          hidden
          onChange={(event) => {
            const picked = event.target.files?.[0]
            event.target.value = ''
            if (!picked) return
            setFile(picked)
            fromBlob(picked, 'file').then((next) => { setFrame(next); setFrameError(null); setDetections([]) }).catch(reportError)
          }}
        />
      </footer>
    </div>
  )
}
