import * as THREE from 'three'
import type { CarSpec } from './specs'

const VERTEX_HEAD = /* glsl */ `
attribute vec4 aZone;
varying vec4 vZone;
varying vec3 vCar;
varying vec3 vCarN;`

const FRAGMENT_HEAD = /* glsl */ `
varying vec4 vZone;
varying vec3 vCar;
varying vec3 vCarN;
uniform float uLen; uniform float uWid;
uniform vec4 uWheel;      // delantera, trasera, radio, arco
uniform vec4 uGlassX;     // base parabrisas, borde superior, luneta arriba, luneta abajo
uniform vec2 uSideX;      // cristal lateral: trasero, delantero
uniform vec3 uPillars; uniform vec3 uDoors;
uniform vec4 uHead; uniform vec2 uHeadS;   // y, alto, interior, exterior | inclinacion, redondo
uniform vec4 uTail; uniform float uTailS;
uniform vec4 uGrille; uniform vec3 uIntake;
uniform float uClad; uniform float uPlateY; uniform float uSpare;
uniform vec4 uLights;     // freno, reversa, faros, intermitente
float cAA(float d){ float w = max(fwidth(d), 1e-4); return 1.0 - smoothstep(-w, w, d); }
float cBox(vec2 p, vec2 b, float r){ vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
float cLine(float d, float w){ float a = max(fwidth(d), 1e-4); return 1.0 - smoothstep(w - a, w + a, abs(d)); }`

