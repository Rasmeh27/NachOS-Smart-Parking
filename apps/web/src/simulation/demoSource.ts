import { demoInitial, site, spotById, zoneName } from '@/config/site'
import { computeStats } from '@/lib/stats'
import type { ManualStatus, Page, ParkingSource, RangeQuery, SourceSink } from '@/services/source'
import { useVehicleStore, type Actor } from '@/stores/vehicleStore'
import type { Alert, EventType, ParkingEvent, Session, Settings, SpotState, VehicleLook, VisionStatus } from '@/types/domain'
import { simClock } from './clock'
import type { Pose } from './geometry2d'
import { simulatedHistory } from './history'
import { requestManeuver } from './plannerClient'
import { fitDuration, timePath, type TimedPath } from './timedPath'
import { spotPose } from './trafficPlanner'

export const DEFAULT_SETTINGS: Settings = {
  engine: {
    occupyConfirmSec: 3,
    releaseConfirmSec: 5,
    staleAfterSec: 10,
    minDetectionConfidence: 0.35,
    minSpotOverlap: 0.3,
    misparkedOverlap: 0.25,
    misparkedConfirmSec: 6,
    detectMotorcycles: false,
  },
  billing: { enabled: false, currency: 'DOP', ratePerHour: 100, graceMinutes: 0 },
}

export const OFFLINE_VISION: VisionStatus = {
  connected: false,
  running: false,
  cameraId: null,
  source: null,
  width: null,
  height: null,
  fpsCapture: null,
  fpsInference: null,
  device: null,
  model: null,
  lastFrameAt: null,
  error: null,
}

export interface ManeuverOptions {
  spotId?: string
  look?: VehicleLook
  /** Duracion exacta, para la demo guionizada. */
  seconds?: number
}

/** Error con un mensaje listo para mostrar al usuario. */
export class DemoError extends Error {}

/** Confirmacion abreviada: la demo no espera los 3 y 5 segundos del motor real. */
const CONFIRM_DELAY = 0.5

export class DemoSource implements ParkingSource {
  readonly kind = 'demo'
  private sink: SourceSink | null = null
  private spots = new Map<string, SpotState>()
  private sessionsLog: Session[] = []
  private eventsLog: ParkingEvent[] = []
  private alertsLog: Alert[] = []
  private settings: Settings = structuredClone(DEFAULT_SETTINGS)
  private busy = new Set<string>()
  private sequence = 0
  /** Invalida las maniobras pendientes al reiniciar. */
  private epoch = 0
  private arrivals = 0
  private offline = false
  private beforeOffline = new Map<string, SpotState>()
  private heartbeat = 0

  start(sink: SourceSink): () => void {
    this.sink = sink
    sink.connection('simulated')
    this.reset()
    this.heartbeat = window.setInterval(() => this.beat(), 4000)
    return () => {
      window.clearInterval(this.heartbeat)
      this.epoch++
      simClock.clear()
      this.sink = null
    }
  }

  /* ------------------------------------------------------------ estado */

