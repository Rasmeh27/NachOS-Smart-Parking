import { chromium } from 'playwright-core'
const b = await chromium.launch({ channel: 'msedge', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist'] })
const p = await b.newPage({ viewport: { width: 1920, height: 1080 } }); const t = Date.now()
await p.goto('http://127.0.0.1:5173/'); await p.waitForSelector('[data-scene-ready="true"]', { state: 'attached', timeout: 60000 }); console.log('carga en Edge', Date.now() - t, 'ms')
await p.waitForTimeout(3000)
await p.evaluate(() => { window.__f = []; let l = performance.now(); const f = (n) => { window.__f.push([n, n - l]); l = n; requestAnimationFrame(f) }; requestAnimationFrame(f) })
const seg = async (name, act, ms) => { await p.evaluate(() => (window.__f.length = 0)); await act(); await p.waitForTimeout(ms); const r = await p.evaluate(() => { const d = window.__f.map((x) => x[1]).sort((a, b) => a - b); return `${(1000 / (d.reduce((a, b) => a + b, 0) / d.length)).toFixed(0)} FPS, p95 ${d[Math.floor(d.length * .95)].toFixed(0)} ms, peor ${d.at(-1).toFixed(0)} ms, >50 ms: ${d.filter((x) => x > 50).length}` }); console.log(name.padEnd(22), r) }
await seg('seleccionar espacio', () => p.locator('button[aria-label^="A-02,"]').first().click({ force: true }), 1800)
await seg('girar arrastrando', async () => { await p.mouse.move(1000, 850); await p.mouse.down(); await p.mouse.move(1300, 800, { steps: 60 }); await p.mouse.up() }, 600)
await seg('zoom con rueda', async () => { for (let i = 0; i < 8; i++) { await p.mouse.wheel(0, i < 4 ? -240 : 240); await p.waitForTimeout(60) } }, 700)
await seg('simular entrada', () => p.getByRole('button', { name: 'Simular entrada' }).click(), 12500)
await seg('abrir estadisticas', () => p.getByRole('button', { name: 'Estadísticas' }).click(), 1500)
await b.close()
