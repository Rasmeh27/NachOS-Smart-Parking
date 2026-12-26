import { create } from 'zustand'

interface DemoState {
  playing: boolean
  paused: boolean
  /** Instante de simulacion en que arranco la secuencia. */
  startedAt: number
  caption: string | null
  offline: boolean
  busy: boolean
  set: (patch: Partial<Omit<DemoState, 'set'>>) => void
}

export const useDemoStore = create<DemoState>((set) => ({
  playing: false,
  paused: false,
  startedAt: 0,
  caption: null,
  offline: false,
  busy: false,
  set: (patch) => set(patch),
}))
