import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { site } from '@/config/site'
import { seededRandom } from '../geometry/kit'
import { blossomGeometry, palmCrownGeometry, palmTrunkGeometry, shrubGeometry, tropicalGeometry } from './plants'

interface Placement {
  x: number
  y: number
  z: number
  scale: number
  stretch: number
  yaw: number
  color: string
}

type Species = 'shrubA' | 'shrubB' | 'tropicalA' | 'tropicalB' | 'blossom'

const GREENS = ['#5f8a45', '#6c9a4b', '#4f7d43', '#7da255', '#568548']
const TROPICAL = ['#6f9c4a', '#4e8450', '#8fae58', '#7a4a4f', '#5d9156']
const FLOWERS = ['#e58aa2', '#f1b4c2', '#e9674d', '#f3cf6a']

function scatter(): Record<Species, Placement[]> {
  const random = seededRandom('vegetation-v1')
  const out: Record<Species, Placement[]> = { shrubA: [], shrubB: [], tropicalA: [], tropicalB: [], blossom: [] }
  const pick = <T,>(list: readonly T[]) => list[Math.floor(random() * list.length)]!
  const place = (species: Species, x: number, y: number, z: number, scale: number, color: string) => {
    const item = { x, y, z, scale, stretch: 0.85 + random() * 0.35, yaw: random() * Math.PI * 2, color }
    out[species].push(item)
    return item
  }
  const flower = (host: Placement) => out.blossom.push({ ...host, color: pick(FLOWERS) })

  for (const planter of site.ground.planters) {
    if (planter.plants === 'none') continue
    const [x0, x1] = planter.x
    const [z0, z1] = planter.z
    const alongZ = z1 - z0 > x1 - x0
    const length = alongZ ? z1 - z0 : x1 - x0
    const across = alongZ ? (x0 + x1) / 2 : (z0 + z1) / 2
    const depth = alongZ ? x1 - x0 : z1 - z0
    const step = planter.plants === 'hedge' ? 0.52 : 0.66
    const count = Math.max(2, Math.floor((length - 0.5) / step))
    for (let i = 0; i <= count; i++) {
      const at = (alongZ ? z0 : x0) + 0.32 + ((length - 0.64) * i) / count + (random() - 0.5) * 0.12
      const off = across + (random() - 0.5) * (depth - 0.75)
      const x = alongZ ? off : at
      const z = alongZ ? at : off
      const y = 0.2
      if (planter.plants === 'hedge') {
        const host = place(i % 2 ? 'shrubA' : 'shrubB', x, y, z, 0.62 + random() * 0.18, pick(GREENS))
        if (random() > 0.8) flower(host)
      } else if (planter.plants === 'flowers') {
        flower(place('shrubB', x, y, z, 0.6 + random() * 0.2, pick(GREENS)))
      } else if (planter.plants === 'tropical') {
        if (i % 3 === 0) place('tropicalA', x, y, z, 0.75 + random() * 0.4, pick(TROPICAL))
        else if (i % 3 === 1) place('shrubA', x, y, z, 0.5 + random() * 0.2, pick(GREENS))
        else place('tropicalB', x, y, z, 0.6 + random() * 0.35, pick(TROPICAL))
      } else {
        const species = pick(['shrubA', 'shrubB', 'tropicalA', 'tropicalB'] as const)
        const host = place(species, x, y, z, 0.55 + random() * 0.3, pick(species.startsWith('shrub') ? GREENS : TROPICAL))
        if (species === 'shrubB') flower(host)
      }
    }
  }

  for (const lawn of site.ground.lawns) {
    const area = (lawn.x[1] - lawn.x[0]) * (lawn.z[1] - lawn.z[0])
    for (let i = 0; i < area / 3.4; i++) {
      const edge = random()
      const x = lawn.x[0] + 0.8 + random() * (lawn.x[1] - lawn.x[0] - 1.6)
      const z = edge > 0.5 ? lawn.z[1] - 0.8 - random() * 1.2 : lawn.z[0] + 0.8 + random() * (lawn.z[1] - lawn.z[0] - 1.6)
      const species = pick(['shrubA', 'shrubB', 'tropicalA', 'tropicalB', 'shrubA'] as const)
      const host = place(species, x, 0.05, z, 0.7 + random() * 0.6, pick(species.startsWith('shrub') ? GREENS : TROPICAL))
      if (species === 'shrubB' && random() > 0.5) flower(host)
    }
  }
  for (const palm of site.props.palms) {
    for (let i = 0; i < 4; i++) {
      const angle = random() * Math.PI * 2
      place('tropicalB', palm.position[0] + Math.cos(angle) * 0.45, 0.12, palm.position[1] + Math.sin(angle) * 0.45, 0.5 + random() * 0.2, pick(TROPICAL))
    }
  }
  return out
}