  reset(): void {
    this.epoch++
    simClock.clear()
    simClock.resume()
    this.busy.clear()
    this.offline = false
    this.arrivals = 0
    const now = Date.now()
    const history = simulatedHistory(now)
    this.sessionsLog = history.sessions
    this.eventsLog = history.events
    this.alertsLog = history.alerts
    const actors: Actor[] = []

    for (const spot of site.spots) {
      const initial = demoInitial.spots.find((item) => item.id === spot.id)
      const status = initial?.status ?? 'AVAILABLE'
      const since = new Date(now - (initial?.occupiedMinutes ?? initial?.availableMinutes ?? 30) * 60000).toISOString()
      const occupied = status === 'OCCUPIED'
      const arrivalKnown = initial?.arrivalKnown ?? true
      const sessionId = occupied ? `sim-active-${spot.id}-${this.epoch}` : null
      this.spots.set(spot.id, {
        id: spot.id,
        code: spot.id,
        zoneId: spot.zoneId,
        status,
        statusReason: initial?.reason ?? null,
        source: 'demo',
        cameraId: site.zones.find((zone) => zone.id === spot.zoneId)?.cameraId ?? null,
        occupiedSince: occupied && arrivalKnown ? since : null,
        observedSince: occupied && !arrivalKnown ? since : null,
        arrivalKnown,
        availableSince: status === 'AVAILABLE' ? since : null,
        lastUpdate: new Date(now).toISOString(),
        detectionConfidence: null,
        stateConfidence: null,
        vehicleClass: occupied ? 'car' : null,
        sessionId,
      })
      if (sessionId) {
        this.sessionsLog.push(this.newSession(sessionId, spot.id, since, arrivalKnown))
        this.eventsLog.push(this.newEvent(arrivalKnown ? 'entry' : 'observed', spot.id, arrivalKnown ? `Entrada en ${spot.id}` : `${spot.id} ya estaba ocupado al iniciar`, since))
      }
      if (initial?.vehicle) {
        actors.push(this.parkedActor(spot.id, initial.vehicle, spotPose(spot, { reversed: initial.vehicle.reversed })))
      }
    }
    useVehicleStore.getState().replaceAll(actors)
    this.sink?.connection('simulated')
    this.sink?.apply({
      type: 'snapshot',
      data: {
        spots: [...this.spots.values()],
        alerts: this.alertsLog.filter((alert) => alert.status === 'open'),
        vision: OFFLINE_VISION,
        settings: this.settings,
      },
    })
  }

  private parkedActor(spotId: string, look: VehicleLook, rest: Pose): Actor {
    return { id: `demo-${spotId}-${this.epoch}-${this.sequence++}`, look, spotId, rest, motion: null, appear: false, leaving: false }
  }

  private update(spotId: string, patch: Partial<SpotState>) {
    const next = { ...this.spots.get(spotId)!, ...patch, lastUpdate: new Date().toISOString() }
    this.spots.set(spotId, next)
    this.sink?.apply({ type: 'spot.updated', data: next })
  }

  /** Los espacios visibles se "releen" cada pocos segundos, como haria la camara. */
  private beat() {
    if (this.offline || simClock.paused) return
    for (const spot of this.spots.values()) if (spot.status !== 'UNKNOWN') this.update(spot.id, {})
  }

  private newSession(id: string, spotId: string, startedAt: string, arrivalKnown: boolean): Session {
    return {
      id,
      spotId,
      zoneId: spotById.get(spotId)!.zoneId,
      startedAt,
      endedAt: null,
      arrivalKnown,
      endReason: null,
      durationSec: null,
      vehicleClass: 'car',
      origin: 'simulated',
    }
  }

  private newEvent(type: EventType, spotId: string | null, message: string, at = new Date().toISOString()): ParkingEvent {
    return {
      id: `sim-event-${this.epoch}-${this.sequence++}`,
      at,
      type,
      spotId,
      zoneId: spotId ? spotById.get(spotId)!.zoneId : null,
      message,
      origin: 'simulated',
    }
  }

  private emit(type: EventType, spotId: string | null, message: string) {
    const event = this.newEvent(type, spotId, message)
    this.eventsLog.push(event)
    this.sink?.apply({ type: 'event.created', data: event })
  }

  private occupy(spotId: string) {
    const now = new Date().toISOString()
    const session = this.newSession(`sim-session-${this.epoch}-${this.sequence++}`, spotId, now, true)
    this.sessionsLog.push(session)
    this.update(spotId, {
      status: 'OCCUPIED',
      statusReason: null,
      occupiedSince: now,
      observedSince: null,
      arrivalKnown: true,
      availableSince: null,
      vehicleClass: 'car',
      sessionId: session.id,
    })
    this.sink?.apply({ type: 'session.started', data: session })
    this.emit('entry', spotId, `Entrada en ${spotId}`)
  }

