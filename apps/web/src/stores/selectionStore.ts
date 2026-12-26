import { create } from 'zustand'

interface SelectionState {
  selectedId: string | null
  hoveredId: string | null
  /** Cambia en cada seleccion explicita: volver a pulsar un espacio reenfoca la camara. */
  focusToken: number
  select: (id: string | null) => void
  hover: (id: string | null) => void
}

export const useSelectionStore = create<SelectionState>((set) => ({
  selectedId: null,
  hoveredId: null,
  focusToken: 0,
  select: (selectedId) => set((state) => ({ selectedId, focusToken: state.focusToken + 1 })),
  hover: (hoveredId) => set((state) => (state.hoveredId === hoveredId ? state : { hoveredId })),
}))
