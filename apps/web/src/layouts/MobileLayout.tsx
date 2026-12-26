import { Building2, Clapperboard, Layers2, RotateCcw } from 'lucide-react'
import { AnimatePresence, animate, motion, useDragControls, useMotionValue, type PanInfo } from 'motion/react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { AnimatedNumber, cx, IconButton, LogoMark, SimulatedTag } from '@/components/ui'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { site } from '@/config/site'
import { OccupancyStrip, SpotList, StatusTabs, ZoneFilter } from '@/features/availability/AvailabilityList'
import { setView, toggleBuildings } from '@/features/controls/SceneControls'
import { DemoActions, DemoTransport } from '@/features/demo/DemoPanel'
import { Toasts } from '@/features/notifications/Toasts'
import { closeSelection, SpotDetails } from '@/features/spot/SpotDetails'
import { SpotLabels } from '@/features/spot/SpotLabels'
import { SectionPage } from '@/pages/SectionPage'
import { summarize, useParkingStore } from '@/stores/parkingStore'
import { useSceneStore } from '@/stores/sceneStore'
import { useSelectionStore } from '@/stores/selectionStore'
import { useStudioStore } from '@/stores/studioStore'
import { useUiStore } from '@/stores/uiStore'
import { ConnectionStatus, ModeSwitch } from './Header'
import { NAV } from './nav'

const NAV_HEIGHT = 64
const PEEK = 176

function TopBar() {
  const spots = useParkingStore((state) => state.spots)
  const summary = useMemo(() => summarize(Object.values(spots)), [spots])
  return (
    <div className="absolute inset-x-3 top-[max(12px,env(safe-area-inset-top))] z-20 flex items-center gap-2">
      <div className="panel pointer-events-auto flex h-13 min-w-0 flex-1 items-center gap-2.5 rounded-2xl! px-2.5">
        <LogoMark height={30} className="ml-1" />
        <div className="min-w-0 flex-1 leading-tight">
          <p className="truncate text-[13px] font-semibold">{site.publicName}</p>
          <p className="tabular truncate text-xs text-muted">
            <span className="font-semibold text-[#0F7F52]"><AnimatedNumber value={summary.available} /> {summary.available === 1 ? 'libre' : 'libres'}</span>
            {` de ${summary.total}`}
          </p>
        </div>
        <ConnectionStatus compact />
        <ModeSwitch />
      </div>
    </div>
  )
}

