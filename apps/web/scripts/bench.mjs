/**
 * Compara el coste de cada nivel grafico: node scripts/bench.mjs [low|high|default]
 * Necesita `pnpm dev`: lee los mismos modulos que usa la pagina.
 */
import { chromium } from 'playwright-core'
const [adapter = 'default'] = process.argv.slice(2)
const flags = { low: ['--force_low_power_gpu'], high: ['--force_high_performance_gpu'], default: [] }[adapter]
const browser = await chromium.launch({ channel: process.env.CHANNEL ?? 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', ...flags] })
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: Number(process.env.DPR ?? 1) })
await page.goto(process.env.BASE_URL ?? 'http://127.0.0.1:5173/')
await page.waitForSelector('[data-scene-ready="true"]', { state: 'attached', timeout: 60000 })
await page.waitForTimeout(2500)
console.log(adapter, '|', await page.evaluate(() => { const gl = document.createElement('canvas').getContext('webgl2'); return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL).slice(0, 70) }))
await page.evaluate(async () => {
  const { useSceneStore } = await import('/src/stores/sceneStore.ts')
  window.__store = useSceneStore
  const { requestShadows } = await import('/src/scene/runtime.ts')
  window.__spin = async (ms, { spin, shadows }) => {
    const c = document.querySelector('canvas'); const b = c.getBoundingClientRect(); let x = b.left + b.width / 2; const y = b.top + b.height / 2
    const ev = (t) => c.dispatchEvent(new PointerEvent(t, { pointerId: 1, pointerType: 'mouse', button: 0, buttons: 1, clientX: x, clientY: y, bubbles: true }))
    ev('pointerdown'); let dir = 1; let n = 0; const i = setInterval(() => { x += 0.8 * dir; if (++n % spin === 0) dir *= -1; ev('pointermove') }, 8)
    const t = []; let last = performance.now(); const end = last + ms
    await new Promise((r) => { const f = (now) => { t.push(now - last); last = now; if (shadows) requestShadows(); now < end ? requestAnimationFrame(f) : r() }; requestAnimationFrame(f) })
    clearInterval(i); ev('pointerup'); const s = t.slice(3)
    return s.reduce((a, b) => a + b, 0) / s.length
  }
})
// Rondas intercaladas: la frecuencia de la GPU varia y una sola pasada engana
const cases = {
  'girar': { spin: 30, shadows: false },
  'girar con sombras en movimiento': { spin: 30, shadows: true },
}
const result = {}
for (let round = 0; round < 4; round++) {
  for (const quality of ['high', 'medium', 'low']) {
    await page.evaluate((q) => window.__store.getState().setQualityMode(q), quality)
    await page.waitForTimeout(round === 0 ? 2000 : 500)
    for (const [name, options] of Object.entries(cases)) (result[`${quality.padEnd(7)}${name}`] ??= []).push(await page.evaluate((o) => window.__spin(1100, o), options))
  }
}
for (const [name, rows] of Object.entries(result)) {
  const sorted = rows.sort((x, y) => x - y)
  const median = (sorted[1] + sorted[2]) / 2
  console.log(name.padEnd(42), `mediana ${(1000 / median).toFixed(0).padStart(3)} FPS (${median.toFixed(1)} ms)   mejor ${sorted[0].toFixed(1)}   peor ${sorted[3].toFixed(1)}`)
}
await browser.close()
