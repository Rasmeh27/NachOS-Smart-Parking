import type { Alert, ParkingEvent, Session, Settings, SpotStatus, Stats, VehicleLook, WsMessage } from '@/types/domain'

export interface RangeQuery {
  from: string
  to: string
  zoneId?: string | null
  spotId?: string | null
}

export interface Page<T> {
  items: T[]
  total: number
}

export type ConnectionState = 'simulated' | 'connecting' | 'connected' | 'disconnected'

export interface SourceSink {
  apply: (message: WsMessage) => void
  connection: (state: ConnectionState, detail?: string) => void
}

export type ManualStatus = Extract<SpotStatus, 'RESERVED' | 'BLOCKED' | 'OUT_OF_SERVICE'> | 'AUTO'

/** Interfaz comun: la aplicacion no distingue si los datos vienen de la simulacion o de la camara. */
export interface ParkingSource {
  readonly kind: 'demo' | 'live'
  start: (sink: SourceSink) => () => void
  sessions: (query: RangeQuery & { limit?: number; offset?: number }) => Promise<Page<Session>>
  events: (query: RangeQuery & { limit?: number; offset?: number; type?: string }) => Promise<Page<ParkingEvent>>
  alerts: (query: Partial<RangeQuery> & { status?: Alert['status'] }) => Promise<Page<Alert>>
  stats: (query: RangeQuery) => Promise<Stats>
  setSpotStatus: (spotId: string, status: ManualStatus) => Promise<void>
  updateAlert: (alertId: string, status: 'dismissed' | 'confirmed' | 'resolved') => Promise<void>
  updateSettings: (settings: Settings) => Promise<void>
}

export type { VehicleLook }