  private release(spotId: string) {
    const now = new Date().toISOString()
    const session = this.sessionsLog.find((item) => item.id === this.spots.get(spotId)!.sessionId)
    if (session) {
      session.endedAt = now
      session.endReason = 'departure'
      session.durationSec = Math.round((Date.parse(now) - Date.parse(session.startedAt)) / 1000)
    }
    this.update(spotId, {
      status: 'AVAILABLE',
      statusReason: null,
      occupiedSince: null,
      observedSince: null,
      arrivalKnown: true,
      availableSince: now,
      vehicleClass: null,
      sessionId: null,
    })
    if (session) this.sink?.apply({ type: 'session.ended', data: session })
    this.emit('exit', spotId, `Salida de ${spotId}`)
  }

  /* --------------------------------------------------------- maniobras */

  private actorAt(spotId: string): Actor | undefined {
    return Object.values(useVehicleStore.getState().actors).find((actor) => actor.spotId === spotId && !actor.leaving)
  }

  /** Poses ocupadas o comprometidas que la maniobra debe respetar. */
  private obstacles(exceptActor?: string): Pose[] {
    return Object.values(useVehicleStore.getState().actors)
      .filter((actor) => actor.id !== exceptActor && actor.spotId !== null && !actor.leaving)
      .map((actor) => actor.rest)
  }

  private assertIdle() {
    if (this.offline) throw new DemoError('Restablece la conexión simulada antes de mover vehículos.')
    if (this.busy.size > 0) throw new DemoError('Espera a que termine la maniobra en curso.')
  }

  private pickSpot(status: SpotState['status'], preferred?: string): string | null {
    if (preferred) return this.spots.get(preferred)?.status === status ? preferred : null
    const options = [...this.spots.values()].filter((spot) => spot.status === status && !this.busy.has(spot.id))
    return options.length === 0 ? null : options[Math.floor(Math.random() * options.length)]!.id
  }

  private run(actorId: string, path: TimedPath, kind: 'enter' | 'exit' | 'move', epoch: number): Promise<boolean> {
    useVehicleStore.getState().patch(actorId, { motion: { path, startedAt: simClock.now(), kind } })
    return new Promise((resolve) => {
      simClock.after(path.duration, () => resolve(epoch === this.epoch))
    })
  }

  async simulateEntry(options: ManeuverOptions = {}): Promise<string> {
    this.assertIdle()
    const spotId = this.pickSpot('AVAILABLE', options.spotId)
    if (!spotId) throw new DemoError(options.spotId ? `${options.spotId} no está disponible.` : 'No hay espacios disponibles. Simula una salida primero.')
    const epoch = this.epoch
    this.busy.add(spotId)
    try {
      const look = options.look ?? demoInitial.arrivals[this.arrivals++ % demoInitial.arrivals.length]!
      const pose = spotPose(spotById.get(spotId)!)
      const plan = await requestManeuver({ kind: 'arrival', to: pose, parked: this.obstacles() })
      if (epoch !== this.epoch) return spotId
      if (!plan) throw new DemoError(`No hay una maniobra segura para llegar a ${spotId}.`)
      const timed = timePath(plan.path)
      const path = options.seconds ? fitDuration(timed, options.seconds) : timed
      const end = plan.path[plan.path.length - 1]!
      const actor = this.parkedActor(spotId, look, { x: pose.x, y: pose.y, heading: end.heading })
      useVehicleStore.getState().set(actor)
      if (!(await this.run(actor.id, path, 'enter', epoch))) return spotId
      useVehicleStore.getState().patch(actor.id, { motion: null })
      await simClock.sleep(CONFIRM_DELAY)
      if (epoch === this.epoch) this.occupy(spotId)
      return spotId
    } finally {
      if (epoch === this.epoch) this.busy.delete(spotId)
    }
  }

