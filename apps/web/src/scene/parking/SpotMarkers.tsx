import { useFrame, type ThreeEvent } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { site } from '@/config/site'
import { STATUS } from '@/config/status'
import { useParkingStore } from '@/stores/parkingStore'
import { useSelectionStore } from '@/stores/selectionStore'
import type { SpotStatus } from '@/types/domain'
import type { SpotConfig } from '@/types/site'
import { clampDelta, requestFrame } from '../runtime'

const SELECTED = new THREE.Color('#9d45ff')
const ALERT = new THREE.Color('#ff9d2e')

interface Look {
  fill: number
  line: number
  lineAlpha: number
  dash: number
  hatch: number
  wall: number
}

const LOOKS: Record<SpotStatus, Look> = {
  AVAILABLE: { fill: 0.3, line: 0.075, lineAlpha: 1, dash: 0, hatch: 0.55, wall: 0.34 },
  OCCUPIED: { fill: 0, line: 0.04, lineAlpha: 0.62, dash: 0, hatch: 0, wall: 0 },
  UNKNOWN: { fill: 0.1, line: 0.07, lineAlpha: 0.95, dash: 1, hatch: 0, wall: 0 },
  RESERVED: { fill: 0.24, line: 0.065, lineAlpha: 1, dash: 0, hatch: 0, wall: 0 },
  BLOCKED: { fill: 0.22, line: 0.065, lineAlpha: 0.95, dash: 0, hatch: 1, wall: 0 },
  OUT_OF_SERVICE: { fill: 0.22, line: 0.065, lineAlpha: 0.95, dash: 1, hatch: 1, wall: 0 },
}

const FLOOR_VERTEX = /* glsl */ `varying vec2 vP; uniform vec2 uSize;
void main(){ vP = (uv - 0.5) * uSize; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`

const FLOOR_FRAGMENT = /* glsl */ `
varying vec2 vP; uniform vec2 uSize; uniform vec3 uColor;
uniform float uFill, uLine, uLineAlpha, uDash, uHatch, uAppear, uHover, uSelect;
float box(vec2 p, vec2 b, float r){ vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
void main(){
  vec2 b = uSize * 0.5 - 0.16;
  float d = box(vP, b, 0.16);
  float w = max(fwidth(d), 1e-4);
  float line = uLine * (1.0 + uSelect * 0.7 + uHover * 0.35);
  float ring = 1.0 - smoothstep(line - w, line + w, abs(d + line));
  float along = abs(vP.x) > b.x - 0.3 ? vP.y : vP.x;
  float dash = smoothstep(0.42, 0.5, abs(fract(along * 1.55) - 0.5) + 0.22);
  ring *= mix(1.0, dash, uDash);
  // El contorno se dibuja desde la entrada del espacio
  float sweep = smoothstep(0.0, 0.12, uAppear * 1.12 - (0.5 - vP.y / uSize.y));
  float inside = 1.0 - smoothstep(-w, w, d);
  float g = vP.x + vP.y;
  float gw = fwidth(g) * 0.8;
  float stripe = 1.0 - smoothstep(0.09 - gw, 0.09 + gw, abs(fract(g * 1.05) - 0.5) / 1.05);
  float fill = inside * (uFill * (1.0 + uHover * 0.5 + uSelect * 0.35) + uHatch * stripe * 0.17);
  fill *= mix(1.0, 0.72 + 0.5 * smoothstep(-0.9, 0.0, d), 0.8);
  float a = max(ring * uLineAlpha, fill) * sweep;
  if (a < 0.004) discard;
  gl_FragColor = vec4(uColor * (1.0 + 0.25 * ring), a);
}`

const WALL_VERTEX = /* glsl */ `varying float vH; void main(){ vH = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`
const WALL_FRAGMENT = /* glsl */ `varying float vH; uniform vec3 uColor; uniform float uAlpha;
void main(){ float a = uAlpha * pow(max(0.0, 1.0 - vH), 1.7); if (a < 0.004) discard; gl_FragColor = vec4(uColor * 1.15, a); }`

/** Cortina de luz: cuatro paredes con degradado, sin tapas. */
function curtainGeometry(width: number, length: number, height: number): THREE.BufferGeometry {
  const w = width / 2 - 0.17
  const l = length / 2 - 0.17
  const corners = [[-w, -l], [w, -l], [w, l], [-w, l]]
  const position: number[] = []
  const uv: number[] = []
  for (let i = 0; i < 4; i++) {
    const [ax, az] = corners[i]!
    const [bx, bz] = corners[(i + 1) % 4]!
    position.push(ax!, 0, az!, bx!, 0, bz!, bx!, height, bz!, ax!, 0, az!, bx!, height, bz!, ax!, height, az!)
    uv.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1)
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  return geometry
}

const hoverCursor = (active: boolean) => {
  document.body.style.cursor = active ? 'pointer' : ''
}

