import type {
  Alert,
  Calibration,
  DetectionFrame,
  ParkingEvent,
  Session,
  Settings,
  Stats,
  VisionStatus,
  WsMessage,
} from '@/types/domain'
import type { ManualStatus, Page, ParkingSource, RangeQuery, SourceSink } from './source'

export const API_URL = import.meta.env.VITE_API_URL ?? 'http://127.0.0.1:8000'
export const VISION_URL = import.meta.env.VITE_VISION_URL ?? 'http://127.0.0.1:8010'

export class ServiceError extends Error {}

async function request<T>(base: string, path: string, init: RequestInit & { service: string; timeout?: number }): Promise<T> {
  const { service, timeout = 8000, ...options } = init
  let response: Response
  try {
    response = await fetch(`${base}${path}`, { signal: AbortSignal.timeout(timeout), ...options })
  } catch {
    throw new ServiceError(`No se pudo conectar con ${service} en ${base}. Comprueba que esté iniciado.`)
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { detail?: unknown } | null
    const detail = typeof body?.detail === 'string' ? body.detail : `Respuesta ${response.status} de ${service}.`
    throw new ServiceError(detail)
  }
  return (await response.json()) as T
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})

const query = (params: object) => {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') search.set(key, String(value))
  }
  return search.size > 0 ? `?${search}` : ''
}

const api = <T>(path: string, init: RequestInit = {}) => request<T>(API_URL, `/api/v1${path}`, { ...init, service: 'la API' })
const visionCall = <T>(path: string, init: RequestInit & { timeout?: number } = {}) =>
  request<T>(VISION_URL, path, { ...init, service: 'el servicio de visión' })

export interface CaptureRequest {
  cameraId: string
  source: { kind: 'camera'; index: number } | { kind: 'video' | 'image'; fileId: string }
  width?: number
  height?: number
  fps?: number
  loop?: boolean
}

export type PrivacyMode = 'off' | 'masks' | 'auto'

export const vision = {
  health: () =>
    visionCall<{ status: string; detector: { ready: boolean; model: string | null; device: string | null; error: string | null } }>('/health'),
  status: () => visionCall<VisionStatus>('/status'),
  cameras: () => visionCall<{ index: number; name: string; backend: string }[]>('/cameras/available'),
  start: (body: CaptureRequest) => visionCall<VisionStatus>('/capture/start', { ...json('POST', body), timeout: 30000 }),
  stop: () => visionCall<VisionStatus>('/capture/stop', { method: 'POST' }),
  detections: () => visionCall<DetectionFrame>('/detections'),
  reloadCalibration: () => visionCall<unknown>('/calibration/reload', { method: 'POST' }),
  upload: (file: File) => {
    const form = new FormData()
    form.append('file', file)
    return visionCall<{ fileId: string; kind: 'video' | 'image'; name: string }>('/uploads', { method: 'POST', body: form, timeout: 120000 })
  },
  analyze: (file: File) => {
    const form = new FormData()
    form.append('file', file)
    return visionCall<DetectionFrame>('/analyze/image', { method: 'POST', body: form, timeout: 60000 })
  },
  streamUrl: (overlay: boolean, privacy: PrivacyMode, key: number) =>
    `${VISION_URL}/stream.mjpeg?overlay=${overlay ? 1 : 0}&privacy=${privacy}&k=${key}`,
  snapshotUrl: (key: number) => `${VISION_URL}/snapshot.jpg?overlay=0&k=${key}`,
}

export const calibrations = {
  get: (cameraId: string) => api<Calibration>(`/calibrations/${cameraId}`),
  save: (calibration: Calibration) => api<Calibration>(`/calibrations/${calibration.cameraId}`, json('PUT', calibration)),
}

/** Estados reales desde la API por WebSocket, con reconexion progresiva. */
export class LiveSource implements ParkingSource {
  readonly kind = 'live'

  start(sink: SourceSink): () => void {
    let socket: WebSocket | null = null
    let retry = 0
    let timer = 0
    let watchdog = 0
    let stopped = false
    let everConnected = false

    const alive = () => {
      window.clearTimeout(watchdog)
      watchdog = window.setTimeout(() => socket?.close(), 45000)
    }
    const connect = () => {
      if (stopped) return
      if (!everConnected) sink.connection('connecting')
      socket = new WebSocket(`${API_URL.replace(/^http/, 'ws')}/ws`)
      socket.onmessage = ({ data }: MessageEvent<string>) => {
        alive()
        const message = JSON.parse(data) as WsMessage
        if (message.type === 'snapshot') {
          retry = 0
          everConnected = true
          sink.connection('connected')
        }
        sink.apply(message)
      }
      socket.onclose = () => {
        window.clearTimeout(watchdog)
        if (stopped) return
        sink.connection('disconnected', `Sin conexión con la API en ${API_URL}`)
        timer = window.setTimeout(connect, Math.min(15000, 1000 * 2 ** retry++))
      }
    }
    connect()
    return () => {
      stopped = true
      window.clearTimeout(timer)
      window.clearTimeout(watchdog)
      socket?.close()
    }
  }

  sessions = (q: RangeQuery & { limit?: number; offset?: number }) => api<Page<Session>>(`/sessions${query(q)}`)
  events = (q: RangeQuery & { limit?: number; offset?: number; type?: string }) => api<Page<ParkingEvent>>(`/events${query(q)}`)
  alerts = (q: Partial<RangeQuery> & { status?: Alert['status'] }) => api<Page<Alert>>(`/alerts${query(q)}`)
  stats = (q: RangeQuery) => api<Stats>(`/stats${query(q)}`)
  setSpotStatus = async (spotId: string, status: ManualStatus) => {
    await api(`/spots/${encodeURIComponent(spotId)}/status`, json('PATCH', { status }))
  }
  updateAlert = async (alertId: string, status: 'dismissed' | 'confirmed' | 'resolved') => {
    await api(`/alerts/${encodeURIComponent(alertId)}`, json('PATCH', { status }))
  }
  updateSettings = async (settings: Settings) => {
    await api('/settings', json('PUT', settings))
  }
}

export const liveSource = new LiveSource()
