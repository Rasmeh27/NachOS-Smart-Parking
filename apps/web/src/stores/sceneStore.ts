import { create } from 'zustand'

export type BuildingMode = 'auto' | 'hidden' | 'full'
export type Quality = 'high' | 'medium' | 'low'
export type ViewMode = 'perspective' | 'top'

export interface Insets {
  top: number
  right: number
  bottom: number
  left: number
}

interface SceneState {
  buildingMode: BuildingMode
  quality: Quality
  /** 'auto' permite que el monitor de rendimiento baje la calidad. */
  qualityMode: Quality | 'auto'
  viewMode: ViewMode
  /** Espacio que ocupan los paneles; la camara encuadra lo que queda libre. */
  insets: Insets
  ready: boolean
  setBuildingMode: (mode: BuildingMode) => void
  setQualityMode: (mode: Quality | 'auto') => void
  /** Cambio decidido por el control automatico. */
  setAutoQuality: (quality: Quality) => void
  setViewMode: (mode: ViewMode) => void
  setInsets: (insets: Insets) => void
  setReady: () => void
}

const isPhone = typeof window !== 'undefined' && Math.min(window.screen.width, window.screen.height) < 600

export const useSceneStore = create<SceneState>((set) => ({
  buildingMode: 'auto',
  quality: isPhone ? 'medium' : 'high',
  qualityMode: 'auto',
  viewMode: 'perspective',
  insets: { top: 0, right: 0, bottom: 0, left: 0 },
  ready: false,
  setBuildingMode: (buildingMode) => set({ buildingMode }),
  setQualityMode: (qualityMode) =>
    set(qualityMode === 'auto' ? { qualityMode } : { qualityMode, quality: qualityMode }),
  setAutoQuality: (quality) => set((state) => (state.qualityMode === 'auto' ? { quality } : state)),
  setViewMode: (viewMode) => set({ viewMode }),
  setInsets: (insets) =>
    set((state) =>
      state.insets.top === insets.top &&
      state.insets.right === insets.right &&
      state.insets.bottom === insets.bottom &&
      state.insets.left === insets.left
        ? state
        : { insets },
    ),
  setReady: () => set({ ready: true }),
}))
