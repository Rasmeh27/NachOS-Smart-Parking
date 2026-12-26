import { site } from '@/config/site'

const TZ = site.timezone
const clock = new Intl.DateTimeFormat('es-DO', { timeZone: TZ, hour: 'numeric', minute: '2-digit', hour12: true })
const dayMonth = new Intl.DateTimeFormat('es-DO', { timeZone: TZ, day: 'numeric', month: 'short' })
const parts = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})

export interface LocalParts {
  date: string
  hour: number
  minute: number
  second: number
}

export function localParts(at: Date | string | number): LocalParts {
  const map: Record<string, string> = {}
  for (const part of parts.formatToParts(new Date(at))) map[part.type] = part.value
  return { date: `${map.year}-${map.month}-${map.day}`, hour: +map.hour!, minute: +map.minute!, second: +map.second! }
}

/** Instante UTC de una fecha y hora local del residencial. */
export function zonedToUtc(date: string, hour = 0, minute = 0): Date {
  const guess = new Date(`${date}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00Z`)
  const seen = localParts(guess)
  const asUtc = Date.parse(`${seen.date}T${String(seen.hour).padStart(2, '0')}:${String(seen.minute).padStart(2, '0')}:00Z`)
  return new Date(guess.getTime() + (guess.getTime() - asUtc))
}

export const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T12:00:00Z`) + days * 86400000).toISOString().slice(0, 10)

export const formatClock = (at: Date | string | number) => clock.format(new Date(at)).replace(/\u202f/g, ' ')
export const formatDay = (at: Date | string | number) => dayMonth.format(new Date(at))

export function formatDayTime(at: Date | string | number): string {
  const today = localParts(Date.now()).date
  const { date } = localParts(at)
  const label = date === today ? 'Hoy' : date === addDays(today, -1) ? 'Ayer' : formatDay(at)
  return `${label}, ${formatClock(at)}`
}

/** 01:24:36 para cronometros. */
export function formatTimer(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`
}

/** "2 h 15 min" para resumenes. */
export function formatDuration(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) return 'Sin datos'
  const minutes = Math.round(seconds / 60)
  if (minutes < 1) return `${Math.round(seconds)} s`
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  if (hours >= 48) return `${Math.floor(hours / 24)} d ${hours % 24} h`
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`
}

export function formatAgo(at: string | null, now: number): string {
  if (!at) return 'Sin lecturas todavía'
  const seconds = Math.max(0, Math.round((now - Date.parse(at)) / 1000))
  if (seconds < 2) return 'Ahora mismo'
  if (seconds < 60) return `Hace ${seconds} segundos`
  return `Hace ${formatDuration(seconds)}`
}

export const elapsedSeconds = (from: string | null, now: number) =>
  from ? Math.max(0, (now - Date.parse(from)) / 1000) : 0
