import { create } from 'zustand'
import type { Pose } from '@/simulation/geometry2d'
import type { TimedPath } from '@/simulation/timedPath'
import type { VehicleLook } from '@/types/domain'

export interface Actor {
  id: string
  look: VehicleLook
  spotId: string | null
  /** Pose de reposo cuando no hay maniobra. */
  rest: Pose
  /** Trayectoria simulada. En vivo siempre es null: no se inventan recorridos. */
  motion: { path: TimedPath; startedAt: number; kind: 'enter' | 'exit' | 'move' } | null
  /** Aparicion discreta en modo En vivo. */
  appear: boolean
  leaving: boolean
}

interface VehicleState {
  actors: Record<string, Actor>
  set: (actor: Actor) => void
  patch: (id: string, patch: Partial<Actor>) => void
  remove: (id: string) => void
  replaceAll: (actors: Actor[]) => void
}

export const useVehicleStore = create<VehicleState>((set) => ({
  actors: {},
  set: (actor) => set((state) => ({ actors: { ...state.actors, [actor.id]: actor } })),
  patch: (id, patch) =>
    set((state) => {
      const actor = state.actors[id]
      return actor ? { actors: { ...state.actors, [id]: { ...actor, ...patch } } } : state
    }),
  remove: (id) =>
    set((state) => {
      const { [id]: _removed, ...actors } = state.actors
      return { actors }
    }),
  replaceAll: (actors) => set({ actors: Object.fromEntries(actors.map((actor) => [actor.id, actor])) }),
}))