function Species({ geometry, material, items }: { geometry: THREE.BufferGeometry; material: THREE.Material; items: Placement[] }) {
  const ref = useRef<THREE.InstancedMesh>(null)
  useLayoutEffect(() => {
    const mesh = ref.current
    if (!mesh) return
    const dummy = new THREE.Object3D()
    const color = new THREE.Color()
    items.forEach((item, i) => {
      dummy.position.set(item.x, item.y, item.z)
      dummy.rotation.set(0, item.yaw, 0)
      dummy.scale.set(item.scale, item.scale * item.stretch, item.scale)
      dummy.updateMatrix()
      mesh.setMatrixAt(i, dummy.matrix)
      mesh.setColorAt(i, color.set(item.color))
    })
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    mesh.computeBoundingSphere()
  }, [items])
  return <instancedMesh ref={ref} args={[geometry, material, items.length]} castShadow receiveShadow raycast={() => null} />
}

export function Vegetation() {
  const items = useMemo(scatter, [])
  const assets = useMemo(() => {
    const leaf = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, side: THREE.DoubleSide })
    return {
      leaf,
      blossomMaterial: new THREE.MeshStandardMaterial({ roughness: 0.7 }),
      trunkMaterial: new THREE.MeshStandardMaterial({ color: '#a08f7a', roughness: 0.95 }),
      frond: new THREE.MeshStandardMaterial({ color: '#6f9a4c', vertexColors: true, roughness: 0.75, side: THREE.DoubleSide }),
      shrubA: shrubGeometry('shrub-a', 460),
      shrubB: shrubGeometry('shrub-b', 420),
      tropicalA: tropicalGeometry('tropical-a', 17, 0.95),
      tropicalB: tropicalGeometry('tropical-b', 13, 0.7),
      blossom: blossomGeometry('blossom', 20),
      crown: palmCrownGeometry('palm', 17),
      trunk: palmTrunkGeometry(),
    }
  }, [])
  useEffect(() => () => Object.values(assets).forEach((asset) => asset.dispose()), [assets])

  return (
    <group name="vegetation">
      {(['shrubA', 'shrubB', 'tropicalA', 'tropicalB'] as const).map((key) => (
        <Species key={key} geometry={assets[key]} material={assets.leaf} items={items[key]} />
      ))}
      <Species geometry={assets.blossom} material={assets.blossomMaterial} items={items.blossom} />
      {site.props.palms.map(({ position: [x, z], height }, i) => (
        <group key={i} position={[x, 0.05, z]} rotation-y={i * 2.1}>
          <mesh geometry={assets.trunk} material={assets.trunkMaterial} scale={[1.1, height, 1.1]} castShadow receiveShadow raycast={() => null} />
          <mesh geometry={assets.crown} material={assets.frond} position={[0.17, height - 0.05, 0]} scale={0.78 + height * 0.045} castShadow receiveShadow raycast={() => null} />
        </group>
      ))}
    </group>
  )
}