  async simulateExit(options: ManeuverOptions = {}): Promise<string> {
    this.assertIdle()
    const spotId = this.pickSpot('OCCUPIED', options.spotId)
    const actor = spotId ? this.actorAt(spotId) : undefined
    if (!spotId || !actor) throw new DemoError(options.spotId ? `${options.spotId} no tiene un vehículo que pueda salir.` : 'No hay vehículos estacionados.')
    const epoch = this.epoch
    this.busy.add(spotId)
    try {
      const plan = await requestManeuver({ kind: 'departure', from: actor.rest, parked: this.obstacles(actor.id) })
      if (epoch !== this.epoch) return spotId
      if (!plan) throw new DemoError(`El vehículo de ${spotId} no tiene una salida segura.`)
      const timed = timePath(plan.path)
      const path = options.seconds ? fitDuration(timed, options.seconds) : timed
      this.resolveAlertsOf(spotId)
      // El espacio se libera cuando el vehiculo sale de sus limites, no al arrancar
      const [cx, cy] = spotById.get(spotId)!.position
      const clear = path.points.find((p) => Math.hypot(p.x - cx, p.y - cy) > 5.1)?.t ?? path.duration
      const freed = simClock.sleep(clear + CONFIRM_DELAY).then(() => {
        if (epoch === this.epoch) this.release(spotId)
      })
      const done = await this.run(actor.id, path, 'exit', epoch)
      await freed
      if (done) useVehicleStore.getState().remove(actor.id)
      return spotId
    } finally {
      if (epoch === this.epoch) this.busy.delete(spotId)
    }
  }

  /** Un vehiculo cambia de espacio dentro del patio. */
  async simulateMove(from?: string, to?: string): Promise<[string, string]> {
    this.assertIdle()
    const target = this.pickSpot('AVAILABLE', to)
    if (!target) throw new DemoError('No hay un espacio disponible al que moverse.')
    const origin = this.pickSpot('OCCUPIED', from)
    if (!origin) throw new DemoError('No hay vehículos estacionados.')
    await this.relocate(origin, target, spotPose(spotById.get(target)!), true)
    return [origin, target]
  }

  private async relocate(origin: string, target: string, goal: Pose, changesSpot: boolean): Promise<void> {
    const actor = this.actorAt(origin)
    if (!actor) throw new DemoError(`No hay un vehículo en ${origin}.`)
    const epoch = this.epoch
    this.busy.add(origin).add(target)
    try {
      const plan = await requestManeuver({ kind: 'relocation', from: actor.rest, to: goal, parked: this.obstacles(actor.id) })
      if (epoch !== this.epoch) return
      if (!plan) throw new DemoError(`No hay una maniobra segura entre ${origin} y ${target}.`)
      const path = timePath(plan.path)
      const end = plan.path[plan.path.length - 1]!
      if (changesSpot) {
        const [cx, cy] = spotById.get(origin)!.position
        const clear = path.points.find((p) => Math.hypot(p.x - cx, p.y - cy) > 5.1)?.t ?? path.duration * 0.6
        simClock.after(clear + CONFIRM_DELAY, () => epoch === this.epoch && this.release(origin))
      }
      if (!(await this.run(actor.id, path, 'move', epoch))) return
      useVehicleStore.getState().patch(actor.id, { motion: null, spotId: changesSpot ? target : origin, rest: { x: goal.x, y: goal.y, heading: end.heading } })
      await simClock.sleep(CONFIRM_DELAY)
      if (epoch === this.epoch && changesSpot) this.occupy(target)
    } finally {
      if (epoch === this.epoch) {
        this.busy.delete(origin)
        this.busy.delete(target)
      }
    }
  }

