import type { Alert, Origin, Session, Stats } from '@/types/domain'
import { addDays, localParts, zonedToUtc } from './time'

interface StatsInput {
  sessions: Session[]
  alerts: Alert[]
  spots: { id: string; zoneId: string }[]
  from: string
  to: string
  zoneId?: string | null
  now: number
  origin: Origin
}

const mean = (values: number[]) => (values.length === 0 ? null : values.reduce((a, b) => a + b, 0) / values.length)

/** Mismos calculos que GET /stats, para que Demo y En vivo se lean igual. */
export function computeStats({ sessions, alerts, spots, from, to, zoneId, now, origin }: StatsInput): Stats {
  const start = Date.parse(from)
  const end = Math.min(Date.parse(to), now)
  const scope = spots.filter((spot) => !zoneId || spot.zoneId === zoneId)
  const ids = new Set(scope.map((spot) => spot.id))
  const span = Math.max(0, end - start)
  const relevant = sessions.filter(
    (s) => ids.has(s.spotId) && Date.parse(s.startedAt) < end && (s.endedAt === null || Date.parse(s.endedAt) > start),
  )
  const inside = (at: string | null) => at !== null && Date.parse(at) >= start && Date.parse(at) < end
  const overlap = (s: Session, a: number, b: number) =>
    Math.max(0, Math.min(s.endedAt ? Date.parse(s.endedAt) : now, b) - Math.max(Date.parse(s.startedAt), a))
  // Una sesion cuya llegada no se vio no cuenta como entrada ni aporta una duracion fiable
  const entries = relevant.filter((s) => s.arrivalKnown && inside(s.startedAt))
  const closed = relevant.filter((s) => s.arrivalKnown && inside(s.endedAt) && s.durationSec !== null)
  const share = (list: Session[], count: number, a = start, b = end) =>
    b > a && count > 0 ? Math.min(100, (list.reduce((sum, s) => sum + overlap(s, a, b), 0) / ((b - a) * count)) * 100) : null

  const hourly = Array.from({ length: 24 }, (_, hour) => ({ hour, entries: 0, avgOccupied: 0 }))
  for (const s of entries) hourly[localParts(s.startedAt).hour]!.entries++
  const occupied = new Float64Array(24)
  const observed = new Float64Array(24)
  const HOUR = 3600000
  for (let t = Math.floor(start / HOUR) * HOUR; t < end; t += HOUR) {
    const a = Math.max(t, start)
    const b = Math.min(t + HOUR, end)
    const { hour } = localParts(a)
    observed[hour]! += b - a
    for (const s of relevant) occupied[hour]! += overlap(s, a, b)
  }
  hourly.forEach((row, i) => {
    row.avgOccupied = observed[i]! > 0 ? occupied[i]! / observed[i]! : 0
  })

  const daily: Stats['daily'] = []
  if (span > 0) {
    const last = localParts(end - 1).date
    for (let date = localParts(start).date; date <= last; date = addDays(date, 1)) {
      const a = Math.max(start, zonedToUtc(date).getTime())
      const b = Math.min(end, zonedToUtc(addDays(date, 1)).getTime())
      daily.push({
        date,
        entries: entries.filter((s) => localParts(s.startedAt).date === date).length,
        occupancyPct: share(relevant, scope.length, a, b),
      })
    }
  }

  const zones = [...new Set(scope.map((spot) => spot.zoneId))]
  const alertsInRange = alerts.filter((a) => inside(a.createdAt) && (!zoneId || a.spotIds.some((id) => ids.has(id))))
  return {
    from,
    to,
    zoneId: zoneId ?? null,
    origin,
    entries: entries.length,
    exits: relevant.filter((s) => s.endReason === 'departure' && inside(s.endedAt)).length,
    activeSessions: relevant.filter((s) => s.endedAt === null).length,
    avgDurationSec: mean(closed.map((s) => s.durationSec!)),
    occupancyPct: share(relevant, scope.length),
    hourly,
    daily,
    byZone: zones.map((id) => ({
      zoneId: id,
      entries: entries.filter((s) => s.zoneId === id).length,
      avgDurationSec: mean(closed.filter((s) => s.zoneId === id).map((s) => s.durationSec!)),
      occupancyPct: share(relevant.filter((s) => s.zoneId === id), scope.filter((spot) => spot.zoneId === id).length),
    })),
    turnover: scope.map((spot) => {
      const own = entries.filter((s) => s.spotId === spot.id)
      return {
        spotId: spot.id,
        zoneId: spot.zoneId,
        sessions: own.length,
        avgDurationSec: mean(closed.filter((s) => s.spotId === spot.id).map((s) => s.durationSec!)),
      }
    }),
    alerts: {
      total: alertsInRange.length,
      open: alertsInRange.filter((a) => a.status === 'open').length,
      dismissed: alertsInRange.filter((a) => a.status === 'dismissed').length,
      confirmed: alertsInRange.filter((a) => a.status === 'confirmed').length,
    },
  }
}
