/**
 * Cuadros dibujados sin tocar nada: en reposo deberian ser casi cero.
 *   node scripts/idle.mjs            (CHANNEL=msedge para medir en Edge)
 */
import { chromium } from 'playwright-core'
const browser = await chromium.launch({ channel: process.env.CHANNEL ?? 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu'] })
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
await page.addInitScript(() => {
  window.__frames = 0; let tick = 0, seen = -1
  const loop = () => { tick++; requestAnimationFrame(loop) }; requestAnimationFrame(loop)
  for (const name of ['drawElements', 'drawElementsInstanced']) { const original = WebGL2RenderingContext.prototype[name]; WebGL2RenderingContext.prototype[name] = function (...a) { if (tick !== seen) { seen = tick; window.__frames++ } return original.apply(this, a) } }
})
await page.goto(process.env.BASE_URL ?? 'http://127.0.0.1:5173/')
await page.waitForSelector('[data-scene-ready="true"]', { state: 'attached', timeout: 60000 })
await page.waitForTimeout(5000)
const count = async (name, ms = 5000) => { const a = await page.evaluate(() => window.__frames); await page.waitForTimeout(ms); const b = await page.evaluate(() => window.__frames); console.log(`${name.padEnd(30)} ${((b - a) / (ms / 1000)).toFixed(1)} cuadros por segundo`) }
await count('mapa en reposo')
await page.locator('button[aria-label^="A-02,"]').first().click({ force: true }); await page.waitForTimeout(2500)
await count('con tarjeta abierta')
await page.getByRole('radio', { name: 'En vivo' }).click(); await page.waitForTimeout(3000)
await count('en vivo, sin captura')
await page.getByRole('radio', { name: 'Demo' }).click()
await page.getByRole('button', { name: 'Historial' }).first().click(); await page.waitForTimeout(1500)
await count('historial (mapa tapado)')
await page.getByRole('button', { name: 'Cámaras' }).first().click(); await page.waitForTimeout(1500)
await count('cámaras')
await browser.close()
