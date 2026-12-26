import * as THREE from 'three'
import type { SiteConfig } from '@/types/site'
import { asphaltNormal, concreteNormal, fabricNormal, stuccoNormal } from './textures'

const NOISE_GLSL = /* glsl */ `
float sHash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float sNoise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(sHash(i), sHash(i + vec2(1,0)), f.x), mix(sHash(i + vec2(0,1)), sHash(i + vec2(1,1)), f.x), f.y);
}
float sFbm(vec2 p){ float v = 0.0, a = 0.5; for(int i = 0; i < 4; i++){ v += a * sNoise(p); p = p * 2.03 + 17.1; a *= 0.5; } return v; }
float sCrack(vec2 p){
  vec2 i = floor(p), f = fract(p); float d1 = 8.0, d2 = 8.0;
  for(int y = -1; y <= 1; y++) for(int x = -1; x <= 1; x++){
    vec2 g = vec2(x, y); vec2 o = vec2(sHash(i + g), sHash(i + g + 71.7));
    float d = length(g + o - f); if(d < d1){ d2 = d1; d1 = d; } else if(d < d2) d2 = d;
  }
  return d2 - d1;
}`

/** Modifica color y rugosidad usando la posicion en el mundo, sin texturas unicas por superficie. */
export function withSurface<M extends THREE.MeshStandardMaterial>(material: M, key: string, body: string): M {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSurfPos;\nvarying vec3 vSurfNormal;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec4 surfPos = vec4(transformed, 1.0);
        vec3 surfNormal = objectNormal;
        #ifdef USE_INSTANCING
          surfPos = instanceMatrix * surfPos;
          surfNormal = mat3(instanceMatrix) * surfNormal;
        #endif
        vSurfPos = (modelMatrix * surfPos).xyz;
        vSurfNormal = normalize(mat3(modelMatrix) * surfNormal);`,
      )
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vSurfPos;\nvarying vec3 vSurfNormal;\n${NOISE_GLSL}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float surfRough = 0.0;
        { vec3 wp = vSurfPos; vec3 wn = vSurfNormal; ${body} }`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + surfRough, 0.04, 1.0);',
      )
  }
  material.customProgramCacheKey = () => `surface:${key}`
  return material
}

const WALL_SURFACE = /* glsl */ `
  vec2 q = abs(wn.x) > abs(wn.z) ? wp.zy : wp.xy;
  float broad = sFbm(q * 0.35);
  float streak = sFbm(vec2(q.x * 2.6, q.y * 0.22));
  diffuseColor.rgb *= 0.95 + 0.10 * broad;
  diffuseColor.rgb *= 1.0 - 0.10 * smoothstep(0.52, 0.86, streak);
  diffuseColor.rgb = mix(diffuseColor.rgb * vec3(0.80, 0.77, 0.72), diffuseColor.rgb, smoothstep(0.0, 0.9, wp.y + 0.35 * broad));
  surfRough = 0.06 * broad;`

const ASPHALT_SURFACE = /* glsl */ `
  vec2 q = wp.xz;
  float broad = sFbm(q * 0.16 + 3.7);
  float mid = sFbm(q * 0.85 + 11.0);
  float px = max(fwidth(q.x), fwidth(q.y));
  float grain = mix(sNoise(q * 46.0), 0.5, smoothstep(0.012, 0.05, px));
  diffuseColor.rgb *= 0.86 + 0.26 * broad;
  diffuseColor.rgb *= 0.90 + 0.20 * grain;
  float worn = smoothstep(0.60, 0.74, mid) * smoothstep(0.42, 0.62, broad);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.28 + 0.012, worn * 0.45);
  float crackField = smoothstep(0.50, 0.64, sFbm(q * 0.22 + 41.0));
  float crack = 1.0 - smoothstep(0.0, 0.020 + px * 0.9, sCrack(q * 0.62 + 0.25 * vec2(mid) + 0.35 * sFbm(q * 1.7)));
  diffuseColor.rgb *= 1.0 - 0.12 * crack * crackField * (1.0 - smoothstep(0.03, 0.10, px));
  surfRough = -0.10 * worn + 0.05 * (grain - 0.5);`

const CONCRETE_SURFACE = /* glsl */ `
  vec2 q = wp.xz;
  float broad = sFbm(q * 0.6);
  diffuseColor.rgb *= 0.90 + 0.18 * broad;
  if (wn.y > 0.5) {
    vec2 px = fwidth(q);
    vec2 cell = abs(fract(q / 1.3) - 0.5) * 1.3;
    vec2 joint = 1.0 - smoothstep(vec2(0.0), vec2(0.012) + px, 0.65 - cell);
    diffuseColor.rgb *= 1.0 - 0.22 * max(joint.x, joint.y);
  }`

const LAWN_SURFACE = /* glsl */ `
  vec2 q = wp.xz;
  float broad = sFbm(q * 0.5);
  float fine = sNoise(q * 18.0);
  diffuseColor.rgb *= 0.78 + 0.34 * broad + 0.12 * fine;`

const AWNING_SURFACE = /* glsl */ `
  float grime = sFbm(vec2((wp.x + wp.z) * 1.3, wp.y * 0.9));
  diffuseColor.rgb *= 0.90 + 0.18 * grime;`

