import { useEffect } from 'react'
import { site, spotById } from '@/config/site'
import { requestShadows } from '@/scene/runtime'
import { demoSource } from '@/simulation/demoSource'
import { spotPose } from '@/simulation/trafficPlanner'
import { pendingSpots, useParkingStore } from '@/stores/parkingStore'
import { useVehicleStore } from '@/stores/vehicleStore'
import type { SpotState, VehicleLook } from '@/types/domain'
import { liveSource } from './liveSource'
import type { ParkingSource } from './source'

export const currentSource = (): ParkingSource => (useParkingStore.getState().mode === 'demo' ? demoSource : liveSource)

/** En vivo la camara solo dice "hay un vehiculo": se representa con un modelo neutro, no con el real. */
const NEUTRAL: VehicleLook[] = [
  { type: 'suv', color: '#8d9298', label: 'Vehículo detectado' },
  { type: 'sedan', color: '#b9bbb8', label: 'Vehículo detectado' },
  { type: 'compactSuv', color: '#6b7480', label: 'Vehículo detectado' },
]

function syncLiveVehicles(spots: Record<string, SpotState>) {
  const { actors, set, patch } = useVehicleStore.getState()
  site.spots.forEach((config, i) => {
    const spot = spots[config.id]
    const present = Object.values(actors).find((actor) => actor.spotId === config.id && !actor.leaving)
    // Con la senal perdida el ultimo vehiculo conocido queda translucido, no desaparece
    const keep = spot?.status === 'OCCUPIED' || (spot?.status === 'UNKNOWN' && spot.sessionId !== null)
    if (keep && !present) {
      set({
        id: `live-${config.id}-${spot.sessionId ?? 'x'}`,
        look: NEUTRAL[i % NEUTRAL.length]!,
        spotId: config.id,
        rest: spotPose(spotById.get(config.id)!),
        motion: null,
        appear: true,
        leaving: false,
      })
    } else if (!keep && present) patch(present.id, { leaving: true })
  })
  requestShadows()
}

export function useParkingSource() {
  const mode = useParkingStore((state) => state.mode)
  useEffect(() => {
    const { apply, setConnection } = useParkingStore.getState()
    const source = mode === 'demo' ? demoSource : liveSource
    if (mode === 'live') {
      useVehicleStore.getState().replaceAll([])
      useParkingStore.setState({ spots: pendingSpots(), alerts: [] })
    }
    let previous = useParkingStore.getState().spots
    const unsubscribe =
      mode === 'live'
        ? useParkingStore.subscribe((state) => {
            if (state.spots === previous) return
            previous = state.spots
            syncLiveVehicles(state.spots)
          })
        : () => {}
    const stop = source.start({
      apply,
      connection: (state, detail) => {
        setConnection(state, detail)
        if (mode === 'live' && state === 'disconnected') {
          // Sin API no hay certeza sobre ningun espacio
          const { spots } = useParkingStore.getState()
          useParkingStore.setState({
            spots: Object.fromEntries(
              Object.entries(spots).map(([id, spot]) => [id, { ...spot, status: 'UNKNOWN', statusReason: 'camera_disconnected' } satisfies SpotState]),
            ),
          })
        }
      },
    })
    return () => {
      unsubscribe()
      stop()
    }
  }, [mode])
}