function SpotMarker({ spot }: { spot: SpotConfig }) {
  const status = useParkingStore((state) => state.spots[spot.id]?.status ?? 'UNKNOWN')
  const alerted = useParkingStore((state) => state.alerts.some((alert) => alert.spotIds.includes(spot.id)))
  const selected = useSelectionStore((state) => state.selectedId === spot.id)
  const hovered = useSelectionStore((state) => state.hoveredId === spot.id)
  const [width, length] = spot.size

  const { floor, wall } = useMemo(() => {
    const color = { value: new THREE.Color(STATUS.UNKNOWN.scene) }
    const shared = { transparent: true, depthWrite: false, side: THREE.DoubleSide }
    return {
      floor: new THREE.ShaderMaterial({
        ...shared,
        vertexShader: FLOOR_VERTEX,
        fragmentShader: FLOOR_FRAGMENT,
        uniforms: {
          uColor: color,
          uSize: { value: new THREE.Vector2(width, length) },
          uFill: { value: 0 },
          uLine: { value: 0.05 },
          uLineAlpha: { value: 0 },
          uDash: { value: 0 },
          uHatch: { value: 0 },
          uAppear: { value: 0 },
          uHover: { value: 0 },
          uSelect: { value: 0 },
        },
      }),
      wall: new THREE.ShaderMaterial({
        ...shared,
        vertexShader: WALL_VERTEX,
        fragmentShader: WALL_FRAGMENT,
        uniforms: { uColor: color, uAlpha: { value: 0 } },
      }),
    }
  }, [width, length])
  const curtain = useMemo(() => curtainGeometry(width, length, 0.62), [width, length])
  useEffect(
    () => () => {
      floor.dispose()
      wall.dispose()
      curtain.dispose()
    },
    [floor, wall, curtain],
  )

  const appear = useRef(0)
  useEffect(() => {
    // El contorno se vuelve a trazar cuando cambia el estado
    appear.current = 0
    requestFrame()
  }, [status])
  useEffect(() => requestFrame(), [selected, hovered, alerted])

  const color = useMemo(() => new THREE.Color(), [])
  useFrame((_, rawDelta) => {
    const delta = clampDelta(rawDelta)
    const look = LOOKS[status]
    const u = floor.uniforms
    let moving = false
    const ease = (uniform: { value: number }, target: number, rate = 9) => {
      const gap = target - uniform.value
      if (Math.abs(gap) < 0.002) uniform.value = target
      else {
        uniform.value += gap * (1 - Math.exp(-delta * rate))
        moving = true
      }
    }
    if (appear.current < 1) {
      appear.current = Math.min(1, appear.current + delta / 0.7)
      moving = true
    }
    u.uAppear!.value = 1 - (1 - appear.current) ** 3
    const emphasis = selected || alerted
    ease(u.uFill as { value: number }, emphasis ? Math.max(look.fill, 0.2) : look.fill)
    ease(u.uLine as { value: number }, emphasis ? 0.075 : look.line)
    ease(u.uLineAlpha as { value: number }, emphasis ? 1 : look.lineAlpha)
    ease(u.uDash as { value: number }, look.dash)
    ease(u.uHatch as { value: number }, look.hatch)
    ease(u.uHover as { value: number }, hovered ? 1 : 0, 14)
    ease(u.uSelect as { value: number }, selected ? 1 : 0)
    ease(wall.uniforms.uAlpha as { value: number }, selected ? 0.75 : alerted ? 0.55 : look.wall)
    color.set(STATUS[status].scene)
    if (alerted) color.copy(ALERT)
    if (selected) color.copy(SELECTED)
    const current = u.uColor!.value as THREE.Color
    const distance = Math.abs(current.r - color.r) + Math.abs(current.g - color.g) + Math.abs(current.b - color.b)
    if (distance > 0.004) {
      current.lerp(color, 1 - Math.exp(-delta * 9))
      moving = true
    }
    if (moving) requestFrame()
  })

  const { select, hover } = useSelectionStore.getState()
  const onClick = (event: ThreeEvent<MouseEvent>) => {
    // Un arrastre para rotar no debe seleccionar
    if (event.delta > 6) return
    event.stopPropagation()
    select(spot.id)
  }
  const hitHeight = status === 'OCCUPIED' ? 1.7 : 0.5

  return (
    <group position={[spot.position[0], 0, spot.position[1]]} rotation-y={(-spot.rotationDeg * Math.PI) / 180}>
      <mesh rotation-x={-Math.PI / 2} position-y={0.018} material={floor} renderOrder={2} raycast={() => null}>
        <planeGeometry args={[width, length]} />
      </mesh>
      <mesh geometry={curtain} material={wall} position-y={0.02} renderOrder={3} raycast={() => null} />
      {/* Invisible pero sensible al puntero: el trazado de rayos no depende de "visible" */}
      <mesh
        visible={false}
        position-y={hitHeight / 2}
        onClick={onClick}
        onPointerOver={(event) => {
          event.stopPropagation()
          hover(spot.id)
          hoverCursor(true)
        }}
        onPointerOut={() => {
          hover(null)
          hoverCursor(false)
        }}
      >
        <boxGeometry args={[width, hitHeight, length]} />
        <meshBasicMaterial />
      </mesh>
    </group>
  )
}

export function SpotMarkers() {
  return (
    <group name="spot-markers">
      {site.spots.map((spot) => (
        <SpotMarker key={spot.id} spot={spot} />
      ))}
    </group>
  )
}
