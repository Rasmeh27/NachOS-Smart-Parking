import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { site } from '@/config/site'
import { useSceneStore } from '@/stores/sceneStore'
import { useSelectionStore } from '@/stores/selectionStore'
import type { BuildingConfig } from '@/types/site'
import { createBuildingMaterials, type BuildingMaterialKey } from '../materials/surface'
import { cutHandles, type CutHandle } from '../cameras/virtualFeed'
import { clampDelta, requestFrame, requestShadows } from '../runtime'
import { buildBuilding } from './buildBuilding'
import { occlusionRatio, spotSamples, type Vec3 } from './occlusion'

const HIDDEN_CUT = 0.42
/** Espacios y superficie del patio: un edificio que tapa el patio estorba aunque los espacios se vean. */
const courtyard = site.traffic.drivable[site.traffic.drivable.length - 1]!
const allSamples: Vec3[] = [
  ...site.spots.flatMap(spotSamples),
  ...[0.12, 0.37, 0.63, 0.88].flatMap((u) =>
    [0.1, 0.37, 0.63, 0.9].map((v) => ({
      x: courtyard.x[0] + (courtyard.x[1] - courtyard.x[0]) * u,
      y: 0,
      z: courtyard.z[0] + (courtyard.z[1] - courtyard.z[0]) * v,
    })),
  ),
]
const samplesBySpot = new Map(site.spots.map((spot) => [spot.id, spotSamples(spot)]))

const NO_SHADOW_CAST = new Set<BuildingMaterialKey>(['glass', 'planFloor'])

export function Building({ config }: { config: BuildingConfig }) {
  const camera = useThree((state) => state.camera)
  const model = useMemo(() => buildBuilding(config), [config])
  const clip = useMemo(() => new THREE.Plane(new THREE.Vector3(0, -1, 0), 100), [])
  const materials = useMemo(
    () => createBuildingMaterials(site.palette, site.palette[config.awning], clip),
    [config.awning, clip],
  )
  const interiorRef = useRef<THREE.Group>(null)
  const capRef = useRef<THREE.Mesh>(null)
  const floorRef = useRef<THREE.Mesh>(null)
  /** 1 = completo, 0 = cortado. */
  const openness = useRef({ value: 1, target: 1, cut: config.cutHeight })

  useEffect(
    () => () => {
      for (const geometry of model.geometries.values()) geometry.dispose()
      for (const geometry of model.interior.values()) geometry.dispose()
      model.sectionCap.dispose()
      model.sectionFloor.dispose()
      for (const material of Object.values(materials)) material.dispose()
    },
    [model, materials],
  )

  useEffect(() => {
    const handle: CutHandle = {
      open: () => {
        const parts = [interiorRef.current, capRef.current, floorRef.current].filter((part) => part !== null)
        const before = { constant: clip.constant, visible: parts.map((part) => part.visible) }
        clip.constant = model.height + 5
        for (const part of parts) part.visible = false
        return () => {
          clip.constant = before.constant
          parts.forEach((part, i) => (part.visible = before.visible[i]!))
        }
      },
    }
    cutHandles.add(handle)
    return () => {
      cutHandles.delete(handle)
    }
  }, [clip, model])

  useFrame((_, rawDelta) => {
    const state = openness.current
    const mode = useSceneStore.getState().buildingMode
    const selected = useSelectionStore.getState().selectedId

    if (mode === 'hidden') {
      state.target = 0
      state.cut = HIDDEN_CUT
    } else if (mode === 'full') {
      state.target = 1
    } else {
      state.cut = config.cutHeight
      const focus = selected ? samplesBySpot.get(selected) : undefined
      const blocksFocus = focus ? occlusionRatio(camera.position, focus, config) > 0 : false
      const ratio = occlusionRatio(camera.position, allSamples, config)
      // Histeresis: evita que el edificio parpadee en el limite
      const threshold = state.target === 0 ? 0.03 : 0.07
      state.target = blocksFocus || ratio > threshold ? 0 : 1
    }

    const cutNow = capRef.current?.userData.cut as number | undefined
    const speed = 1 - Math.exp(-clampDelta(rawDelta) * 6.5)
    const next = Math.abs(state.target - state.value) < 0.0015 ? state.target : state.value + (state.target - state.value) * speed
    const cut = cutNow === undefined ? state.cut : Math.abs(state.cut - cutNow) < 0.004 ? state.cut : cutNow + (state.cut - cutNow) * speed
    const changed = next !== state.value || cut !== cutNow
    state.value = next
    if (!changed) return

    const level = next >= 1 ? model.height + 5 : cut + (model.height + 0.2 - cut) * next
    clip.constant = level
    const sliced = next < 1
    if (interiorRef.current) interiorRef.current.visible = sliced
    if (capRef.current) {
      capRef.current.userData.cut = cut
      capRef.current.visible = sliced
      capRef.current.position.y = level + 0.002
    }
    if (floorRef.current) {
      floorRef.current.visible = sliced
      floorRef.current.position.y = Math.max(0.145, level - 1.02)
    }
    requestShadows()
    requestFrame()
  })

  return (
    <group name={`building-${config.id}`}>
      {[...model.geometries].map(([key, geometry]) => (
        <mesh
          key={key}
          geometry={geometry}
          material={materials[key]}
          castShadow={!NO_SHADOW_CAST.has(key)}
          receiveShadow
          raycast={() => null}
        />
      ))}
      <group ref={interiorRef} visible={false}>
        {[...model.interior].map(([key, geometry]) => (
          <mesh key={key} geometry={geometry} material={materials[key]} receiveShadow castShadow={key === 'planWall'} raycast={() => null} />
        ))}
      </group>
      <mesh ref={capRef} geometry={model.sectionCap} visible={false} raycast={() => null}>
        <meshStandardMaterial color="#3f364e" roughness={0.9} />
      </mesh>
      <mesh ref={floorRef} geometry={model.sectionFloor} visible={false} receiveShadow raycast={() => null}>
        <meshStandardMaterial color="#f3ece0" roughness={0.92} />
      </mesh>
    </group>
  )
}

export function Buildings() {
  return site.buildings.map((config) => <Building key={config.id} config={config} />)
}
