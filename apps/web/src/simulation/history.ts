import { demoInitial, site } from '@/config/site'
import { addDays, localParts, zonedToUtc } from '@/lib/time'
import { seededRandom } from '@/lib/random'
import type { Alert, ParkingEvent, Session } from '@/types/domain'

/**
 * Historial inventado y determinista para la demo: rutina de un residencial (salidas por la manana,
 * regresos por la tarde). Todo lleva origin 'simulated' y nunca se guarda en la base de datos.
 */
export function simulatedHistory(now: number, days = 32): { sessions: Session[]; events: ParkingEvent[]; alerts: Alert[] } {
  const sessions: Session[] = []
  const today = localParts(now).date
  for (const spot of site.spots) {
    const initial = demoInitial.spots.find((item) => item.id === spot.id)
    // El historial termina donde empieza el estado inicial del espacio
    const cutoff = now - ((initial?.occupiedMinutes ?? initial?.availableMinutes ?? 0) + 25) * 60000
    for (let d = days; d >= 0; d--) {
      const date = addDays(today, -d)
      const random = seededRandom(`${spot.id}-${date}`)
      const weekday = new Date(`${date}T12:00:00Z`).getUTCDay()
      const weekend = weekday === 0 || weekday === 6
      const visits: [number, number][] = []
      // Visita breve a mediodia y pernocta: llega por la tarde y sale a la manana siguiente
      if (random() < (weekend ? 0.7 : 0.45)) visits.push([11.2 + random() * 2.2, 0.6 + random() * 1.7])
      if (random() < 0.88) {
        const arrival = 16.6 + random() * 3.6
        const tomorrowWeekend = weekday === 5 || weekday === 6
        const departure = 24 + (tomorrowWeekend ? 8.4 + random() * 2.2 : 6.2 + random() * 2.1)
        visits.push([arrival, departure - arrival])
      }
      visits.forEach(([startHour, hours], i) => {
        const start = zonedToUtc(date, Math.floor(startHour), Math.floor((startHour % 1) * 60)).getTime() + Math.floor(random() * 60) * 1000
        const next = visits[i + 1]
        const limit = next ? start + (next[0] - startHour) * 3600000 - 600000 : Infinity
        const end = Math.min(start + hours * 3600000, limit)
        if (end > cutoff || end <= start) return
        sessions.push({
          id: `sim-${spot.id}-${date}-${i}`,
          spotId: spot.id,
          zoneId: spot.zoneId,
          startedAt: new Date(start).toISOString(),
          endedAt: new Date(end).toISOString(),
          arrivalKnown: true,
          endReason: 'departure',
          durationSec: Math.round((end - start) / 1000),
          vehicleClass: 'car',
          origin: 'simulated',
        })
      })
    }
  }

  const alerts: Alert[] = []
  for (let d = days; d >= 1; d--) {
    const date = addDays(today, -d)
    const random = seededRandom(`alert-${date}`)
    if (random() > 0.24) continue
    const zone = random() > 0.5 ? 'A' : 'B'
    const n = 1 + Math.floor(random() * 3)
    const at = zonedToUtc(date, 17, Math.floor(random() * 59)).toISOString()
    const pair = [`${zone}-0${n}`, `${zone}-0${n + 1}`]
    alerts.push({
      id: `sim-alert-${date}`,
      type: 'MISPARKED',
      spotIds: pair,
      cameraId: null,
      status: random() > 0.45 ? 'dismissed' : 'confirmed',
      reviewState: random() > 0.5 ? 'possible' : 'pending_review',
      confidence: 0.5 + random() * 0.4,
      message: `Posible estacionamiento incorrecto entre ${pair[0]} y ${pair[1]}.`,
      createdAt: at,
      updatedAt: at,
      origin: 'simulated',
    })
  }

  const events: ParkingEvent[] = sessions.flatMap((s): ParkingEvent[] => [
    { id: `${s.id}-in`, at: s.startedAt, type: 'entry', spotId: s.spotId, zoneId: s.zoneId, message: `Entrada en ${s.spotId}`, origin: 'simulated' },
    { id: `${s.id}-out`, at: s.endedAt!, type: 'exit', spotId: s.spotId, zoneId: s.zoneId, message: `Salida de ${s.spotId}`, origin: 'simulated' },
  ])
  for (const alert of alerts) {
    events.push({ id: `${alert.id}-event`, at: alert.createdAt, type: 'alert', spotId: alert.spotIds[0]!, zoneId: alert.spotIds[0]![0]!, message: alert.message, origin: 'simulated' })
  }
  return { sessions, events, alerts }
}
