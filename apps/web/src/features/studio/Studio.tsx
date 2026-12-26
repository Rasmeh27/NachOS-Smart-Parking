import { Captions, Circle, Clapperboard, Columns2, EyeOff, Gauge, Maximize, Minimize, Pause, Play, Repeat, Square, Stamp, X } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { AnimatedNumber, Button, cx, IconButton, LogoMark, ProductName, Segmented, SimulatedTag } from '@/components/ui'
import { site } from '@/config/site'
import { VirtualFeed } from '@/features/cameras/VirtualFeed'
import { useFullscreen } from '@/features/controls/SceneControls'
import { playDemo, stopDemo, togglePause } from '@/features/demo/autoplay'
import { DemoProgress } from '@/features/demo/DemoPanel'
import { useDemoStore } from '@/features/demo/demoStore'
import { AnchoredCard } from '@/features/spot/AnchoredCard'
import { SpotLabels } from '@/features/spot/SpotLabels'
import { director } from '@/scene/cameras/director'
import { requestFrame } from '@/scene/runtime'
import { ANGLE_LABELS, ANGLES, HOME, type AngleId } from '@/scene/cameras/shots'
import { vision } from '@/services/liveSource'
import { simClock } from '@/simulation/clock'
import { summarize, useParkingStore } from '@/stores/parkingStore'
import { useSceneStore } from '@/stores/sceneStore'
import { useSelectionStore } from '@/stores/selectionStore'
import { FORMATS, useStudioStore, type StudioFormat } from '@/stores/studioStore'
import { reportError, useUiStore } from '@/stores/uiStore'
import { recordingSupported, sceneRecorder } from './recorder'

const BAR = 76

export interface StageLayout {
  frame: { left: number; top: number; width: number; height: number }
  /** Zona del lienzo 3D dentro de la ventana. */
  scene: { left: number; top: number; width: number; height: number }
  stacked: boolean
}

export function studioLayout(format: StudioFormat, compare: boolean, clean: boolean, viewport: { width: number; height: number }): StageLayout {
  const { width, height } = FORMATS[format]
  const margin = clean ? 0 : 16
  const availableW = viewport.width - margin * 2
  const availableH = viewport.height - (clean ? 0 : BAR + margin * 2)
  const scale = Math.min(availableW / width, availableH / height)
  const w = Math.round(width * scale)
  const h = Math.round(height * scale)
  const frame = { left: Math.round((viewport.width - w) / 2), top: Math.round((clean ? viewport.height - h : availableH + margin * 2 - h) / 2), width: w, height: h }
  const stacked = height > width
  if (!compare) return { frame, scene: frame, stacked }
  // En vertical la camara va arriba; en horizontal, a la izquierda
  return {
    frame,
    stacked,
    scene: stacked
      ? { left: frame.left, width: w, top: frame.top + Math.round(h * 0.42), height: h - Math.round(h * 0.42) }
      : { left: frame.left + Math.round(w / 2), width: w - Math.round(w / 2), top: frame.top, height: h },
  }
}

export function exitStudio() {
  stopDemo()
  simClock.setManual(false)
  if (sceneRecorder.active) void sceneRecorder.stop()
  useStudioStore.getState().set({ active: false, recording: false })
  useSelectionStore.setState({ selectedId: null })
  director.fly(HOME)
}

function useViewport() {
  const [viewport, setViewport] = useState(() => ({ width: window.innerWidth, height: window.innerHeight }))
  useEffect(() => {
    const sync = () => setViewport({ width: window.innerWidth, height: window.innerHeight })
    window.addEventListener('resize', sync)
    return () => window.removeEventListener('resize', sync)
  }, [])
  return viewport
}

export function useStudioLayout(): StageLayout | null {
  const { active, format, compare } = useStudioStore(useShallow((state) => ({ active: state.active, format: state.format, compare: state.compare })))
  const clean = useCleanMode()
  const viewport = useViewport()
  return useMemo(() => (active ? studioLayout(format, compare, clean, viewport) : null), [active, format, compare, clean, viewport])
}

