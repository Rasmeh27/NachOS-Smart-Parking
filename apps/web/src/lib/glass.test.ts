import { describe, expect, it } from 'vitest'
import { displacementMap } from './glass'

describe('mapa de refracción', () => {
  const [w, h] = [80, 60]
  const map = displacementMap(w, h, 16, 12)
  const at = (x: number, y: number) => [map[(y * w + x) * 4]!, map[(y * w + x) * 4 + 1]!]

  it('no desplaza el centro, donde va el texto', () => expect(at(40, 30)).toEqual([128, 128]))
  it('en cada borde desplaza hacia el interior y de forma simétrica', () => {
    expect(at(0, 30)[0]).toBeGreaterThan(200)
    expect(at(79, 30)[0]).toBeLessThan(60)
    expect(at(40, 0)[1]).toBeGreaterThan(200)
    expect(at(0, 30)[0]! + at(79, 30)[0]!).toBeCloseTo(256, -1)
  })
})