/** Hoja inferior con tres alturas; se arrastra desde el asa y el contenido conserva su propio desplazamiento. */
function BottomSheet() {
  const selectedId = useSelectionStore((state) => state.selectedId)
  const demo = useParkingStore((state) => state.mode === 'demo')
  const [snap, setSnap] = useState<'peek' | 'half' | 'full'>('peek')
  const [viewport, setViewport] = useState(() => window.innerHeight)
  const drag = useDragControls()
  const content = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const sync = () => setViewport(window.innerHeight)
    window.addEventListener('resize', sync)
    return () => window.removeEventListener('resize', sync)
  }, [])
  const full = viewport - NAV_HEIGHT - 96
  const heights = { peek: Math.min(PEEK, full), half: Math.min(Math.round(viewport * 0.48), full), full }
  const y = useMotionValue(full - heights.peek)

  useEffect(() => {
    // Al elegir un espacio en el mapa, la hoja muestra su detalle sin tapar el mapa
    setSnap(selectedId ? 'half' : 'peek')
    content.current?.scrollTo({ top: 0 })
  }, [selectedId])
  useEffect(() => {
    const controls = animate(y, full - heights[snap], { type: 'spring', stiffness: 380, damping: 38 })
    const visible = snap === 'full' ? heights.half : heights[snap]
    useSceneStore.getState().setInsets({ top: 76, right: 8, bottom: visible + NAV_HEIGHT, left: 8 })
    return () => controls.stop()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snap, full])

  const settle = (_: unknown, info: PanInfo) => {
    const position = full - y.get() - info.velocity.y * 0.16
    const order = ['peek', 'half', 'full'] as const
    setSnap(order.reduce((best, key) => (Math.abs(heights[key] - position) < Math.abs(heights[best] - position) ? key : best)))
    animate(y, full - heights[snap], { type: 'spring', stiffness: 380, damping: 38 })
  }

  return (
    <motion.section
      aria-label="Disponibilidad"
      drag="y"
      dragControls={drag}
      dragListener={false}
      dragConstraints={{ top: 0, bottom: full - heights.peek }}
      dragElastic={0.06}
      dragMomentum={false}
      onDragEnd={settle}
      style={{ y, height: full, bottom: NAV_HEIGHT }}
      className="panel pointer-events-auto absolute inset-x-0 z-20 flex flex-col rounded-b-none! border-x-0! border-b-0!"
    >
      <button
        type="button"
        aria-label={snap === 'peek' ? 'Ampliar panel' : 'Reducir panel'}
        onPointerDown={(event) => drag.start(event)}
        onClick={() => setSnap(snap === 'peek' ? 'half' : 'peek')}
        className="flex h-7 w-full shrink-0 touch-none items-center justify-center"
      >
        <span className="h-1 w-10 rounded-full bg-[#d4d4dc]" />
      </button>
      <div ref={content} className="scroll-soft flex min-h-0 flex-1 flex-col gap-4 px-4" style={{ paddingBottom: snap === 'full' ? 20 : full - heights[snap] + 20 }}>
        <AnimatePresence mode="wait" initial={false}>
          {selectedId ? (
            <motion.div key={selectedId} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
              <SpotDetails bare spotId={selectedId} onClose={closeSelection} />
            </motion.div>
          ) : (
            <motion.div key="list" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} className="flex flex-col gap-4">
              <StatusTabs />
              <OccupancyStrip />
              <SpotList />
              <ZoneFilter />
              {demo && (
                <div className="flex flex-col gap-3 border-t border-line pt-4">
                  <div className="flex items-center justify-between">
                    <h2 className="font-semibold">Demostración</h2>
                    <SimulatedTag />
                  </div>
                  <DemoTransport />
                  <DemoActions onAction={() => setSnap('peek')} />
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </motion.section>
  )
}

function MapControls() {
  const { viewMode, buildingMode } = useSceneStore(useShallow((state) => ({ viewMode: state.viewMode, buildingMode: state.buildingMode })))
  const demo = useParkingStore((state) => state.mode === 'demo')
  return (
    <div role="toolbar" aria-label="Controles de la vista" className="panel pointer-events-auto absolute top-[84px] right-3 z-10 flex flex-col rounded-2xl! p-1">
      <IconButton label={viewMode === 'top' ? 'Vista 3D' : 'Vista superior'} active={viewMode === 'top'} tip={false} size={44} onClick={() => setView(viewMode === 'top' ? 'perspective' : 'top')}>
        <Layers2 size={19} />
      </IconButton>
      <IconButton label={buildingMode === 'hidden' ? 'Mostrar edificios' : 'Ocultar edificios'} active={buildingMode === 'hidden'} tip={false} size={44} onClick={toggleBuildings}>
        <Building2 size={19} />
      </IconButton>
      <IconButton label="Restablecer cámara" tip={false} size={44} onClick={() => setView('perspective')}>
        <RotateCcw size={18} />
      </IconButton>
      {demo && (
        <IconButton label="Studio Mode" tip={false} size={44} onClick={() => useStudioStore.getState().set({ active: true, format: '9:16' })}>
          <Clapperboard size={18} />
        </IconButton>
      )}
    </div>
  )
}

export function MobileLayout() {
  const { section, go } = useUiStore(useShallow((state) => ({ section: state.section, go: state.go })))
  const overview = section === 'overview'
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      {overview && (
        <>
          <SpotLabels />
          <TopBar />
          <MapControls />
          <BottomSheet />
        </>
      )}
      <AnimatePresence>
        {!overview && (
          <motion.main
            key={section}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="scroll-soft pointer-events-auto absolute inset-0 z-20 bg-canvas"
            style={{ bottom: NAV_HEIGHT }}
          >
            <ErrorBoundary title="No se pudo abrir esta sección">
              <SectionPage section={section} />
            </ErrorBoundary>
          </motion.main>
        )}
      </AnimatePresence>
      <nav aria-label="Secciones" className="pointer-events-auto panel absolute inset-x-0 bottom-0 z-30 rounded-none!" style={{ height: NAV_HEIGHT }}>
        <ul className="grid h-full grid-cols-5">
          {NAV.map(({ id, short, icon: Icon }) => (
            <li key={id}>
              <button
                type="button"
                aria-current={section === id ? 'page' : undefined}
                onClick={() => go(id)}
                className={cx('flex h-full w-full flex-col items-center justify-center gap-1 text-[11px] font-medium', section === id ? 'text-primary' : 'text-muted')}
              >
                <Icon size={20} strokeWidth={section === id ? 2.3 : 1.8} aria-hidden />
                {short}
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <Toasts className="absolute inset-x-3 top-20 z-40 flex flex-col items-center" />
    </div>
  )
}
