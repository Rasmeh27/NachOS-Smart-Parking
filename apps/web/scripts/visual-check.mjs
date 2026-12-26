/**
 * Validacion visual: abre la app en Chrome con GPU y captura los estados clave en varios tamanos.
 *   pnpm visual                  todos los escenarios
 *   pnpm visual overview studio  solo los que contengan esos textos
 * Requiere la app en BASE_URL (por defecto http://127.0.0.1:5173) y Google Chrome instalado.
 */
import { mkdir } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const base = process.env.BASE_URL ?? 'http://127.0.0.1:5173'
const out = process.env.OUT_DIR ?? resolve(dirname(fileURLToPath(import.meta.url)), '../../../.artifacts/visual')
const filters = process.argv.slice(2)
const parallel = Number(process.env.PARALLEL ?? 3)

const label = (id) => (page) => page.locator(`button[aria-label^="${id},"]`).last().click({ force: true })
const button = (name) => (page) => page.getByRole('button', { name, exact: true }).first().click()
const wait = (ms) => (page) => page.waitForTimeout(ms)

const scenarios = [
  { name: 'overview-1920x1080', size: [1920, 1080] },
  { name: 'overview-1440x900', size: [1440, 900] },
  { name: 'overview-1366x768', size: [1366, 768] },
  { name: 'mobile-390x844', size: [390, 844], mobile: true },
  { name: 'mobile-seleccion', size: [390, 844], mobile: true, steps: [label('A-02'), wait(2200)] },
  { name: 'tablet-820x1180', size: [820, 1180] },
  { name: 'tablet-1024x768', size: [1024, 768] },
  { name: 'seleccion-ocupado', size: [1440, 900], steps: [label('A-02'), wait(2200)] },
  { name: 'seleccion-disponible', size: [1920, 1080], steps: [label('A-03'), wait(2200)] },
  { name: 'seleccion-zona-b', size: [1440, 900], steps: [label('B-02'), wait(2200)] },
  { name: 'vista-superior', size: [1440, 900], steps: [(p) => p.getByRole('radio', { name: 'Superior' }).click(), wait(2400)] },
  { name: 'edificios-ocultos', size: [1440, 900], steps: [button('Ocultar edificios'), wait(2000)] },
  { name: 'mal-estacionado', size: [1440, 900], steps: [button('Mal estacionado'), wait(19000)] },
  { name: 'sin-conexion', size: [1440, 900], steps: [button('Perder conexión'), wait(1500)] },
  { name: 'camaras', size: [1440, 900], path: '/#/camaras', steps: [wait(1200)] },
  { name: 'calibracion', size: [1440, 900], path: '/#/camaras', steps: [button('Practicar calibración'), wait(2600)] },
  { name: 'historial', size: [1440, 900], path: '/#/historial' },
  { name: 'estadisticas', size: [1440, 900], path: '/#/estadisticas', steps: [wait(1200)] },
  { name: 'configuracion', size: [1440, 900], path: '/#/configuracion' },
  { name: 'calidad-baja', size: [1440, 900], path: '/#/configuracion', steps: [(p) => p.getByRole('radio', { name: 'Baja' }).click(), (p) => p.getByRole('button', { name: 'Vista general' }).click(), wait(2500)] },
  { name: 'mobile-estadisticas', size: [390, 844], mobile: true, path: '/#/estadisticas', steps: [wait(1200)] },
  { name: 'studio-16x9', size: [1920, 1080], path: '/?studio=16:9' },
  { name: 'studio-9x16', size: [1080, 1920], path: '/?studio=9:16', steps: [(p) => p.keyboard.press('h'), wait(900)] },
  { name: 'studio-4x5', size: [1440, 900], path: '/?studio=4:5' },
  { name: 'studio-1x1', size: [1440, 900], path: '/?studio=1:1' },
  { name: 'studio-comparar', size: [1920, 1080], path: '/?studio=16:9&compare=1', steps: [wait(800)] },
  { name: 'studio-comparar-9x16', size: [1440, 900], path: '/?studio=9:16&compare=1', steps: [wait(800)] },
  { name: 'demo-07s', size: [1920, 1080], steps: [button('Reproducir demo de 30 s'), wait(8500)] },
  { name: 'demo-13s', size: [1920, 1080], steps: [button('Reproducir demo de 30 s'), wait(13500)] },
  { name: 'demo-18s', size: [1920, 1080], steps: [button('Reproducir demo de 30 s'), wait(18300)] },
  { name: 'demo-22s', size: [1920, 1080], steps: [button('Reproducir demo de 30 s'), wait(22300)] },
  { name: 'demo-25s', size: [1920, 1080], steps: [button('Reproducir demo de 30 s'), wait(25800)] },
].filter(({ name }) => filters.length === 0 || filters.some((text) => name.includes(text)))

await mkdir(out, { recursive: true })
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu'],
})
const problems = []

async function capture({ name, size: [width, height], path = '/', mobile = false, steps = [] }) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: mobile, isMobile: mobile, deviceScaleFactor: mobile ? 2 : 1, locale: 'es-DO' })
  const page = await context.newPage()
  page.on('pageerror', (error) => problems.push(`${name}: ${error.message}`))
  page.on('console', (message) => message.type() === 'error' && problems.push(`${name}: ${message.text().slice(0, 300)}`))
  try {
    await page.goto(base + path)
    await page.waitForSelector('[data-scene-ready="true"]', { state: 'attached', timeout: 45000 })
    await page.waitForTimeout(3200)
    for (const step of steps) await step(page)
    await page.screenshot({ path: resolve(out, `${name}.png`) })
    console.log(`listo  ${name}`)
  } catch (error) {
    problems.push(`${name}: ${error.message.split('\n')[0]}`)
  } finally {
    await context.close()
  }
}

const queue = [...scenarios]
await Promise.all(Array.from({ length: parallel }, async () => {
  for (let next = queue.shift(); next; next = queue.shift()) await capture(next)
}))
await browser.close()
console.log(problems.length === 0 ? '\nSin errores de ejecución.' : `\nProblemas:\n${[...new Set(problems)].join('\n')}`)
process.exitCode = problems.length === 0 ? 0 : 1
