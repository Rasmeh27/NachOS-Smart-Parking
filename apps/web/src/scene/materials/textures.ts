import * as THREE from 'three'

/** Texturas generadas al vuelo: sin descargas, sin licencias de terceros y repetibles sin costuras. */

function valueNoise(size: number, cells: number, random: () => number): Float32Array {
  const grid = new Float32Array(cells * cells)
  for (let i = 0; i < grid.length; i++) grid[i] = random()
  const out = new Float32Array(size * size)
  for (let y = 0; y < size; y++) {
    const gy = (y / size) * cells
    const y0 = Math.floor(gy)
    const fy = gy - y0
    const sy = fy * fy * (3 - 2 * fy)
    for (let x = 0; x < size; x++) {
      const gx = (x / size) * cells
      const x0 = Math.floor(gx)
      const fx = gx - x0
      const sx = fx * fx * (3 - 2 * fx)
      const x1 = (x0 + 1) % cells
      const y1 = (y0 + 1) % cells
      const a = grid[y0 * cells + x0]!
      const b = grid[y0 * cells + x1]!
      const c = grid[y1 * cells + x0]!
      const d = grid[y1 * cells + x1]!
      out[y * size + x] = a + (b - a) * sx + (c - a + (a - b - c + d) * sx) * sy
    }
  }
  return out
}

function layeredHeight(size: number, layers: [cells: number, weight: number][], seed: number): Float32Array {
  let state = seed
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
  const out = new Float32Array(size * size)
  for (const [cells, weight] of layers) {
    const layer = valueNoise(size, cells, random)
    for (let i = 0; i < out.length; i++) out[i]! += layer[i]! * weight
  }
  return out
}

function normalMapFromHeight(height: Float32Array, size: number, strength: number): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const left = height[y * size + ((x - 1 + size) % size)]!
      const right = height[y * size + ((x + 1) % size)]!
      const up = height[((y - 1 + size) % size) * size + x]!
      const down = height[((y + 1) % size) * size + x]!
      const nx = (left - right) * strength
      const ny = (up - down) * strength
      const inv = 1 / Math.hypot(nx, ny, 1)
      const i = (y * size + x) * 4
      data[i] = (nx * inv * 0.5 + 0.5) * 255
      data[i + 1] = (ny * inv * 0.5 + 0.5) * 255
      data[i + 2] = (inv * 0.5 + 0.5) * 255
      data[i + 3] = 255
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.magFilter = THREE.LinearFilter
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.anisotropy = 8
  texture.needsUpdate = true
  return texture
}

const cache = new Map<string, THREE.Texture>()

function cached<T extends THREE.Texture>(key: string, create: () => T): T {
  const existing = cache.get(key)
  if (existing) return existing as T
  const texture = create()
  cache.set(key, texture)
  return texture
}

export const stuccoNormal = () =>
  cached('stucco', () => {
    const texture = normalMapFromHeight(layeredHeight(256, [[12, 0.5], [40, 0.35], [110, 0.35]], 7), 256, 2.2)
    texture.repeat.set(0.7, 0.7)
    return texture
  })

export const asphaltNormal = () =>
  cached('asphalt', () => {
    const texture = normalMapFromHeight(layeredHeight(512, [[24, 0.3], [128, 0.55], [256, 0.6]], 21), 512, 2.6)
    texture.repeat.set(0.55, 0.55)
    return texture
  })

export const concreteNormal = () =>
  cached('concrete', () => {
    const texture = normalMapFromHeight(layeredHeight(256, [[8, 0.4], [64, 0.25], [128, 0.2]], 33), 256, 1.4)
    texture.repeat.set(0.6, 0.6)
    return texture
  })

export const fabricNormal = () =>
  cached('fabric', () => {
    const size = 128
    const height = new Float32Array(size * size)
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        height[y * size + x] =
          Math.sin((x / size) * Math.PI * 32) * 0.12 + Math.sin((y / size) * Math.PI * 32) * 0.12
      }
    }
    const texture = normalMapFromHeight(height, size, 1.2)
    texture.repeat.set(3, 3)
    return texture
  })