  /** Un vehiculo se reacomoda invadiendo el espacio libre contiguo. */
  async simulateMisparked(): Promise<[string, string]> {
    this.assertIdle()
    if (this.alertsLog.some((alert) => alert.status === 'open' && alert.type === 'MISPARKED')) {
      throw new DemoError('Ya hay un caso abierto. Descártalo o confírmalo antes de simular otro.')
    }
    const pair = this.findPair()
    if (!pair) throw new DemoError('Hace falta un espacio libre junto a uno ocupado. Simula una salida primero.')
    const [occupied, free] = pair
    const spot = spotById.get(occupied)!
    const next = spotById.get(free)!
    const probe = spotPose(spot, { lateral: 1 })
    const toward = Math.hypot(probe.x - next.position[0], probe.y - next.position[1]) < Math.hypot(spot.position[0] - next.position[0], spot.position[1] - next.position[1]) ? 1 : -1
    const epoch = this.epoch
    await this.relocate(occupied, free, spotPose(spot, { lateral: toward * 1.12, skewDeg: toward * -3 }), false)
    if (epoch !== this.epoch) return pair
    const ids = [occupied, free].sort()
    this.update(free, { status: 'UNKNOWN', statusReason: 'occluded', availableSince: null })
    const now = new Date().toISOString()
    const alert: Alert = {
      id: `sim-alert-${this.epoch}-${this.sequence++}`,
      type: 'MISPARKED',
      spotIds: ids,
      cameraId: this.spots.get(occupied)!.cameraId,
      status: 'open',
      reviewState: 'possible',
      confidence: null,
      message: `Posible estacionamiento incorrecto entre ${ids[0]} y ${ids[1]}.`,
      createdAt: now,
      updatedAt: now,
      origin: 'simulated',
    }
    this.alertsLog.push(alert)
    this.sink?.apply({ type: 'alert.created', data: alert })
    this.emit('alert', occupied, alert.message)
    return pair
  }

  private findPair(): [string, string] | null {
    for (const free of this.spots.values()) {
      if (free.status !== 'AVAILABLE') continue
      const a = spotById.get(free.id)!
      for (const other of this.spots.values()) {
        const b = spotById.get(other.id)!
        const adjacent = a.zoneId === b.zoneId && a !== b && Math.hypot(a.position[0] - b.position[0], a.position[1] - b.position[1]) < a.size[0] * 1.3
        if (adjacent && other.status === 'OCCUPIED') return [other.id, free.id]
      }
    }
    return null
  }

  private resolveAlertsOf(spotId: string) {
    for (const alert of this.alertsLog) {
      if (alert.status === 'open' && alert.spotIds.includes(spotId)) void this.updateAlert(alert.id, 'resolved')
    }
  }

  /* --------------------------------------------------------- conexion */

  get isOffline() {
    return this.offline
  }

  simulateDisconnect(): void {
    if (this.busy.size > 0) throw new DemoError('Espera a que termine la maniobra en curso.')
    if (this.offline) return
    this.offline = true
    this.beforeOffline = new Map(this.spots)
    this.sink?.connection('disconnected', 'Pérdida de conexión simulada')
    for (const spot of this.spots.values()) {
      const next: SpotState = { ...spot, status: 'UNKNOWN', statusReason: 'camera_disconnected' }
      this.spots.set(spot.id, next)
      this.sink?.apply({ type: 'spot.updated', data: next })
    }
    this.emit('signal_lost', null, 'Se perdió la señal de las cámaras (simulado)')
  }

  simulateReconnect(): void {
    if (!this.offline) return
    this.offline = false
    for (const [id, spot] of this.beforeOffline) this.update(id, spot)
    this.sink?.connection('simulated')
    this.emit('signal_restored', null, 'Se restableció la señal de las cámaras (simulado)')
  }

  /* -------------------------------------------------------- consultas */

  private inRange(at: string, query: Partial<RangeQuery>) {
    const t = Date.parse(at)
    return (!query.from || t >= Date.parse(query.from)) && (!query.to || t < Date.parse(query.to))
  }

