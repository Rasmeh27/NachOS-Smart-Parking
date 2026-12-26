# Contrato entre servicios

Este documento es la referencia comun del frontend (`apps/web`), la API (`apps/api`) y el servicio de vision
(`services/vision`). JSON en camelCase. Fechas ISO-8601 en UTC con sufijo `Z`. Duraciones en segundos.
Coordenadas de camara normalizadas de 0 a 1, con origen arriba a la izquierda.

| Servicio | Puerto | Base |
| --- | --- | --- |
| Web | 5173 | `/` |
| API | 8000 | `/api/v1` y `/ws` |
| Vision | 8010 | `/` |

Los dos servicios de Python escuchan en `127.0.0.1` por defecto y limitan CORS a los origenes configurados.

## Tipos

```ts
type SpotStatus = 'AVAILABLE' | 'OCCUPIED' | 'UNKNOWN' | 'RESERVED' | 'BLOCKED' | 'OUT_OF_SERVICE'
type StatusReason =
  | 'camera_disconnected' | 'no_signal_yet' | 'low_visibility' | 'occluded' | 'not_calibrated'
  | 'confirming' | 'stale_data' | 'manual' | null

interface SpotState {
  id: string                 // "A-01"
  code: string               // "A-01"
  zoneId: string             // "A"
  status: SpotStatus
  statusReason: StatusReason
  source: 'vision' | 'manual' | 'system' | 'demo'
  cameraId: string | null
  occupiedSince: string | null       // solo si la llegada fue observada
  observedSince: string | null       // primera observacion cuando ya estaba estacionado
  arrivalKnown: boolean              // false => "Hora de llegada desconocida"
  availableSince: string | null
  lastUpdate: string | null
  detectionConfidence: number | null // confianza del detector (0..1)
  stateConfidence: number | null     // confianza del estado de ocupacion (0..1)
  vehicleClass: 'car' | 'truck' | 'bus' | 'motorcycle' | null
  sessionId: string | null
}

interface Session {
  id: string; spotId: string; zoneId: string
  startedAt: string; endedAt: string | null
  arrivalKnown: boolean
  endReason: 'departure' | 'signal_lost' | 'manual' | null
  durationSec: number | null         // null mientras siga activa
  vehicleClass: string | null
  origin: 'live' | 'simulated'       // la API solo guarda 'live'
}

interface ParkingEvent {
  id: string; at: string
  type: 'entry' | 'exit' | 'observed' | 'status_changed' | 'alert' | 'signal_lost' | 'signal_restored'
  spotId: string | null; zoneId: string | null; message: string
  origin: 'live' | 'simulated'
}

interface Alert {
  id: string; type: 'MISPARKED' | 'SIGNAL_LOST'
  spotIds: string[]; cameraId: string | null
  status: 'open' | 'dismissed' | 'confirmed' | 'resolved'
  reviewState: 'possible' | 'pending_review' // pending_review = geometria visible insuficiente
  confidence: number | null; message: string
  createdAt: string; updatedAt: string; origin: 'live' | 'simulated'
}

interface VisionStatus {
  connected: boolean                 // el servicio envio latido recientemente
  running: boolean                   // hay captura activa
  cameraId: string | null
  source: { kind: 'camera' | 'video' | 'image'; label: string } | null
  width: number | null; height: number | null
  fpsCapture: number | null; fpsInference: number | null
  device: 'cuda' | 'cpu' | null; model: string | null
  lastFrameAt: string | null; error: string | null
}

interface Calibration {
  cameraId: string; version: number; updatedAt: string | null
  frame: { width: number; height: number } | null  // encuadre usado al calibrar
  spots: { spotId: string; polygon: [number, number][] }[]   // superficie en el SUELO
  privacyMasks: { id: string; polygon: [number, number][] }[]
}

interface Settings {
  engine: {
    occupyConfirmSec: number   // 3
    releaseConfirmSec: number  // 5
    staleAfterSec: number      // 10
    minDetectionConfidence: number // 0.35
    minSpotOverlap: number     // 0.30
    misparkedOverlap: number   // 0.25
    misparkedConfirmSec: number // 6
    detectMotorcycles: boolean // false
  }
  billing: { enabled: boolean; currency: 'DOP'; ratePerHour: number; graceMinutes: number } // enabled=false
}

interface Stats {
  from: string; to: string; zoneId: string | null; origin: 'live' | 'simulated'
  entries: number; exits: number; activeSessions: number
  avgDurationSec: number | null
  occupancyPct: number | null                  // tiempo ocupado / tiempo observado
  hourly: { hour: number; entries: number; avgOccupied: number }[]   // 24 filas, hora local
  daily: { date: string; entries: number; occupancyPct: number | null }[]
  byZone: { zoneId: string; entries: number; avgDurationSec: number | null; occupancyPct: number | null }[]
  turnover: { spotId: string; zoneId: string; sessions: number; avgDurationSec: number | null }[]
  alerts: { total: number; open: number; dismissed: number; confirmed: number }
}
```

