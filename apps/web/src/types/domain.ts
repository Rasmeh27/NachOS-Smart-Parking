/** Tipos compartidos con la API. Referencia: docs/API_CONTRACT.md */

export type SpotStatus = 'AVAILABLE' | 'OCCUPIED' | 'UNKNOWN' | 'RESERVED' | 'BLOCKED' | 'OUT_OF_SERVICE'

export type StatusReason =
  | 'camera_disconnected'
  | 'no_signal_yet'
  | 'low_visibility'
  | 'occluded'
  | 'not_calibrated'
  | 'confirming'
  | 'stale_data'
  | 'manual'
  | null

export type Origin = 'live' | 'simulated'

export interface SpotState {
  id: string
  code: string
  zoneId: string
  status: SpotStatus
  statusReason: StatusReason
  source: 'vision' | 'manual' | 'system' | 'demo'
  cameraId: string | null
  occupiedSince: string | null
  observedSince: string | null
  arrivalKnown: boolean
  availableSince: string | null
  lastUpdate: string | null
  detectionConfidence: number | null
  stateConfidence: number | null
  vehicleClass: 'car' | 'truck' | 'bus' | 'motorcycle' | null
  sessionId: string | null
}

export interface Session {
  id: string
  spotId: string
  zoneId: string
  startedAt: string
  endedAt: string | null
  arrivalKnown: boolean
  endReason: 'departure' | 'signal_lost' | 'manual' | null
  durationSec: number | null
  vehicleClass: string | null
  origin: Origin
}

export type EventType =
  | 'entry'
  | 'exit'
  | 'observed'
  | 'status_changed'
  | 'alert'
  | 'signal_lost'
  | 'signal_restored'

export interface ParkingEvent {
  id: string
  at: string
  type: EventType
  spotId: string | null
  zoneId: string | null
  message: string
  origin: Origin
}

export interface Alert {
  id: string
  type: 'MISPARKED' | 'SIGNAL_LOST'
  spotIds: string[]
  cameraId: string | null
  status: 'open' | 'dismissed' | 'confirmed' | 'resolved'
  reviewState: 'possible' | 'pending_review'
  confidence: number | null
  message: string
  createdAt: string
  updatedAt: string
  origin: Origin
}

export interface VisionStatus {
  connected: boolean
  running: boolean
  cameraId: string | null
  source: { kind: 'camera' | 'video' | 'image'; label: string } | null
  width: number | null
  height: number | null
  fpsCapture: number | null
  fpsInference: number | null
  device: 'cuda' | 'cpu' | null
  model: string | null
  lastFrameAt: string | null
  error: string | null
}

export type Point2 = [number, number]

export interface Calibration {
  cameraId: string
  version: number
  updatedAt: string | null
  frame: { width: number; height: number } | null
  spots: { spotId: string; polygon: Point2[] }[]
  privacyMasks: { id: string; polygon: Point2[] }[]
}

export interface Settings {
  engine: {
    occupyConfirmSec: number
    releaseConfirmSec: number
    staleAfterSec: number
    minDetectionConfidence: number
    minSpotOverlap: number
    misparkedOverlap: number
    misparkedConfirmSec: number
    detectMotorcycles: boolean
  }
  billing: { enabled: boolean; currency: 'DOP'; ratePerHour: number; graceMinutes: number }
}

export interface Stats {
  from: string
  to: string
  zoneId: string | null
  origin: Origin
  entries: number
  exits: number
  activeSessions: number
  avgDurationSec: number | null
  occupancyPct: number | null
  hourly: { hour: number; entries: number; avgOccupied: number }[]
  daily: { date: string; entries: number; occupancyPct: number | null }[]
  byZone: { zoneId: string; entries: number; avgDurationSec: number | null; occupancyPct: number | null }[]
  turnover: { spotId: string; zoneId: string; sessions: number; avgDurationSec: number | null }[]
  alerts: { total: number; open: number; dismissed: number; confirmed: number }
}

export interface Detection {
  trackId: number | null
  class: 'car' | 'truck' | 'bus' | 'motorcycle'
  confidence: number
  box: [number, number, number, number]
  contact: Point2[]
}

export interface SpotEvaluation {
  spotId: string
  rawOccupied: boolean | null
  overlap: number
  trackId: number | null
  status: SpotStatus
  statusReason: StatusReason
  stateConfidence: number | null
}

export interface DetectionFrame {
  at: string
  frame: { width: number; height: number }
  detections: Detection[]
  spots: SpotEvaluation[]
}

export type VehicleType = 'sedan' | 'suv' | 'jeepeta' | 'compact' | 'compactSuv'

/** Aspecto de un vehiculo en el mapa. En vivo es generico: la camara no identifica modelos. */
export interface VehicleLook {
  type: VehicleType
  color: string
  label: string
  reversed?: boolean
}

export type WsMessage =
  | { type: 'snapshot'; data: { spots: SpotState[]; alerts: Alert[]; vision: VisionStatus; settings: Settings } }
  | { type: 'spot.updated'; data: SpotState }
  | { type: 'session.started' | 'session.ended'; data: Session }
  | { type: 'event.created'; data: ParkingEvent }
  | { type: 'alert.created' | 'alert.updated'; data: Alert }
  | { type: 'vision.status'; data: VisionStatus }
  | { type: 'settings.updated'; data: Settings }
  | { type: 'ping'; data: { at: string } }