/** Pinta vidrios, luces, juntas y molduras por zonas sobre una unica malla, nitidos a cualquier distancia. */
const PAINT_BODY = /* glsl */ `
float cRough = 0.34, cMetal = 0.28, cCoat = 1.0; vec3 cGlow = vec3(0.0);
{
  float region = vZone.x;
  vec3 p = vCar; float az = abs(p.z); float halfL = uLen * 0.5;
  vec3 base = diffuseColor.rgb;
  vec3 black = vec3(0.012, 0.013, 0.015);
  vec3 glass = vec3(0.016, 0.022, 0.028);
  if (region < -9.5) {
    cCoat = 0.0;
    if (region > -10.5) { base = vec3(0.028); cRough = 0.55; cMetal = 0.0; }
    else if (region > -11.5) { base = vec3(0.72); cRough = 0.16; cMetal = 1.0; }
    else if (region > -12.5) { base = vec3(0.022); cRough = 0.86; cMetal = 0.0; }
    else if (region > -13.5) { base = vec3(0.56, 0.57, 0.59); cRough = 0.27; cMetal = 0.9; }
    else if (region > -14.5) { base = vec3(0.008); cRough = 1.0; cMetal = 0.0; }
    else if (region > -15.5) { cCoat = 1.0; }
    else { base = vec3(0.26); cRough = 0.4; cMetal = 0.85; }
  } else {
    float dF = distance(p.xy, vec2(uWheel.x, uWheel.z));
    float dR = distance(p.xy, vec2(uWheel.y, uWheel.z));
    float dW = min(dF, dR);
    bool lower = region >= 0.0 && region < 1.0;
    if (lower && dW < uWheel.w) discard;

    // Coordenada que envuelve la esquina: |z| en el frente y continua por el costado
    float wrapF = az + max(0.0, (halfL - 0.02) - p.x) * 0.92;
    float wrapR = az + max(0.0, p.x + (halfL - 0.02)) * 0.92;

    if (region >= 1.0 && region < 2.0) {
      float front = uSideX.y - (vZone.z) * 0.10;
      float inX = min(vZone.y - uSideX.x - vZone.z * 0.28, front - vZone.y);
      float d = max(max(0.028 - vZone.z, 0.052 - vZone.w), -inX);
      float seal = cAA(d - 0.022);
      float pane = cAA(d);
      for (int i = 0; i < 3; i++) if (uPillars[i] > -8.0) pane *= 1.0 - cLine(vZone.y - uPillars[i], 0.034);
      base = mix(base, black, seal); cRough = mix(cRough, 0.3, seal); cMetal *= 1.0 - seal;
      base = mix(base, glass, pane); cRough = mix(cRough, 0.035, pane);
      float trim = cLine(vZone.z - 0.013, 0.006) * step(uSideX.x - 0.1, vZone.y) * step(vZone.y, uSideX.y + 0.05);
      base = mix(base, vec3(0.62), trim * 0.8); cMetal = mix(cMetal, 1.0, trim * 0.8);
    }
    if (region >= 2.0) {
      float dWind = max(max(vZone.y - uGlassX.x, uGlassX.y - vZone.y), 0.05 - vZone.w);
      float dRear = max(max(vZone.y - uGlassX.z, uGlassX.w - vZone.y), 0.07 - vZone.w);
      float d = min(dWind, dRear);
      float seal = cAA(d - 0.018); float pane = cAA(d);
      base = mix(base, black, seal); cRough = mix(cRough, 0.3, seal); cMetal *= 1.0 - seal;
      base = mix(base, glass, pane); cRough = mix(cRough, 0.03, pane);
      // Junta del capo y del porton
      float hood = cLine(vZone.y - (uGlassX.x + 0.055), 0.006) * step(0.03, vZone.w);
      hood = max(hood, cLine(vZone.w - 0.055, 0.005) * step(uGlassX.x + 0.055, vZone.y) * step(vZone.y, halfL - 0.12));
      base *= 1.0 - 0.72 * hood;
    }
    if (lower) {
      // Juntas de puertas, siguiendo el arco trasero
      float gap = 0.0;
      for (int i = 0; i < 3; i++) if (uDoors[i] > -8.0) {
        float bend = uDoors[i] + (i == 2 ? smoothstep(0.55, 0.0, region) * 0.12 : 0.0);
        gap = max(gap, cLine(p.x - bend, 0.0055));
      }
      gap *= step(0.1, region);
      gap = max(gap, cLine(region - 0.1, 0.006) * step(uDoors.z, p.x) * step(p.x, uDoors.x));
      base *= 1.0 - 0.82 * gap; cCoat *= 1.0 - gap;
      if (uClad > 0.0) {
        float clad = max(cAA(p.y - uClad), cAA(dW - uWheel.w - 0.055));
        base = mix(base, vec3(0.03), clad); cRough = mix(cRough, 0.62, clad); cMetal *= 1.0 - clad; cCoat *= 1.0 - clad;
      } else {
        base *= 1.0 - 0.45 * cLine(dW - uWheel.w - 0.004, 0.006);
      }
    }

    float isFront = step(halfL * 0.62, p.x);
    float isRear = step(p.x, -halfL * 0.62);

    // Paragolpes: parrilla, toma inferior y nieblas
    if (isFront > 0.5) {
      float nose = step(halfL - 0.28, p.x);
      float gr = cBox(vec2(p.z, p.y - uGrille.x), vec2(uGrille.z, uGrille.y * 0.5), min(0.03, uGrille.y * 0.3)) ;
      float edge = cAA(gr - 0.014) * nose; float hole = cAA(gr) * nose;
      base = mix(base, vec3(0.66), edge); cMetal = mix(cMetal, 1.0, edge); cRough = mix(cRough, 0.18, edge);
      float slat = smoothstep(0.32, 0.45, abs(fract((p.y - uGrille.x) / uGrille.y * uGrille.w + 0.5) - 0.5) * 2.0 - 0.3);
      base = mix(base, mix(vec3(0.012), vec3(0.09), slat), hole); cMetal = mix(cMetal, 0.2, hole); cRough = mix(cRough, 0.4, hole); cCoat *= 1.0 - hole;
      float inl = cAA(cBox(vec2(p.z, p.y - uIntake.x), vec2(uIntake.z + (uIntake.x - p.y) * 0.35, uIntake.y * 0.5), 0.03)) * nose;
      float mesh = step(0.5, fract(p.z * 26.0 + floor(p.y * 30.0) * 0.5));
      base = mix(base, vec3(0.012 + 0.02 * mesh), inl); cRough = mix(cRough, 0.7, inl); cMetal *= 1.0 - inl; cCoat *= 1.0 - inl;
      float fog = cAA(length(vec2((wrapF - uIntake.z - 0.16), p.y - uIntake.x)) - 0.042) * nose;
      base = mix(base, vec3(0.75), fog); cRough = mix(cRough, 0.1, fog);

      // Faros
      float dl;
      float mid = (uHead.z + uHead.w) * 0.5 * uWid * 0.5; float ext = (uHead.w - uHead.z) * 0.5 * uWid * 0.5;
      vec2 hp = vec2(wrapF - mid, p.y - uHead.x - (wrapF - mid) * uHeadS.x);
      if (uHeadS.y > 0.5) dl = cBox(hp, vec2(ext, uHead.y * 0.55), 0.025);
      else dl = cBox(hp, vec2(ext, uHead.y * 0.5 * (0.72 + 0.28 * smoothstep(-ext, ext, hp.x))), 0.03);
      float lamp = cAA(dl); float bezel = cAA(dl - 0.01);
      base = mix(base, black, bezel); cRough = mix(cRough, 0.2, bezel);
      vec3 inside = mix(vec3(0.20, 0.21, 0.23), vec3(0.62, 0.65, 0.70), smoothstep(-0.03, 0.05, hp.y));
      float r = uHead.y * 0.34;
      float proj = uHeadS.y > 0.5 ? cAA(length(hp) - r * 1.35) : max(cAA(length(hp - vec2(-ext * 0.42, 0.0)) - r), cAA(length(hp - vec2(ext * 0.12, 0.0)) - r));
      inside = mix(inside, vec3(0.90, 0.93, 0.97), proj);
      float drl = cLine(dl + 0.014, 0.007);
      inside = mix(inside, vec3(1.0), drl);
      base = mix(base, inside, lamp); cRough = mix(cRough, 0.05, lamp); cMetal = mix(cMetal, 0.35, lamp);
      cGlow += lamp * (proj * vec3(1.0, 0.96, 0.88) * 1.6 + drl * vec3(0.9, 0.95, 1.0) * 1.2) * uLights.z;
      float turn = lamp * smoothstep(ext * 0.55, ext * 0.8, hp.x);
      base = mix(base, vec3(0.75, 0.36, 0.08), turn * 0.75); cGlow += turn * vec3(1.4, 0.55, 0.05) * uLights.w;
    }

    if (isRear > 0.5) {
      float back = step(p.x, -halfL + 0.3);
      if (uClad <= 0.0) {
        float skirt = cAA(p.y - (uPlateY - 0.36)) * back;
        base = mix(base, vec3(0.03), skirt); cRough = mix(cRough, 0.6, skirt); cMetal *= 1.0 - skirt; cCoat *= 1.0 - skirt;
      } else {
        float skirt = cAA(p.y - (uPlateY - 0.20)) * back;
        base = mix(base, vec3(0.03), skirt); cRough = mix(cRough, 0.6, skirt); cMetal *= 1.0 - skirt; cCoat *= 1.0 - skirt;
      }
      float seam = max(cLine(p.y - (uPlateY - 0.13), 0.005), cLine(az - uWid * 0.36, 0.005) * step(uPlateY - 0.13, p.y)) * step(p.x, -halfL + 0.12);
      base *= 1.0 - 0.7 * seam;
      if (uSpare < 0.5) {
        float pl = cBox(vec2(p.z, p.y - uPlateY), vec2(0.165, 0.082), 0.012);
        float recess = cAA(pl - 0.035) * back; float plate = cAA(pl) * back;
        base = mix(base, base * 0.35, recess);
        // Matricula en blanco: el producto no representa ni lee placas
        base = mix(base, vec3(0.80, 0.80, 0.78), plate); cRough = mix(cRough, 0.45, plate); cMetal *= 1.0 - plate; cCoat *= 1.0 - plate;
      }
      float mid = (uTail.z + uTail.w) * 0.5 * uWid * 0.5; float ext = (uTail.w - uTail.z) * 0.5 * uWid * 0.5;
      vec2 tp = vec2(wrapR - mid, p.y - uTail.x - (wrapR - mid) * uTailS);
      float dt = cBox(tp, vec2(ext, uTail.y * 0.5), min(0.035, uTail.y * 0.3));
      float lamp = cAA(dt);
      float rev = cAA(cBox(tp - vec2(-ext * 0.45, -uTail.y * 0.16), vec2(ext * 0.32, uTail.y * 0.14), 0.01));
      float ring = cLine(dt + 0.02, 0.008);
      vec3 red = mix(vec3(0.17, 0.004, 0.008), vec3(0.42, 0.014, 0.018), ring);
      base = mix(base, mix(red, vec3(0.50, 0.47, 0.46), rev), lamp); cRough = mix(cRough, 0.08, lamp); cMetal *= 1.0 - lamp;
      cGlow += lamp * (1.0 - rev) * vec3(1.5, 0.05, 0.04) * (0.03 + uLights.x);
      cGlow += lamp * rev * vec3(1.5, 1.5, 1.4) * uLights.y;
      cGlow += lamp * smoothstep(0.0, ext, tp.x) * vec3(1.4, 0.5, 0.05) * uLights.w;
    }
  }
  if (!gl_FrontFacing) { base = vec3(0.006); cRough = 1.0; cMetal = 0.0; cCoat = 0.0; cGlow = vec3(0.0); }
  diffuseColor.rgb = base;
}`