const ROOF_SURFACE = /* glsl */ `
  vec2 q = wp.xz;
  float broad = sFbm(q * 0.45);
  float stain = smoothstep(0.55, 0.8, sFbm(q * 0.9 + 9.0));
  diffuseColor.rgb *= 0.93 + 0.12 * broad;
  diffuseColor.rgb *= 1.0 - 0.10 * stain;`

export type BuildingMaterialKey =
  | 'wall'
  | 'plinth'
  | 'teal'
  | 'trim'
  | 'roof'
  | 'awning'
  | 'metal'
  | 'frame'
  | 'glass'
  | 'door'
  | 'white'
  | 'dark'
  | 'planFloor'
  | 'planWall'

export type BuildingMaterials = Record<BuildingMaterialKey, THREE.MeshStandardMaterial>

/** Cada edificio tiene su copia porque cada uno se corta con su propio plano. */
export function createBuildingMaterials(
  palette: SiteConfig['palette'],
  awning: string,
  clip: THREE.Plane,
): BuildingMaterials {
  const stucco = stuccoNormal()
  const concrete = concreteNormal()
  const base = { clippingPlanes: [clip], clipShadows: true }
  const standard = (options: THREE.MeshStandardMaterialParameters) =>
    new THREE.MeshStandardMaterial({ ...base, ...options })
  const normalScale = (value: number) => new THREE.Vector2(value, value)

  return {
    wall: withSurface(
      standard({ color: palette.wall, roughness: 0.86, normalMap: stucco, normalScale: normalScale(0.32) }),
      'wall',
      WALL_SURFACE,
    ),
    plinth: withSurface(
      standard({ color: palette.wallAlt, roughness: 0.88, normalMap: stucco, normalScale: normalScale(0.4) }),
      'wall',
      WALL_SURFACE,
    ),
    teal: withSurface(
      standard({ color: palette.teal, roughness: 0.84, normalMap: stucco, normalScale: normalScale(0.55) }),
      'wall',
      WALL_SURFACE,
    ),
    trim: standard({ color: palette.trim, roughness: 0.78, normalMap: concrete, normalScale: normalScale(0.2) }),
    roof: withSurface(
      standard({ color: palette.roof, roughness: 0.92, normalMap: concrete, normalScale: normalScale(0.35) }),
      'roof',
      ROOF_SURFACE,
    ),
    awning: withSurface(
      standard({
        color: awning,
        roughness: 0.72,
        normalMap: fabricNormal(),
        normalScale: normalScale(0.18),
        side: THREE.DoubleSide,
        vertexColors: true,
      }),
      'awning',
      AWNING_SURFACE,
    ),
    metal: standard({ color: palette.metal, roughness: 0.5, metalness: 0.55 }),
    frame: standard({ color: '#5b5048', roughness: 0.45, metalness: 0.45 }),
    glass: standard({ color: palette.glass, roughness: 0.07, metalness: 0.35, envMapIntensity: 1.35 }),
    door: standard({ color: palette.door, roughness: 0.55 }),
    white: standard({ color: '#eeeeea', roughness: 0.5 }),
    dark: standard({ color: '#26272a', roughness: 0.7 }),
    planFloor: standard({ color: '#f3ece0', roughness: 0.9, side: THREE.DoubleSide }),
    planWall: standard({ color: '#faf6ee', roughness: 0.9, side: THREE.DoubleSide }),
  }
}

export interface GroundMaterials {
  asphalt: THREE.MeshStandardMaterial
  concrete: THREE.MeshStandardMaterial
  curb: THREE.MeshStandardMaterial
  soil: THREE.MeshStandardMaterial
  lawn: THREE.MeshStandardMaterial
}

export function createGroundMaterials(): GroundMaterials {
  const scale = (value: number) => new THREE.Vector2(value, value)
  return {
    asphalt: withSurface(
      new THREE.MeshStandardMaterial({
        color: '#6a6b6e',
        roughness: 0.93,
        normalMap: asphaltNormal(),
        normalScale: scale(0.42),
      }),
      'asphalt',
      ASPHALT_SURFACE,
    ),
    concrete: withSurface(
      new THREE.MeshStandardMaterial({
        color: '#c9c3b8',
        roughness: 0.9,
        normalMap: concreteNormal(),
        normalScale: scale(0.4),
      }),
      'concrete',
      CONCRETE_SURFACE,
    ),
    curb: new THREE.MeshStandardMaterial({
      color: '#ddd8cd',
      roughness: 0.88,
      normalMap: concreteNormal(),
      normalScale: scale(0.35),
    }),
    soil: new THREE.MeshStandardMaterial({ color: '#6d5645', roughness: 1 }),
    lawn: withSurface(new THREE.MeshStandardMaterial({ color: '#8da268', roughness: 1 }), 'lawn', LAWN_SURFACE),
  }
}

/** Pintura vial gastada: el desgaste recorta el trazo y deja ver el asfalto. */
export function createPaintMaterial(color: string, wear: number): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.75,
    transparent: true,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  })
  return withSurface(
    material,
    `paint:${wear}`,
    /* glsl */ `
    float w = sFbm(wp.xz * 5.5) * 0.65 + sFbm(wp.xz * 21.0) * 0.35;
    float patchy = sFbm(wp.xz * 0.9 + 5.0);
    float edge = ${wear.toFixed(3)} + 0.30 * (patchy - 0.5);
    diffuseColor.a *= smoothstep(edge - 0.07, edge + 0.07, w);
    diffuseColor.rgb *= 0.90 + 0.2 * w;`,
  )
}