/** Vista limpia: solo la composicion, sin controles. Tecla H. */
let cleanMode = false
const cleanListeners = new Set<(clean: boolean) => void>()
const setCleanMode = (clean: boolean) => {
  cleanMode = clean
  for (const listener of cleanListeners) listener(clean)
}
function useCleanMode() {
  const [clean, setClean] = useState(cleanMode)
  useEffect(() => {
    cleanListeners.add(setClean)
    return () => {
      cleanListeners.delete(setClean)
    }
  }, [])
  return clean
}

function CameraPane({ layout }: { layout: StageLayout }) {
  const { mode, vision: status } = useParkingStore(useShallow((state) => ({ mode: state.mode, vision: state.vision })))
  const selectedId = useSelectionStore((state) => state.selectedId)
  const zoneId = site.spots.find((spot) => spot.id === selectedId)?.zoneId ?? 'A'
  const cameraId = site.zones.find((zone) => zone.id === zoneId)?.cameraId ?? site.cameras[0]!.id
  const { frame, scene, stacked } = layout
  const style = stacked
    ? { left: 0, top: 0, width: frame.width, height: frame.height - scene.height }
    : { left: 0, top: 0, width: frame.width - scene.width, height: frame.height }
  return (
    <div className="absolute overflow-hidden bg-[#2a2a30]" style={style}>
      {mode === 'demo' ? (
        <VirtualFeed cameraId={cameraId} />
      ) : status.running ? (
        // En Studio la imagen real siempre sale con la proteccion de privacidad activada
        <img src={vision.streamUrl(false, 'auto', 1)} alt="Cámara local con difuminado" className="size-full object-cover" />
      ) : (
        <p className="grid size-full place-items-center p-6 text-center text-[13px] text-white/75">Inicia una captura en Cámaras para comparar.</p>
      )}
      <span className="absolute bottom-3 left-3 rounded-full bg-white/92 px-2.5 py-1 text-xs font-medium">{mode === 'demo' ? 'Cámara simulada' : 'Cámara en vivo'}</span>
    </div>
  )
}

/** Rotulos de la composicion. Mismos datos que el producto, en su minima expresion. */
export function StudioStage({ layout }: { layout: StageLayout }) {
  const { indicators, logo, subtitleGuide, compare, format } = useStudioStore(
    useShallow((state) => ({ indicators: state.indicators, logo: state.logo, subtitleGuide: state.subtitleGuide, compare: state.compare, format: state.format })),
  )
  const spots = useParkingStore((state) => state.spots)
  const demo = useParkingStore((state) => state.mode === 'demo')
  const summary = useMemo(() => summarize(Object.values(spots)), [spots])
  const { frame, scene } = layout
  const portrait = FORMATS[format].height > FORMATS[format].width
  const square = format === '1:1'
  const small = portrait || compare || square
  const scale = Math.min(2.6, Math.max(0.72, scene.width / (portrait ? 430 : square ? 520 : compare ? 700 : 1240)))
  const setInsets = useSceneStore((state) => state.setInsets)
  useEffect(() => {
    useStudioStore.getState().set({ uiScale: scale })
    requestFrame()
  }, [scale])
  useEffect(() => {
    setInsets({
      top: Math.round(scene.height * (compare ? 0.12 : portrait ? 0.16 : 0.12)),
      bottom: Math.round(scene.height * (portrait ? (compare ? 0.24 : 0.2) : 0.05)),
      left: 0,
      right: 0,
    })
  }, [scene.height, portrait, compare, setInsets])

  return (
    <>
      <div className="pointer-events-none absolute overflow-hidden" style={frame}>
        {compare && <CameraPane layout={layout} />}
      </div>
      <div className="pointer-events-none absolute overflow-hidden" style={scene}>
        <SpotLabels />
        <AnchoredCard compact={small} />
        <div className={cx('absolute inset-x-0 flex flex-col items-start gap-2.5', small ? 'px-3.5' : 'px-6')} style={{ zoom: scale, top: (portrait && !compare ? scene.height * 0.07 : small ? 14 : 22) / scale }}>
          {logo && (
            <div className={cx('flex items-center gap-2 rounded-full bg-white/94 shadow-card', small ? 'py-1.5 pr-3.5 pl-3' : 'py-2 pr-5 pl-4')}>
              <LogoMark height={small ? 20 : 26} />
              <ProductName height={small ? 11.5 : 14} />
            </div>
          )}
          {indicators && (
            <div className="flex gap-1.5">
              {[
                { color: '#16A36A', value: summary.available, label: summary.available === 1 ? 'disponible' : 'disponibles' },
                { color: '#64748B', value: summary.occupied, label: summary.occupied === 1 ? 'ocupado' : 'ocupados' },
              ].map((item) => (
                <span key={item.color} className={cx('flex items-center gap-1.5 rounded-full bg-white/94 font-semibold shadow-card', small ? 'h-7 px-2.5 text-xs' : 'h-9 px-3.5 text-sm')}>
                  <span className="size-2 rounded-full" style={{ background: item.color }} />
                  <AnimatedNumber value={item.value} /> {item.label}
                </span>
              ))}
            </div>
          )}
        </div>
        {demo && (
          <div className="absolute" style={{ zoom: scale, left: small ? 14 : 24, bottom: (portrait ? scene.height * 0.18 : 20) / scale }}>
            <SimulatedTag />
          </div>
        )}
      </div>
      {subtitleGuide && (
        <div className="pointer-events-none absolute" style={frame}>
          <div className="absolute inset-x-[6%] bottom-[5%] grid h-[12%] place-items-center rounded-xl border-2 border-dashed border-primary/60 bg-white/40 text-xs font-medium text-primary-dark">Espacio para subtítulos</div>
        </div>
      )}
    </>
  )
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  Object.assign(document.createElement('a'), { href: url, download: name }).click()
  window.setTimeout(() => URL.revokeObjectURL(url), 10000)
}