const triple = (values: number[]) => new THREE.Vector3(values[0] ?? -9, values[1] ?? -9, values[2] ?? -9)

export interface CarMaterial extends THREE.MeshPhysicalMaterial {
  lights: THREE.Vector4
}

export function createCarMaterial(spec: CarSpec, color: string): CarMaterial {
  const material = new THREE.MeshPhysicalMaterial({
    color,
    roughness: 0.34,
    metalness: 0.28,
    clearcoat: 1,
    clearcoatRoughness: 0.045,
    envMapIntensity: 1.3,
    // La carroceria no tiene fondo cerrado: con solo caras traseras la sombra tendria huecos
    shadowSide: THREE.DoubleSide,
    side: THREE.DoubleSide,
  }) as CarMaterial
  material.lights = new THREE.Vector4(0, 0, 0, 0)
  const uniforms = {
    uLen: { value: spec.length },
    uWid: { value: spec.width },
    uWheel: { value: new THREE.Vector4(spec.wheel.front, spec.wheel.rear, spec.wheel.radius, spec.wheel.arch) },
    uGlassX: { value: new THREE.Vector4(spec.windshield[0], spec.windshield[1], spec.rearGlass[0], spec.rearGlass[1]) },
    uSideX: { value: new THREE.Vector2(...spec.sideGlass) },
    uPillars: { value: triple(spec.pillars) },
    uDoors: { value: triple(spec.doors) },
    uHead: { value: new THREE.Vector4(spec.headlight.y, spec.headlight.h, spec.headlight.inner, spec.headlight.outer) },
    uHeadS: { value: new THREE.Vector2(spec.headlight.slant, spec.headlight.round ? 1 : 0) },
    uTail: { value: new THREE.Vector4(spec.taillight.y, spec.taillight.h, spec.taillight.inner, spec.taillight.outer) },
    uTailS: { value: spec.taillight.slant },
    uGrille: { value: new THREE.Vector4(spec.grille.y, spec.grille.h, spec.grille.half, spec.grille.bars) },
    uIntake: { value: new THREE.Vector3(spec.intake.y, spec.intake.h, spec.intake.half) },
    uClad: { value: spec.cladding },
    uPlateY: { value: spec.plateY },
    uSpare: { value: spec.spare ? 1 : 0 },
    uLights: { value: material.lights },
  }
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_HEAD}`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvZone = aZone; vCar = position; vCarN = normal;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_HEAD}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${PAINT_BODY}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = cRough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = cMetal;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += cGlow;')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat *= cCoat;')
  }
  material.customProgramCacheKey = () => 'car-v1'
  return material
}
