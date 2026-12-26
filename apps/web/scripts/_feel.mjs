import { chromium } from 'playwright-core'
import { mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'
const dir = mkdtempSync(join(tmpdir(), 'nachos-'))
const launch = () => chromium.launchPersistentContext(dir, { channel: 'chrome', headless: true, viewport: { width: 1920, height: 1080 }, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu'] })
for (const name of ['primera carga', 'segunda carga']) {
  const c = await launch(); const p = await c.newPage(); const t = Date.now(); await p.goto('http://127.0.0.1:5173/')
  await p.getByRole('button', { name: 'Simular entrada' }).waitFor({ timeout: 60000 }); const ui = Date.now() - t
  await p.waitForSelector('[data-scene-ready="true"]', { state: 'attached', timeout: 60000 }); console.log(`${name}: interfaz ${ui} ms, escena ${Date.now() - t} ms`)
  if (name === 'segunda carga') {
    await p.waitForTimeout(2500)
    const s = Date.now(); await p.getByRole('button', { name: 'Simular entrada' }).click()
    await p.waitForFunction(async () => { const { useVehicleStore } = await import('/src/stores/vehicleStore.ts'); return Object.values(useVehicleStore.getState().actors).some((a) => a.motion) }); console.log('entrada: ruta calculada', Date.now() - s, 'ms')
    await p.waitForFunction(() => document.querySelector('[role=tab]').textContent.startsWith('0'), null, { timeout: 40000 }); console.log('entrada: completada', Date.now() - s, 'ms')
    await p.evaluate(() => { window.__w = 0; let l = performance.now(); const f = (n) => { window.__w = Math.max(window.__w, n - l); l = n; requestAnimationFrame(f) }; requestAnimationFrame(f) })
    await p.waitForTimeout(500); await p.locator('button[aria-label^="A-02,"]').first().click({ force: true }); await p.waitForTimeout(1500); console.log('seleccionar: peor cuadro', Math.round(await p.evaluate(() => window.__w)), 'ms')
  }
  await c.close()
}
