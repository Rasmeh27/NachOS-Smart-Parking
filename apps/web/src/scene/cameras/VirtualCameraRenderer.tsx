import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { site } from '@/config/site'
import { requestFrame } from '../runtime'
import { activeFeeds, cutHandles, virtualCamera } from './virtualFeed'

const INTERVAL = 80
const WIDTH = 1280
const HEIGHT = 720

/** Mapeo tonal, conversion a sRGB y volteo vertical en un solo paso. */
function createDevelopPass() {
  const material = new THREE.ShaderMaterial({
    uniforms: { tSource: { value: null }, toneMappingExposure: { value: 1 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = vec2(uv.x, 1.0 - uv.y); gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */ `
      varying vec2 vUv; uniform sampler2D tSource;
      #define saturate(a) clamp(a, 0.0, 1.0)
      uniform float toneMappingExposure;
      vec3 RRTAndODTFit(vec3 v){ vec3 a = v * (v + 0.0245786) - 0.000090537; vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081; return a / b; }
      vec3 aces(vec3 color){
        const mat3 inputMat = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
        const mat3 outputMat = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
        return saturate(outputMat * RRTAndODTFit(inputMat * (color * toneMappingExposure / 0.6)));
      }
      void main(){
        vec3 c = aces(texture2D(tSource, vUv).rgb);
        c = mix(pow(c, vec3(0.41666)) * 1.055 - 0.055, c * 12.92, vec3(lessThanEqual(c, vec3(0.0031308))));
        gl_FragColor = vec4(c, 1.0);
      }`,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  })
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material)
  quad.frustumCulled = false
  const scene = new THREE.Scene()
  scene.add(quad)
  return { scene, camera: new THREE.Camera(), material, dispose: () => (quad.geometry.dispose(), material.dispose()) }
}

export function VirtualCameraRenderer() {
  const { gl, scene } = useThree()
  const cameras = useMemo(() => new Map(site.cameras.map((camera) => [camera.id, virtualCamera(camera.id)])), [])
  const last = useRef(0)
  const reading = useRef(false)
  const next = useRef(0)
  const resources = useRef<{
    raw: THREE.WebGLRenderTarget
    developed: THREE.WebGLRenderTarget
    pass: ReturnType<typeof createDevelopPass>
    pixels: Uint8Array
    image: ImageData
    canvas: HTMLCanvasElement
  } | null>(null)

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (activeFeeds().size > 0) requestFrame()
    }, INTERVAL)
    return () => {
      window.clearInterval(timer)
      resources.current?.raw.dispose()
      resources.current?.developed.dispose()
      resources.current?.pass.dispose()
      resources.current = null
    }
  }, [])

  // Buffer propio: la vista simulada no depende del tamano del lienzo ni altera el cuadro principal
  useFrame(() => {
    const feeds = [...activeFeeds()]
    const now = performance.now()
    if (feeds.length === 0 || reading.current || now - last.current < INTERVAL - 8) return
    last.current = now
    resources.current ??= {
      raw: new THREE.WebGLRenderTarget(WIDTH, HEIGHT, { type: THREE.HalfFloatType, samples: 4 }),
      developed: new THREE.WebGLRenderTarget(WIDTH, HEIGHT, { depthBuffer: false }),
      pass: createDevelopPass(),
      pixels: new Uint8Array(WIDTH * HEIGHT * 4),
      image: new ImageData(WIDTH, HEIGHT),
      canvas: Object.assign(document.createElement('canvas'), { width: WIDTH, height: HEIGHT }),
    }
    const { raw, developed, pass, pixels, image, canvas } = resources.current
    const [cameraId, targets] = feeds[next.current++ % feeds.length]!
    const camera = cameras.get(cameraId)
    if (!camera) return

    const markers = scene.getObjectByName('spot-markers')
    const previousTarget = gl.getRenderTarget()
    const pendingShadows = gl.shadowMap.needsUpdate
    const restore = [...cutHandles].map((handle) => handle.open())
    // Las sombras pertenecen al cuadro principal: aqui los edificios se ven enteros solo un instante
    gl.shadowMap.needsUpdate = false
    if (markers) markers.visible = false
    gl.setRenderTarget(raw)
    gl.render(scene, camera)
    for (const undo of restore) undo()
    if (markers) markers.visible = true
    pass.material.uniforms.tSource!.value = raw.texture
    gl.setRenderTarget(developed)
    gl.render(pass.scene, pass.camera)
    gl.setRenderTarget(previousTarget)
    gl.shadowMap.needsUpdate = pendingShadows

    reading.current = true
    gl.readRenderTargetPixelsAsync(developed, 0, 0, WIDTH, HEIGHT, pixels)
      .then(() => {
        image.data.set(pixels)
        canvas.getContext('2d')!.putImageData(image, 0, 0)
        for (const target of targets) {
          target.getContext('2d')?.drawImage(canvas, 0, 0, target.width, target.height)
          target.dispatchEvent(new Event('feedframe'))
        }
      })
      .catch(() => undefined)
      .finally(() => {
        reading.current = false
      })
  }, 0.5)
  return null
}
