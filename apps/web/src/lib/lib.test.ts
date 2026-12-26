import { describe, expect, it } from 'vitest'
import type { Session } from '@/types/domain'
import { estimateAmount, formatMoney } from './billing'
import { isSimplePolygon, parseCalibration, polygonProblem } from './polygon'
import { computeStats } from './stats'
import { addDays, formatAgo, formatDuration, formatTimer, localParts, zonedToUtc } from './time'

describe('tiempo', () => {
  it('formatea cronómetros y duraciones', () => {
    expect(formatTimer(5076.9)).toBe('01:24:36')
    expect(formatTimer(-3)).toBe('00:00:00')
    expect(formatTimer(100 * 3600)).toBe('100:00:00')
    expect(formatDuration(8100)).toBe('2 h 15 min')
    expect(formatDuration(null)).toBe('Sin datos')
    expect(formatAgo(null, 0)).toBe('Sin lecturas todavía')
  })
  it('convierte entre UTC y la hora de Santo Domingo (UTC-4 todo el año)', () => {
    expect(localParts('2026-01-01T03:59:00Z')).toMatchObject({ date: '2025-12-31', hour: 23, minute: 59 })
    expect(zonedToUtc('2026-07-01').toISOString()).toBe('2026-07-01T04:00:00.000Z')
    expect(zonedToUtc('2026-12-01', 14, 35).toISOString()).toBe('2026-12-01T18:35:00.000Z')
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
  })
})

describe('facturación', () => {
  const billing = { enabled: true, currency: 'DOP', ratePerHour: 100, graceMinutes: 0 } as const
  it('no calcula nada mientras está apagada', () => {
    expect(estimateAmount(5076, { ...billing, enabled: false })).toBeNull()
  })
  it('cobra proporcional y respeta la cortesía', () => {
    expect(formatMoney(estimateAmount(5076, billing)!)).toBe('RD$ 141.00')
    expect(estimateAmount(600, { ...billing, graceMinutes: 15 })).toBe(0)
  })
})

describe('polígonos', () => {
  it('distingue polígonos simples de cruzados', () => {
    expect(isSimplePolygon([[0, 0], [1, 0], [1, 1], [0, 1]])).toBe(true)
    expect(isSimplePolygon([[0, 0], [1, 1], [1, 0], [0, 1]])).toBe(false)
    expect(polygonProblem([[0, 0], [1, 0]])).toMatch(/tres puntos/)
    expect(polygonProblem([[0, 0], [0.01, 0], [0.01, 0.01]])).toMatch(/pequeña/)
  })
  it('rechaza calibraciones importadas no válidas', () => {
    const ids = new Set(['A-01'])
    const file = (spots: unknown) => JSON.stringify({ spots })
    const square = [[0.1, 0.1], [0.4, 0.1], [0.4, 0.4], [0.1, 0.4]]
    expect(parseCalibration(file([{ spotId: 'A-01', polygon: square }]), 'cam-01', ids).spots).toHaveLength(1)
    expect(() => parseCalibration('{', 'cam-01', ids)).toThrow(/JSON/)
    expect(() => parseCalibration(file([{ spotId: 'Z-99', polygon: square }]), 'cam-01', ids)).toThrow(/Z-99/)
    expect(() => parseCalibration(file([{ spotId: 'A-01', polygon: [[0, 0], [2, 0], [1, 1]] }]), 'cam-01', ids)).toThrow(/entre 0 y 1/)
  })
})

describe('estadísticas', () => {
  const spots = [{ id: 'A-01', zoneId: 'A' }, { id: 'B-01', zoneId: 'B' }]
  const session = (patch: Partial<Session>): Session => ({
    id: Math.random().toString(),
    spotId: 'A-01',
    zoneId: 'A',
    startedAt: '2026-05-10T12:00:00Z',
    endedAt: '2026-05-10T14:00:00Z',
    arrivalKnown: true,
    endReason: 'departure',
    durationSec: 7200,
    vehicleClass: 'car',
    origin: 'simulated',
    ...patch,
  })
  const day = { from: '2026-05-10T04:00:00Z', to: '2026-05-11T04:00:00Z' }
  const base = { alerts: [], spots, now: Date.parse('2026-05-12T00:00:00Z'), origin: 'simulated' as const, ...day }

  it('calcula ocupación sobre el tiempo y los espacios observados', () => {
    const stats = computeStats({ ...base, sessions: [session({})] })
    expect(stats.occupancyPct).toBeCloseTo((2 / 48) * 100)
    expect(stats.hourly[8]).toMatchObject({ entries: 1, avgOccupied: 1 })
    expect(stats.byZone.find((zone) => zone.zoneId === 'B')!.occupancyPct).toBe(0)
  })
  it('no cuenta como entrada una llegada que no se vio', () => {
    const stats = computeStats({ ...base, sessions: [session({ arrivalKnown: false })] })
    expect(stats.entries).toBe(0)
    expect(stats.avgDurationSec).toBeNull()
    expect(stats.occupancyPct).toBeGreaterThan(0)
  })
  it('no divide entre cero en un rango futuro', () => {
    const stats = computeStats({ ...base, sessions: [], from: '2030-01-01T04:00:00Z', to: '2030-01-02T04:00:00Z' })
    expect(stats.occupancyPct).toBeNull()
    expect(stats.daily).toEqual([])
  })
})