  private page<T>(items: T[], query: { limit?: number; offset?: number }): Page<T> {
    const offset = query.offset ?? 0
    return { items: items.slice(offset, offset + (query.limit ?? 50)), total: items.length }
  }

  async sessions(query: RangeQuery & { limit?: number; offset?: number }) {
    const items = this.sessionsLog
      .filter((s) => (this.inRange(s.startedAt, query) || (s.endedAt === null && Date.parse(query.to) > Date.now())) && (!query.zoneId || s.zoneId === query.zoneId) && (!query.spotId || s.spotId === query.spotId))
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
    return this.page(items, query)
  }

  async events(query: RangeQuery & { limit?: number; offset?: number; type?: string }) {
    const items = this.eventsLog
      .filter((e) => this.inRange(e.at, query) && (!query.zoneId || e.zoneId === query.zoneId) && (!query.spotId || e.spotId === query.spotId) && (!query.type || e.type === query.type))
      .sort((a, b) => b.at.localeCompare(a.at))
    return this.page(items, query)
  }

  async alerts(query: Partial<RangeQuery> & { status?: Alert['status'] }) {
    const items = this.alertsLog
      .filter((a) => this.inRange(a.createdAt, query) && (!query.status || a.status === query.status))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    return this.page(items, { limit: 100 })
  }

  async stats(query: RangeQuery) {
    return computeStats({ ...query, sessions: this.sessionsLog, alerts: this.alertsLog, spots: site.spots, now: Date.now(), origin: 'simulated' })
  }

  /* ---------------------------------------------------------- comandos */

  async setSpotStatus(spotId: string, status: ManualStatus) {
    if (this.busy.has(spotId)) throw new DemoError(`${spotId} tiene una maniobra en curso.`)
    const spot = this.spots.get(spotId)
    if (!spot) return
    if (status === 'AUTO') {
      const occupied = this.actorAt(spotId) !== undefined
      this.update(spotId, {
        status: occupied ? 'OCCUPIED' : 'AVAILABLE',
        statusReason: null,
        availableSince: occupied ? null : new Date().toISOString(),
      })
      this.emit('status_changed', spotId, `${spotId} vuelve al control automático`)
      return
    }
    if (this.actorAt(spotId)) throw new DemoError(`${spotId} está ocupado. Libéralo antes de cambiar su estado.`)
    this.update(spotId, { status, statusReason: 'manual', availableSince: null })
    this.emit('status_changed', spotId, `${spotId}: cambio manual de estado en ${zoneName(spot.zoneId)}`)
  }

  async updateAlert(alertId: string, status: 'dismissed' | 'confirmed' | 'resolved') {
    const alert = this.alertsLog.find((item) => item.id === alertId)
    if (!alert) return
    Object.assign(alert, { status, updatedAt: new Date().toISOString() })
    this.sink?.apply({ type: 'alert.updated', data: { ...alert } })
    for (const id of alert.spotIds) {
      const spot = this.spots.get(id)!
      const actor = this.actorAt(id)
      if (status === 'dismissed' && actor) {
        // Falso positivo: el vehiculo estaba bien estacionado, se muestra centrado
        const config = spotById.get(id)!
        const reversed = Math.cos(actor.rest.heading - spotPose(config).heading) < 0
        useVehicleStore.getState().patch(actor.id, { rest: spotPose(config, { reversed }) })
      }
      if (status !== 'confirmed' && spot.status === 'UNKNOWN' && spot.statusReason === 'occluded' && !actor) {
        this.update(id, { status: 'AVAILABLE', statusReason: null, availableSince: new Date().toISOString() })
      }
    }
  }

  async updateSettings(settings: Settings) {
    this.settings = structuredClone(settings)
    this.sink?.apply({ type: 'settings.updated', data: this.settings })
  }
}

export const demoSource = new DemoSource()
