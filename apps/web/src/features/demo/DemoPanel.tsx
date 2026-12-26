import { ArrowLeftRight, ChevronDown, LogIn, LogOut, Pause, Play, RotateCcw, Square, TriangleAlert, Unplug, Plug, Clapperboard, type LucideIcon } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { Button, cx, IconButton, SimulatedTag } from '@/components/ui'
import { simClock } from '@/simulation/clock'
import { demoSource } from '@/simulation/demoSource'
import { useSelectionStore } from '@/stores/selectionStore'
import { reportError, useUiStore } from '@/stores/uiStore'
import { DEMO_SECONDS, playDemo, resetDemo, stopDemo, togglePause } from './autoplay'
import { useDemoStore } from './demoStore'

export function DemoProgress({ className }: { className?: string }) {
  const bar = useRef<HTMLDivElement>(null)
  const playing = useDemoStore((state) => state.playing)
  useEffect(() => {
    if (!playing) return
    let frame = 0
    const tick = () => {
      const progress = Math.min(1, (simClock.now() - useDemoStore.getState().startedAt) / DEMO_SECONDS)
      if (bar.current) bar.current.style.transform = `scaleX(${progress})`
      frame = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(frame)
  }, [playing])
  return (
    <div className={cx('h-1 overflow-hidden rounded-full bg-[#eee6f8]', className)}>
      <div ref={bar} className="h-full origin-left bg-primary" style={{ transform: 'scaleX(0)' }} />
    </div>
  )
}

export function DemoActions({ onAction }: { onAction?: () => void }) {
  const { playing, offline, busy } = useDemoStore(useShallow((state) => ({ playing: state.playing, offline: state.offline, busy: state.busy })))
  const selectedId = useSelectionStore((state) => state.selectedId)
  const run = (action: () => Promise<unknown> | void) => async () => {
    onAction?.()
    const { set } = useDemoStore.getState()
    set({ busy: true })
    try {
      await action()
    } catch (error) {
      reportError(error)
    } finally {
      set({ busy: false, offline: demoSource.isOffline })
    }
  }
  const { select } = useSelectionStore.getState()
  // Si el espacio seleccionado admite la accion, se usa; si no, la demo elige uno
  const prefer = (action: (id?: string) => Promise<unknown>) => async () => {
    if (!selectedId) return action()
    try {
      return await action(selectedId)
    } catch {
      return action()
    }
  }
  const actions: { label: string; icon: LucideIcon; run: () => Promise<unknown> | void; allowOffline?: boolean }[] = [
    { label: 'Simular entrada', icon: LogIn, run: prefer((spotId) => demoSource.simulateEntry({ spotId })) },
    { label: 'Simular salida', icon: LogOut, run: prefer((spotId) => demoSource.simulateExit({ spotId })) },
    { label: 'Cambiar espacio', icon: ArrowLeftRight, run: prefer((from) => demoSource.simulateMove(from)) },
    {
      label: 'Mal estacionado',
      icon: TriangleAlert,
      run: async () => {
        const [spotId] = await demoSource.simulateMisparked()
        select(spotId)
      },
    },
    {
      label: offline ? 'Reconectar' : 'Perder conexión',
      icon: offline ? Plug : Unplug,
      run: () => (offline ? demoSource.simulateReconnect() : demoSource.simulateDisconnect()),
      allowOffline: true,
    },
    { label: 'Reiniciar', icon: RotateCcw, run: resetDemo, allowOffline: true },
  ]
  return (
    <div className="grid grid-cols-2 gap-1.5">
      {actions.map(({ label, icon: Icon, run: action, allowOffline }) => (
        <button
          key={label}
          type="button"
          disabled={label !== 'Reiniciar' && (playing || busy || (offline && !allowOffline))}
          onClick={run(action)}
          className="flex h-10 items-center gap-2 rounded-xl tile px-2.5 text-left text-[13px] leading-tight font-medium tracking-[-0.01em] whitespace-nowrap transition-colors duration-150 hover:border-primary-light hover:bg-[#fbf7ff] disabled:opacity-45"
        >
          <Icon size={15} className="shrink-0 text-primary" aria-hidden />
          {label}
        </button>
      ))}
    </div>
  )
}

export function DemoTransport() {
  const { playing, paused, caption } = useDemoStore(useShallow((state) => ({ playing: state.playing, paused: state.paused, caption: state.caption })))
  if (!playing) {
    return (
      <Button variant="primary" className="w-full" onClick={() => void playDemo()}>
        <Play size={16} fill="currentColor" aria-hidden /> Reproducir demo de 30 s
      </Button>
    )
  }
  return (
    <div>
      <div className="flex items-center gap-1.5">
        <Button variant="primary" className="flex-1" onClick={togglePause}>
          {paused ? <Play size={16} fill="currentColor" aria-hidden /> : <Pause size={16} fill="currentColor" aria-hidden />}
          {paused ? 'Continuar' : 'Pausar'}
        </Button>
        <IconButton label="Detener" onClick={stopDemo} className="border border-line">
          <Square size={15} fill="currentColor" />
        </IconButton>
      </div>
      <DemoProgress className="mt-2.5" />
      <p aria-live="polite" className="mt-1.5 text-[13px] text-muted">{paused ? 'En pausa' : caption}</p>
    </div>
  )
}

export function DemoPanel({ onStudio }: { onStudio: () => void }) {
  const { open, setOpen } = useUiStore(useShallow((state) => ({ open: state.demoOpen, setOpen: state.setDemoOpen })))
  return (
    <section aria-label="Demostración" className="panel pointer-events-auto w-[320px] overflow-hidden">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex h-12 w-full items-center gap-2 px-4">
        <span className="font-semibold">Demostración</span>
        <SimulatedTag className="ml-auto" />
        <ChevronDown size={16} className={cx('text-muted transition-transform duration-200', !open && 'rotate-180')} aria-hidden />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.28, ease: [0.22, 0.8, 0.26, 1] }}
          >
            <div className="flex flex-col gap-3 px-4 pb-4">
              <DemoTransport />
              <DemoActions />
              <Button small variant="quiet" className="justify-start! px-2!" onClick={onStudio}>
                <Clapperboard size={15} aria-hidden /> Abrir Studio Mode
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  )
}
