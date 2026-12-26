import { create } from 'zustand'

export type Section = 'overview' | 'cameras' | 'history' | 'stats' | 'settings'
export type ListFilter = 'AVAILABLE' | 'OCCUPIED' | 'UNKNOWN'

export interface Toast {
  id: number
  tone: 'neutral' | 'success' | 'warning' | 'error'
  title: string
  detail?: string
  spotId?: string
}

const SLUGS: Record<Section, string> = {
  overview: '',
  cameras: 'camaras',
  history: 'historial',
  stats: 'estadisticas',
  settings: 'configuracion',
}

const sectionFromHash = (): Section => {
  const slug = window.location.hash.replace(/^#\/?/, '').split('?')[0]
  return (Object.keys(SLUGS) as Section[]).find((key) => SLUGS[key] === slug) ?? 'overview'
}

interface UiState {
  section: Section
  panelOpen: boolean
  demoOpen: boolean
  filter: ListFilter
  zone: string | null
  /** Filtros con los que otras vistas abren camaras o historial. */
  cameraId: string | null
  historySpot: string | null
  /** Con la calibracion abierta, el mapa 3D queda visible para elegir espacios. */
  calibrating: boolean
  toasts: Toast[]
  go: (section: Section, context?: { cameraId?: string | null; spotId?: string | null }) => void
  setPanelOpen: (open: boolean) => void
  setDemoOpen: (open: boolean) => void
  setFilter: (filter: ListFilter) => void
  setZone: (zone: string | null) => void
  setHistorySpot: (spotId: string | null) => void
  setCalibrating: (calibrating: boolean) => void
  toast: (toast: Omit<Toast, 'id'>) => void
  dismissToast: (id: number) => void
}

let toastId = 0

export const useUiStore = create<UiState>((set) => ({
  section: sectionFromHash(),
  panelOpen: true,
  demoOpen: typeof window !== 'undefined' && window.innerWidth >= 1400 && window.innerHeight >= 840,
  filter: 'AVAILABLE',
  zone: null,
  cameraId: null,
  historySpot: null,
  calibrating: false,
  toasts: [],
  go: (section, context) => {
    const hash = SLUGS[section] ? `#/${SLUGS[section]}` : '#/'
    if (window.location.hash !== hash) window.history.pushState(null, '', hash)
    set((state) => ({
      section,
      calibrating: false,
      cameraId: context?.cameraId === undefined ? state.cameraId : context.cameraId,
      historySpot: context?.spotId === undefined ? (section === 'history' ? null : state.historySpot) : context.spotId,
    }))
  },
  setPanelOpen: (panelOpen) => set({ panelOpen }),
  setDemoOpen: (demoOpen) => set({ demoOpen }),
  setFilter: (filter) => set({ filter }),
  setZone: (zone) => set({ zone }),
  setHistorySpot: (historySpot) => set({ historySpot }),
  setCalibrating: (calibrating) => set({ calibrating }),
  toast: (toast) => {
    const id = ++toastId
    set((state) => ({ toasts: [...state.toasts.slice(-2), { ...toast, id }] }))
    window.setTimeout(() => useUiStore.getState().dismissToast(id), toast.tone === 'error' ? 6500 : 4200)
  },
  dismissToast: (id) => set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) })),
}))

if (typeof window !== 'undefined') {
  const sync = () => useUiStore.setState({ section: sectionFromHash(), calibrating: false })
  window.addEventListener('popstate', sync)
  window.addEventListener('hashchange', sync)
}

export const reportError = (error: unknown) =>
  useUiStore.getState().toast({ tone: 'error', title: error instanceof Error ? error.message : 'Algo salió mal. Inténtalo de nuevo.' })
