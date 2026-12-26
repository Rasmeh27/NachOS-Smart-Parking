import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MotionConfig } from 'motion/react'
import { useEffect } from 'react'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { LogoMark } from '@/components/ui'
import { StudioBar, StudioStage, useStudioLayout } from '@/features/studio/Studio'
import { Toasts, useEventToasts } from '@/features/notifications/Toasts'
import { useIsMobile } from '@/hooks/useMediaQuery'
import { DesktopLayout } from '@/layouts/DesktopLayout'
import { MobileLayout } from '@/layouts/MobileLayout'
import { director } from '@/scene/cameras/director'
import { spotShot } from '@/scene/cameras/shots'
import { Experience } from '@/scene/Experience'
import { startGlass } from '@/lib/glass'
import { useParkingSource } from '@/services/useSource'
import { useSceneStore } from '@/stores/sceneStore'
import { useSelectionStore } from '@/stores/selectionStore'
import { useStudioStore } from '@/stores/studioStore'

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 5000, refetchOnWindowFocus: false } } })

/** Cada seleccion explicita lleva la camara al espacio elegido. */
function useSelectionFocus() {
  useEffect(
    () =>
      useSelectionStore.subscribe((state, previous) => {
        if (state.focusToken === previous.focusToken || !state.selectedId) return
        useSceneStore.getState().setViewMode('perspective')
        director.fly(spotShot(state.selectedId, director.current()), { seconds: 1.15 })
      }),
    [],
  )
}

function Splash() {
  const ready = useSceneStore((state) => state.ready)
  return (
    <div
      aria-hidden={ready}
      data-scene-ready={ready}
      className={`pointer-events-none absolute inset-0 grid place-items-center bg-canvas transition-opacity duration-700 ${ready ? 'opacity-0' : 'opacity-100'}`}
    >
      <div className="flex flex-col items-center gap-3">
        <LogoMark height={68} className="logo-loading" />
        <p className="text-[13px] text-muted">Preparando el residencial</p>
      </div>
    </div>
  )
}

/** El nivel grafico tambien decide el material de los paneles. */
function useGlass() {
  const quality = useSceneStore((state) => state.quality)
  useEffect(startGlass, [])
  useEffect(() => {
    document.documentElement.dataset.glass = { high: 'lens', medium: 'blur', low: 'solid' }[quality]
  }, [quality])
}

function Shell() {
  useGlass()
  useParkingSource()
  useSelectionFocus()
  const mobile = useIsMobile()
  const studio = useStudioStore((state) => state.active)
  useEventToasts(!studio)
  const stage = useStudioLayout()
  return (
    <div className={`relative h-full overflow-hidden ${studio ? 'bg-[radial-gradient(120%_90%_at_15%_0%,#efe3ff,transparent_60%),radial-gradient(110%_90%_at_90%_100%,#dfe8ff,transparent_60%)] bg-[#f3f0f6]' : ''}`}>
      <div className="absolute overflow-hidden" style={stage?.scene ?? { inset: 0 }}>
        <ErrorBoundary title="No se pudo dibujar el escenario 3D">
          <Experience />
        </ErrorBoundary>
        <Splash />
      </div>
      {stage ? (
        <>
          <StudioStage layout={stage} />
          <StudioBar />
          <Toasts className="absolute top-4 left-1/2 z-40 flex -translate-x-1/2 flex-col items-center" />
        </>
      ) : mobile ? (
        <MobileLayout />
      ) : (
        <DesktopLayout />
      )}
    </div>
  )
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <MotionConfig reducedMotion="user">
        <Shell />
      </MotionConfig>
    </QueryClientProvider>
  )
}
