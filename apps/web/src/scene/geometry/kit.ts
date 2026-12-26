import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

/** Agrupa piezas por material para emitir una sola malla por material y edificio. */
export class GeometryBucket<K extends string> {
  private readonly parts = new Map<K, THREE.BufferGeometry[]>()
  /** Transformacion aplicada a todo lo que se agrega (marco local de una fachada, por ejemplo). */
  frame = new THREE.Matrix4()

  add(key: K, geometry: THREE.BufferGeometry, local?: THREE.Matrix4): this {
    let part = geometry.index ? geometry.toNonIndexed() : geometry
    for (const name of Object.keys(part.attributes)) {
      if (name !== 'position' && name !== 'normal' && name !== 'uv' && name !== 'color') part.deleteAttribute(name)
    }
    if (part === geometry && geometry.userData.shared) part = geometry.clone()
    if (local) part.applyMatrix4(local)
    part.applyMatrix4(this.frame)
    const list = this.parts.get(key)
    if (list) list.push(part)
    else this.parts.set(key, [part])
    return this
  }

  /** Sin `metricUv` se ahorra el calculo en piezas que no llevan textura. */
  build(metricUv = true): Map<K, THREE.BufferGeometry> {
    const merged = new Map<K, THREE.BufferGeometry>()
    for (const [key, list] of this.parts) {
      const withColor = list.some((part) => part.attributes.color)
      for (const part of list) {
        if (withColor && !part.attributes.color) {
          part.setAttribute(
            'color',
            new THREE.BufferAttribute(new Float32Array(part.attributes.position!.count * 3).fill(1), 3),
          )
        }
      }
      const geometry = mergeGeometries(list, false)
      if (!geometry) throw new Error(`No se pudo unir la geometría "${key}"`)
      if (metricUv) applyMetricUv(geometry)
      merged.set(key, geometry)
      for (const part of list) part.dispose()
    }
    this.parts.clear()
    return merged
  }
}

/** UV en metros por proyeccion dominante: la textura conserva su escala en cualquier pieza. */
export function applyMetricUv(geometry: THREE.BufferGeometry): void {
  const position = geometry.attributes.position!
  const normal = geometry.attributes.normal!
  const uv = new Float32Array(position.count * 2)
  for (let i = 0; i < position.count; i++) {
    const nx = Math.abs(normal.getX(i))
    const ny = Math.abs(normal.getY(i))
    const nz = Math.abs(normal.getZ(i))
    const x = position.getX(i)
    const y = position.getY(i)
    const z = position.getZ(i)
    if (ny >= nx && ny >= nz) uv.set([x, z], i * 2)
    else if (nx >= nz) uv.set([z, y], i * 2)
    else uv.set([x, y], i * 2)
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
}

const matrix = new THREE.Matrix4()
const quaternion = new THREE.Quaternion()
const euler = new THREE.Euler()
const vPosition = new THREE.Vector3()
const vScale = new THREE.Vector3()

export function trs(x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1): THREE.Matrix4 {
  return matrix.compose(
    vPosition.set(x, y, z),
    quaternion.setFromEuler(euler.set(rx, ry, rz)),
    vScale.set(sx, sy, sz),
  )
}

/** Caja definida por limites, que es como se razona sobre planos y alzados. */
export function boxAt(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): THREE.BufferGeometry {
  const geometry = new THREE.BoxGeometry(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0))
  geometry.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)
  return geometry
}

export function rectPath(x0: number, x1: number, y0: number, y1: number): THREE.Path {
  const path = new THREE.Path()
  path.moveTo(x0, y0).lineTo(x0, y1).lineTo(x1, y1).lineTo(x1, y0).closePath()
  return path
}

export function rectShape(x0: number, x1: number, y0: number, y1: number): THREE.Shape {
  const shape = new THREE.Shape()
  shape.moveTo(x0, y0).lineTo(x1, y0).lineTo(x1, y1).lineTo(x0, y1).closePath()
  return shape
}

export function roundedRectShape(w: number, h: number, r: number): THREE.Shape {
  const x = -w / 2
  const y = -h / 2
  const shape = new THREE.Shape()
  shape.moveTo(x + r, y).lineTo(x + w - r, y).quadraticCurveTo(x + w, y, x + w, y + r)
  shape.lineTo(x + w, y + h - r).quadraticCurveTo(x + w, y + h, x + w - r, y + h)
  shape.lineTo(x + r, y + h).quadraticCurveTo(x, y + h, x, y + h - r)
  shape.lineTo(x, y + r).quadraticCurveTo(x, y, x + r, y)
  return shape
}

/** Triangulos sueltos con normales planas y color opcional por vertice. */
export function trianglesGeometry(points: number[][], colors?: number[]): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(points.flat()), 3))
  geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(points.length * 2), 2))
  if (colors) {
    const rgb = new Float32Array(points.length * 3)
    colors.forEach((value, i) => rgb.fill(value, i * 3, i * 3 + 3))
    geometry.setAttribute('color', new THREE.BufferAttribute(rgb, 3))
  }
  geometry.computeVertexNormals()
  return geometry
}

export { seededRandom } from '@/lib/random'