export function StudioBar() {
  const studio = useStudioStore()
  const mode = useParkingStore((state) => state.mode)
  const { playing, paused } = useDemoStore(useShallow((state) => ({ playing: state.playing, paused: state.paused })))
  const [fullscreen, toggleFullscreen] = useFullscreen()
  const clean = useCleanMode()
  const stopping = useRef(false)
  const demo = mode === 'demo'

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLElement && /^(INPUT|SELECT|TEXTAREA)$/.test(event.target.tagName)) return
      if (event.key === 'h' || event.key === 'H') setCleanMode(!cleanMode)
      else if (event.key === 'Escape') cleanMode ? setCleanMode(false) : exitStudio()
      else if (event.key === ' ' && demo && !(event.target instanceof HTMLButtonElement)) {
        event.preventDefault()
        if (useDemoStore.getState().playing) togglePause()
        else void playDemo()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      setCleanMode(false)
    }
  }, [demo])

  const finishRecording = async () => {
    if (stopping.current || !sceneRecorder.active) return
    stopping.current = true
    try {
      // Primero se detiene el dibujo; despues se cierra el archivo
      studio.set({ recording: false })
      simClock.setManual(false)
      const blob = await sceneRecorder.stop()
      if (!blob) return
      download(blob, `nachos-smart-parking-${studio.format.replace(':', 'x')}.mp4`)
      useUiStore.getState().toast({ tone: 'success', title: 'Video guardado en Descargas', detail: 'Solo contiene la escena 3D' })
    } catch (error) {
      reportError(error)
    } finally {
      stopping.current = false
    }
  }

  const record = async () => {
    if (studio.recording) {
      if (demo) stopDemo()
      return finishRecording()
    }
    try {
      const { width, height } = FORMATS[studio.format]
      await sceneRecorder.start(width, height, () => {
        const { indicators, logo } = useStudioStore.getState()
        const { available, occupied } = summarize(Object.values(useParkingStore.getState().spots))
        return { logo, indicators: indicators ? { available, occupied } : null, simulated: demo }
      })
      if (demo) simClock.setManual(true)
      studio.set({ recording: true, compare: false })
      if (demo) {
        await playDemo()
        await finishRecording()
      }
    } catch (error) {
      simClock.setManual(false)
      studio.set({ recording: false })
      reportError(error)
    }
  }

  const angle = (id: AngleId) => {
    studio.set({ angle: id })
    useSelectionStore.setState({ selectedId: null })
    director.fly(ANGLES[id], { seconds: 1.8 / studio.speed })
  }

  return (
    <AnimatePresence>
      {!clean && (
        <motion.div
          role="toolbar"
          aria-label="Controles de Studio Mode"
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 20 }}
          transition={{ duration: 0.25 }}
          className="pointer-events-auto absolute inset-x-3 bottom-3 z-40 mx-auto w-fit max-w-[calc(100%-24px)]"
        >
          <div className="panel overflow-hidden rounded-2xl!">
            {playing && <DemoProgress className="rounded-none!" />}
            <div className="flex items-center gap-2 overflow-x-auto p-2 [scrollbar-width:none]">
              <span className="flex items-center gap-2 pr-1 pl-2 font-semibold whitespace-nowrap max-lg:hidden"><Clapperboard size={17} className="text-primary" aria-hidden /> Studio</span>
              <Segmented label="Formato" value={studio.format} onChange={(format) => studio.set({ format })} options={(Object.keys(FORMATS) as StudioFormat[]).map((value) => ({ value, label: value }))} />
              {demo && (
                <Button variant="primary" disabled={studio.recording} onClick={() => (playing ? togglePause() : void playDemo())}>
                  {playing && !paused ? <Pause size={15} fill="currentColor" aria-hidden /> : <Play size={15} fill="currentColor" aria-hidden />}
                  {playing ? (paused ? 'Continuar' : 'Pausar') : 'Reproducir'}
                </Button>
              )}
              {playing && !studio.recording && <IconButton tip={false} label="Detener" onClick={stopDemo}><Square size={15} fill="currentColor" /></IconButton>}
              <label className="flex h-10 items-center gap-1.5 rounded-xl tile px-2.5 text-[13px] font-medium">
                <span className="sr-only">Ángulo de cámara</span>
                <select value={studio.angle ?? ''} disabled={playing} onChange={(event) => angle(event.target.value as AngleId)} className="bg-transparent disabled:opacity-50">
                  <option value="" disabled>Ángulo</option>
                  {(Object.keys(ANGLES) as AngleId[]).map((id) => <option key={id} value={id}>{ANGLE_LABELS[id]}</option>)}
                </select>
              </label>
              <label className="flex h-10 items-center gap-1.5 rounded-xl border border-line px-2.5 text-[13px] font-medium">
                <Gauge size={15} className="text-muted" aria-hidden />
                <span className="sr-only">Velocidad</span>
                <select value={studio.speed} disabled={playing} onChange={(event) => studio.set({ speed: Number(event.target.value) })} className="bg-transparent disabled:opacity-50">
                  {[0.5, 0.75, 1, 1.25, 1.5].map((value) => <option key={value} value={value}>{String(value).replace('.', ',')}×</option>)}
                </select>
              </label>
              <div className="flex">
                <IconButton tip={false} label="Comparar con la cámara" active={studio.compare} disabled={studio.recording} onClick={() => studio.set({ compare: !studio.compare })}><Columns2 size={17} /></IconButton>
                <IconButton tip={false} label="Indicadores" active={studio.indicators} onClick={() => studio.set({ indicators: !studio.indicators })} className="ml-1"><Circle size={16} /></IconButton>
                <IconButton tip={false} label="Logotipo" active={studio.logo} onClick={() => studio.set({ logo: !studio.logo })} className="ml-1"><Stamp size={17} /></IconButton>
                <IconButton tip={false} label="Guía de subtítulos" active={studio.subtitleGuide} onClick={() => studio.set({ subtitleGuide: !studio.subtitleGuide })} className="ml-1"><Captions size={18} /></IconButton>
                {demo && <IconButton tip={false} label="Repetir demo" active={studio.loop} onClick={() => studio.set({ loop: !studio.loop })} className="ml-1"><Repeat size={16} /></IconButton>}
              </div>
              {recordingSupported() && (
                <Button variant={studio.recording ? 'danger' : 'secondary'} onClick={() => void record()}>
                  <span className={cx('size-2.5 bg-critical', studio.recording ? 'rounded-[3px]' : 'rounded-full')} aria-hidden />
                  {studio.recording ? (demo ? 'Exportando, detener' : 'Detener y guardar') : 'Grabar 3D'}
                </Button>
              )}
              <IconButton tip={false} label="Vista limpia (H)" onClick={() => setCleanMode(true)}><EyeOff size={17} /></IconButton>
              <IconButton tip={false} label={fullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'} onClick={toggleFullscreen}>{fullscreen ? <Minimize size={17} /> : <Maximize size={17} />}</IconButton>
              <IconButton tip={false} label="Salir de Studio" onClick={exitStudio}><X size={18} /></IconButton>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
