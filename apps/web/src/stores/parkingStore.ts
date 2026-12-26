import { create } from 'zustand'
import { site } from '@/config/site'
import type { ConnectionState } from '@/services/source'
import { DEFAULT_SETTINGS, OFFLINE_VISION } from '@/simulation/demoSource'
import type { Alert, ParkingEvent, Settings, SpotState, VisionStatus, WsMessage } from '@/types/domain'

export type Mode = 'demo' | 'live'

interface ParkingState {
  mode: Mode
  connection: ConnectionState
  connectionDetail: string | null
  spots: Record<string, SpotState>
  alerts: Alert[]
  vision: VisionStatus
  settings: Settings
  /** Sube con cada cambio registrable: invalida historial y estadisticas. */
  revision: number
  lastEvent: ParkingEvent | null
  setMode: (mode: Mode) => void
  setConnection: (connection: ConnectionState, detail?: string) => void
  apply: (message: WsMessage) => void
}

/** Antes de la primera lectura nada se da por disponible. */
export const pendingSpots = (): Record<string, SpotState> =>
  Object.fromEntries(
    site.spots.map((spot) => [
      spot.id,
      {
        id: spot.id,
        code: spot.id,
        zoneId: spot.zoneId,
        status: 'UNKNOWN',
        statusReason: 'no_signal_yet',
        source: 'system',
        cameraId: null,
        occupiedSince: null,
        observedSince: null,
        arrivalKnown: false,
        availableSince: null,
        lastUpdate: null,
        detectionConfidence: null,
        stateConfidence: null,
        vehicleClass: null,
        sessionId: null,
      } satisfies SpotState,
    ]),
  )

export function reduceMessage(state: ParkingState, message: WsMessage): Partial<ParkingState> {
  switch (message.type) {
    case 'snapshot': {
      const known = pendingSpots()
      for (const spot of message.data.spots) if (known[spot.id]) known[spot.id] = spot
      return {
        spots: known,
        alerts: message.data.alerts.filter((alert) => alert.status === 'open'),
        vision: message.data.vision,
        settings: message.data.settings,
        revision: state.revision + 1,
        lastEvent: null,
      }
    }
    case 'spot.updated':
      return state.spots[message.data.id] ? { spots: { ...state.spots, [message.data.id]: message.data } } : {}
    case 'session.started':
    case 'session.ended':
      return { revision: state.revision + 1 }
    case 'event.created':
      return { lastEvent: message.data, revision: state.revision + 1 }
    case 'alert.created':
    case 'alert.updated': {
      const rest = state.alerts.filter((alert) => alert.id !== message.data.id)
      return {
        alerts: message.data.status === 'open' ? [message.data, ...rest] : rest,
        revision: state.revision + 1,
      }
    }
    case 'vision.status':
      return { vision: message.data }
    case 'settings.updated':
      return { settings: message.data }
    case 'ping':
      return {}
  }
}

export const useParkingStore = create<ParkingState>((set) => ({
  mode: 'demo',
  connection: 'simulated',
  connectionDetail: null,
  spots: pendingSpots(),
  alerts: [],
  vision: OFFLINE_VISION,
  settings: DEFAULT_SETTINGS,
  revision: 0,
  lastEvent: null,
  setMode: (mode) =>
    set((state) => (state.mode === mode ? state : { mode, spots: pendingSpots(), alerts: [], lastEvent: null, vision: OFFLINE_VISION })),
  setConnection: (connection, detail) => set({ connection, connectionDetail: detail ?? null }),
  apply: (message) => set((state) => reduceMessage(state, message)),
}))

export interface Summary {
  available: number
  occupied: number
  unknown: number
  restricted: number
  total: number
  /** Solo sobre espacios evaluables: ni desconocidos ni fuera de uso. */
  occupancyPct: number | null
}

export function summarize(spots: SpotState[]): Summary {
  const count = (...statuses: SpotState['status'][]) => spots.filter((spot) => statuses.includes(spot.status)).length
  const available = count('AVAILABLE')
  const occupied = count('OCCUPIED')
  const evaluable = available + occupied
  return {
    available,
    occupied,
    unknown: count('UNKNOWN'),
    restricted: count('RESERVED', 'BLOCKED', 'OUT_OF_SERVICE'),
    total: spots.length,
    occupancyPct: evaluable === 0 ? null : Math.round((occupied / evaluable) * 100),
  }
}