## API `http://127.0.0.1:8000/api/v1`

| Metodo | Ruta | Descripcion |
| --- | --- | --- |
| GET | `/health` | `{status, version, database, vision: VisionStatus, time}` |
| GET | `/spots` | `SpotState[]` |
| PATCH | `/spots/{id}/status` | `{status: 'RESERVED'\|'BLOCKED'\|'OUT_OF_SERVICE'\|'AUTO', note?}`; `AUTO` devuelve el control a la vision |
| GET | `/sessions` | `?from&to&zoneId&spotId&active&limit&offset` -> `{items: Session[], total}` |
| GET | `/events` | `?from&to&zoneId&spotId&type&limit&offset` -> `{items: ParkingEvent[], total}` |
| GET | `/alerts` | `?status&from&to&limit&offset` -> `{items: Alert[], total}` |
| PATCH | `/alerts/{id}` | `{status: 'dismissed'\|'confirmed'\|'resolved'}` |
| GET | `/stats` | `?from&to&zoneId` -> `Stats` |
| GET / PUT | `/settings` | `Settings` |
| GET | `/calibrations` | `Calibration[]` |
| GET / PUT | `/calibrations/{cameraId}` | `Calibration`; PUT valida poligonos y aumenta `version` |
| POST | `/ingest/observations` | Solo el servicio de vision. Cabecera `X-Ingest-Token` |

`POST /ingest/observations` lleva latido y cambios:

```ts
interface IngestPayload {
  cameraId: string; sentAt: string; vision: VisionStatus
  spots: { spotId: string; status: 'AVAILABLE'|'OCCUPIED'|'UNKNOWN'; statusReason: StatusReason
           stateConfidence: number|null; detectionConfidence: number|null
           vehicleClass: string|null; since: string; arrivalObserved: boolean }[]
  alerts: { key: string; type: 'MISPARKED'; spotIds: string[]; reviewState: 'possible'|'pending_review'
            confidence: number; active: boolean }[]
}
```

La API marca como `UNKNOWN` (`stale_data` / `camera_disconnected`) los espacios de una camara sin latido durante
`staleAfterSec`. Nunca los marca `AVAILABLE`.

## WebSocket `ws://127.0.0.1:8000/ws`

Al conectar envia `snapshot`; despues, cambios.

```ts
type WsMessage =
  | { type: 'snapshot'; data: { spots: SpotState[]; alerts: Alert[]; vision: VisionStatus; settings: Settings } }
  | { type: 'spot.updated'; data: SpotState }
  | { type: 'session.started' | 'session.ended'; data: Session }
  | { type: 'event.created'; data: ParkingEvent }
  | { type: 'alert.created' | 'alert.updated'; data: Alert }
  | { type: 'vision.status'; data: VisionStatus }
  | { type: 'settings.updated'; data: Settings }
  | { type: 'ping'; data: { at: string } }
```

## Vision `http://127.0.0.1:8010`

| Metodo | Ruta | Descripcion |
| --- | --- | --- |
| GET | `/health` | `{status, detector: {ready, model, device, error}}` |
| GET | `/cameras/available` | `{index, name, backend}[]`. No enciende las camaras salvo `?probe=true` |
| GET | `/status` | `VisionStatus` |
| POST | `/capture/start` | `{cameraId, source: {kind:'camera', index} \| {kind:'video'\|'image', fileId}, width?, height?, fps?, loop?}` |
| POST | `/capture/stop` | `VisionStatus` |
| POST | `/uploads` | multipart `file` -> `{fileId, kind:'video'\|'image', name}` |
| GET | `/stream.mjpeg` | `?overlay=0\|1&privacy=off\|masks\|auto` |
| GET | `/snapshot.jpg` | `?overlay=0\|1&privacy=...` (cabeceras `X-Frame-Width`, `X-Frame-Height`) |
| GET | `/detections` | `{at, frame:{width,height}, detections: Detection[], spots: SpotEvaluation[]}` |
| POST | `/analyze/image` | multipart `file` -> igual que `/detections`; no guarda la imagen |
| POST | `/calibration/reload` | vuelve a leer la calibracion de la API |

```ts
interface Detection { trackId: number|null; class: 'car'|'truck'|'bus'|'motorcycle'; confidence: number
                      box: [number, number, number, number] /* x1,y1,x2,y2 */; contact: [number, number][] }
interface SpotEvaluation { spotId: string; rawOccupied: boolean|null; overlap: number; trackId: number|null
                           status: SpotStatus; statusReason: StatusReason; stateConfidence: number|null }
```
