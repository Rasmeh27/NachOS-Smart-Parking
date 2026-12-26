import { PanelLeftOpen } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { cx, IconButton, LogoMark } from '@/components/ui'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { AvailabilityPanel } from '@/features/availability/AvailabilityPanel'
import { SceneControls } from '@/features/controls/SceneControls'
import { DemoPanel } from '@/features/demo/DemoPanel'
import { Toasts } from '@/features/notifications/Toasts'
import { AnchoredCard } from '@/features/spot/AnchoredCard'
import { SpotLabels } from '@/features/spot/SpotLabels'
import { useIsCompact, useWindowWidth } from '@/hooks/useMediaQuery'
import { SectionPage } from '@/pages/SectionPage'
import { useParkingStore } from '@/stores/parkingStore'
import { useSceneStore } from '@/stores/sceneStore'
import { useStudioStore } from '@/stores/studioStore'
import { useUiStore } from '@/stores/uiStore'
import { Header } from './Header'
import { NAV } from './nav'

const EDGE = 16
const RAIL = 72
const PANEL = 320

function Sidebar() {
  const { section, go } = useUiStore(useShallow((state) => ({ section: state.section, go: state.go })))
  return (
    <nav aria-label="Secciones" className="panel pointer-events-auto absolute z-30 flex flex-col items-center py-4" style={{ left: EDGE, top: EDGE, bottom: EDGE, width: RAIL }}>
      <LogoMark height={40} className="mt-1" />
      <ul className="mt-6 flex flex-1 flex-col items-center gap-2">
        {NAV.map(({ id, label, icon: Icon }) => {
          const active = section === id
          return (
            <li key={id} className={cx(id === 'settings' && 'mt-auto')}>
              <IconButton label={label} tip="right" size={46} aria-current={active ? 'page' : undefined} onClick={() => go(id)} className={cx('rounded-2xl!', active && 'text-white! hover:bg-transparent!')}>
                {active && <motion.span layoutId="nav-pill" transition={{ type: 'spring', stiffness: 420, damping: 32 }} className="tint absolute inset-0 rounded-2xl" />}
                <Icon size={20} strokeWidth={active ? 2.2 : 1.8} className="relative" />
              </IconButton>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}

export function DesktopLayout() {
  const { section, panelOpen, setPanelOpen, calibrating } = useUiStore(
    useShallow((state) => ({ section: state.section, panelOpen: state.panelOpen, setPanelOpen: state.setPanelOpen, calibrating: state.calibrating })),
  )
  const width = useWindowWidth()
  const demo = useParkingStore((state) => state.mode === 'demo')
  const compact = useIsCompact()
  const setInsets = useSceneStore((state) => state.setInsets)
  const contentLeft = EDGE + RAIL + 16

  useEffect(() => {
    if (compact) setPanelOpen(false)
  }, [compact, setPanelOpen])
  const overview = section === 'overview'
  /** Al calibrar, el mapa queda a la izquierda para elegir el espacio directamente en 3D. */
  const split = section === 'cameras' && calibrating && !compact
  const sheetLeft = split ? Math.round(contentLeft + (width - contentLeft) * 0.36) : contentLeft
  useEffect(() => {
    if (split) return setInsets({ top: EDGE, right: width - sheetLeft, bottom: EDGE, left: contentLeft - 16 })
    setInsets({ top: 84, right: EDGE, bottom: 84, left: panelOpen ? contentLeft + PANEL : contentLeft })
  }, [panelOpen, contentLeft, setInsets, split, sheetLeft, width])

  return (
    <div className="pointer-events-none absolute inset-0">
      <Sidebar />
      {overview && (
        <>
          <SpotLabels />
          <AnchoredCard />
          <div className="absolute z-20" style={{ left: contentLeft, right: EDGE, top: EDGE }}>
            <Header />
          </div>
          <div className="absolute z-20 flex items-start" style={{ left: contentLeft, top: 88, bottom: EDGE }}>
            <AnimatePresence mode="wait" initial={false}>
              {panelOpen ? (
                <AvailabilityPanel key="panel" />
              ) : (
                <motion.div key="toggle" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="panel pointer-events-auto h-fit rounded-2xl! p-1.5">
                  <IconButton label="Mostrar disponibilidad" tip="right" onClick={() => setPanelOpen(true)}>
                    <PanelLeftOpen size={18} />
                  </IconButton>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
          <div className="absolute z-20 flex justify-center" style={{ left: panelOpen ? contentLeft + PANEL + 16 : contentLeft, right: demo && !compact ? 352 : EDGE, bottom: EDGE }}>
            <SceneControls />
          </div>
          {demo && (
            <div className="absolute z-20" style={{ right: EDGE, bottom: compact ? 84 : EDGE }}>
              <DemoPanel onStudio={() => useStudioStore.getState().set({ active: true })} />
            </div>
          )}
        </>
      )}
      {split && <SpotLabels />}
      <AnimatePresence>
        {!overview && (
          <motion.main
            key={section}
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.28, ease: [0.22, 0.8, 0.26, 1] }}
            className="scroll-soft sheet pointer-events-auto absolute z-20"
            style={{ left: sheetLeft, right: EDGE, top: EDGE, bottom: EDGE }}
          >
            <ErrorBoundary title="No se pudo abrir esta sección">
              <SectionPage section={section} />
            </ErrorBoundary>
          </motion.main>
        )}
      </AnimatePresence>
      <Toasts className="absolute top-[88px] left-1/2 z-40 flex -translate-x-1/2 flex-col items-center" />
    </div>
  )
}
