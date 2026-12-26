import { describe, expect, it } from 'vitest'
import type { SpotState } from '@/types/domain'
import { DEFAULT_SETTINGS, OFFLINE_VISION } from '@/simulation/demoSource'
import { pendingSpots, reduceMessage, summarize, useParkingStore } from './parkingStore'

const spot = (id: string, status: SpotState['status']): SpotState => ({ ...pendingSpots()['A-01']!, id, code: id, status })

describe('resumen', () => {
  it('calcula la ocupación solo sobre espacios evaluables', () => {
    const summary = summarize([spot('A-01', 'OCCUPIED'), spot('A-02', 'AVAILABLE'), spot('A-03', 'UNKNOWN'), spot('A-04', 'BLOCKED')])
    expect(summary).toMatchObject({ available: 1, occupied: 1, unknown: 1, restricted: 1, occupancyPct: 50 })
  })
  it('sin lecturas no inventa un porcentaje ni disponibilidad', () => {
    const summary = summarize(Object.values(pendingSpots()))
    expect(summary).toMatchObject({ available: 0, occupancyPct: null })
  })
})

describe('mensajes', () => {
  const state = useParkingStore.getState()
  it('un snapshot parcial deja el resto por verificar', () => {
    const next = reduceMessage(state, { type: 'snapshot', data: { spots: [spot('A-01', 'AVAILABLE')], alerts: [], vision: OFFLINE_VISION, settings: DEFAULT_SETTINGS } })
    expect(next.spots!['A-01']!.status).toBe('AVAILABLE')
    expect(next.spots!['B-04']!.status).toBe('UNKNOWN')
  })
  it('ignora espacios que no están en el escenario', () => {
    expect(reduceMessage(state, { type: 'spot.updated', data: spot('Z-01', 'AVAILABLE') })).toEqual({})
  })
})
