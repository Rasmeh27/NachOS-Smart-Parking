// Mide carga y cuadros por segundo: node scripts/perf.mjs [ancho] [alto] [headed]
import { chromium } from 'playwright-core'
const [w = '1920', h = '1080', headed = ''] = process.argv.slice(2)
const browser = await chromium.launch({ channel: 'chrome', headless: !headed, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', process.env.GPU === 'low' ? '--force_low_power_gpu' : '--force_high_performance_gpu'] })
const page = await browser.newPage({ viewport: { width: +w, height: +h } })
await page.addInitScript(() => {
  window.__draws = 0; window.__frames = 0; let seen = -1
  for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
    const original = WebGL2RenderingContext.prototype[name]
    WebGL2RenderingContext.prototype[name] = function (...args) { window.__draws++; if (window.__tick !== seen) { seen = window.__tick; window.__frames++ } return original.apply(this, args) }
  }
  const loop = (n) => { window.__tick = n; requestAnimationFrame(loop) }; requestAnimationFrame(loop)
})
const t0 = Date.now()
await page.goto(process.env.BASE_URL ?? 'http://127.0.0.1:5173/')
await page.waitForFunction(() => document.querySelector('canvas') && [...document.querySelectorAll('p')].every((p) => p.textContent !== 'Preparando el residencial' || p.closest('[aria-hidden="true"]')), null, { timeout: 60000 })
console.log('escena lista (ms):', Date.now() - t0)
await page.waitForTimeout(3500)
const info = await page.evaluate(async () => {
  const gl = document.createElement('canvas').getContext('webgl2')
  const ext = gl.getExtension('WEBGL_debug_renderer_info')
  const gpu = gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)
  const canvas = document.querySelector('canvas')
  const measure = (ms) => new Promise((resolve) => { const t = []; let last = performance.now(); const end = last + ms; const f = (n) => { t.push(n - last); last = n; n < end ? requestAnimationFrame(f) : resolve(t.slice(2).sort((a, b) => a - b)) }; requestAnimationFrame(f) })
  const box = canvas.getBoundingClientRect()
  // Rotacion continua: obliga a dibujar cada cuadro
  const cx = box.width / 2, cy = box.height / 2
  const ev = (type, x) => canvas.dispatchEvent(new PointerEvent(type, { pointerId: 1, pointerType: 'mouse', button: 0, buttons: 1, clientX: x, clientY: cy, bubbles: true }))
  ev('pointerdown', cx); let x = cx
  const timer = setInterval(() => { x += 1.2; ev('pointermove', x) }, 8)
  const d0 = window.__draws, f0 = window.__frames
  const t = await measure(6000)
  const frames = window.__frames - f0, draws = window.__draws - d0
  clearInterval(timer); ev('pointerup', x)
  const avg = t.reduce((a, b) => a + b, 0) / t.length
  return { cuadrosDibujados: frames, llamadasPorCuadro: Math.round(draws / Math.max(1, frames)), gpu, canvas: `${canvas.width}x${canvas.height}`, fps: +(1000 / avg).toFixed(1), p50: +t[t.length >> 1].toFixed(1), p95: +t[Math.floor(t.length * 0.95)].toFixed(1), max: +t[t.length - 1].toFixed(1) }
})
console.log(JSON.stringify(info, null, 1))
await browser.close()
