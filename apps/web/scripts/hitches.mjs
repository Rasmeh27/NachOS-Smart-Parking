// Busca parones durante la demo de 30 s: node scripts/hitches.mjs
import { chromium } from 'playwright-core'
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu'] })
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
await page.addInitScript(() => {
  window.__log = []
  const P = WebGL2RenderingContext.prototype
  const link = P.linkProgram
  P.linkProgram = function (program) { window.__log.push(['link', performance.now()]); return link.call(this, program) }
  const status = P.getProgramParameter
  P.getProgramParameter = function (program, name) { const t = performance.now(); const r = status.call(this, program, name); const d = performance.now() - t; if (d > 8) window.__log.push([`espera de shader ${d.toFixed(0)} ms`, t]); return r }
})
await page.goto(process.env.BASE_URL ?? 'http://127.0.0.1:5173/')
await page.waitForSelector('[data-scene-ready="true"]', { state: 'attached', timeout: 45000 })
await page.waitForTimeout(3000)
await page.evaluate(() => {
  window.__log.length = 0
  window.__start = performance.now()
  window.__frames = []
  let last = performance.now()
  const f = (n) => { window.__frames.push(n - last); if (n - last > 34) window.__log.push([`cuadro de ${(n - last).toFixed(0)} ms`, last]); last = n; requestAnimationFrame(f) }
  requestAnimationFrame(f)
})
await page.getByRole('button', { name: 'Reproducir demo de 30 s' }).click()
await page.waitForTimeout(31000)
const result = await page.evaluate(() => {
  const t = window.__frames.slice(5).sort((a, b) => a - b)
  return { log: window.__log.map(([k, at]) => `${((at - window.__start) / 1000).toFixed(2)} s  ${k}`), fps: 1000 / (t.reduce((a, b) => a + b, 0) / t.length), p95: t[Math.floor(t.length * 0.95)], p99: t[Math.floor(t.length * 0.99)], max: t.at(-1) }
})
console.log(result.log.join('\n') || 'sin parones')
console.log(`media ${result.fps.toFixed(0)} FPS, p95 ${result.p95.toFixed(1)} ms, p99 ${result.p99.toFixed(1)} ms, peor ${result.max.toFixed(0)} ms`)
await browser.close()
