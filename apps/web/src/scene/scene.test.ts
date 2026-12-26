import { describe, expect, it } from 'vitest'
import { site, validateSite } from '@/config/site'
import { occlusionRatio, spotSamples } from './buildings/occlusion'
import { fitDistance, shortestAngle } from './cameras/shots'
import { projectSpot } from './cameras/virtualFeed'
import { CAR_SPECS, curve } from './vehicles/specs'

const building = (id: string) => site.buildings.find((item) => item.id === id)!

describe('configuración del residencial', () => {
  it('es coherente', () => expect(validateSite(site)).toEqual([]))
  it('detecta referencias rotas', () => {
    const broken = structuredClone(site)
    broken.spots[0]!.zoneId = 'Z'
    broken.spots[1]!.id = broken.spots[2]!.id
    expect(validateSite(broken)).toHaveLength(2)
  })
})

describe('oclusión', () => {
  const samples = site.spots.flatMap(spotSamples)
  it('desde el suroeste estorban el edificio sur y el oeste, no el norte ni el este', () => {
    const camera = { x: -36, y: 46, z: 50 }
    expect(occlusionRatio(camera, samples, building('norte'))).toBe(0)
    expect(occlusionRatio(camera, samples, building('este'))).toBe(0)
    expect(occlusionRatio({ x: -45, y: 26, z: 10 }, samples, building('oeste'))).toBeGreaterThan(0.2)
    expect(occlusionRatio({ x: 0, y: 22, z: 48 }, samples, building('sur'))).toBeGreaterThan(0.2)
  })
  it('en vista cenital nada estorba', () => {
    for (const item of site.buildings) expect(occlusionRatio({ x: 0, y: 80, z: 0 }, samples, item)).toBe(0)
  })
})

describe('cámara', () => {
  const none = { top: 0, right: 0, bottom: 0, left: 0 }
  it('se aleja cuando los paneles reducen el área libre', () => {
    expect(fitDistance(20, 30, 1920, 1080, { ...none, left: 700 })).toBeGreaterThan(fitDistance(20, 30, 1920, 1080, none))
  })
  it('gira por el camino corto', () => {
    expect(shortestAngle(170, -170)).toBe(20)
    expect(shortestAngle(-170, 170)).toBe(-20)
  })
  it('cada espacio cae dentro de la imagen de su cámara simulada', () => {
    for (const spot of site.spots) {
      const cameraId = site.zones.find((zone) => zone.id === spot.zoneId)!.cameraId
      expect(projectSpot(cameraId, spot.id), spot.id).not.toBeNull()
    }
  })
})

describe('vehículos', () => {
  it.each(Object.entries(CAR_SPECS))('%s tiene proporciones coherentes', (_, spec) => {
    const roof = curve(spec.roofline)
    const belt = curve(spec.belt)
    for (let x = -spec.length / 2; x <= spec.length / 2; x += 0.1) expect(roof(x)).toBeGreaterThan(belt(x))
    expect(spec.width).toBeLessThan(1.95)
    expect(spec.length).toBeLessThan(5)
    expect(spec.wheel.radius).toBeLessThan(spec.wheel.arch)
  })
})
