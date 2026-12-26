/**
 * Integracion En vivo con la API y la vision reales, sin encender ninguna camara.
 *   node scripts/e2e-live.mjs <foto-zona-a> <calibracion.json>
 * Comprueba: calibracion importada, deteccion, estados en el mapa 3D, historial y perdida de senal.
 */
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright-core'

const [photo, calibration] = process.argv.slice(2)
assert.ok(photo && calibration, 'Indica la foto y la calibración')
const out = '../../.artifacts/live'
await mkdir(out, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu'] })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'es-DO' })
page.setDefaultTimeout(12000)
const problems = []
// Parte de un servicio en reposo aunque una prueba anterior quedara a medias
await fetch('http://127.0.0.1:8010/capture/stop', { method: 'POST' })
page.on('pageerror', (error) => problems.push(error.message))
page.on('console', (message) => message.type() === 'error' && problems.push(message.text().slice(0, 300)))
const shot = (name) => page.screenshot({ path: `${out}/${name}.png` })
const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
const statuses = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('button[aria-label*=", "]')].map((b) => b.getAttribute('aria-label').split(', ')).filter(([id]) => /^[AB]-0\d$/.test(id))))

await page.goto(process.env.BASE_URL ?? 'http://127.0.0.1:5173/')
await page.waitForSelector('[data-scene-ready="true"]', { state: 'attached', timeout: 45000 })
await page.getByRole('radio', { name: 'En vivo' }).click()
await page.waitForTimeout(1500)
console.log('sin camara:', JSON.stringify(await statuses()))
assert.ok(Object.values(await statuses()).every((s) => s === 'Por verificar'))

await page.getByRole('button', { name: 'Cámaras' }).click()
await page.getByRole('button', { name: 'Calibrar espacios' }).click()
await page.locator('input[accept*="json"]').setInputFiles(calibration)
await page.locator('input[accept="image/jpeg,image/png,image/webp"]').setInputFiles(photo)
await page.getByAltText('Fotograma para calibrar').waitFor()
await click('Detectar')
await page.getByText(/vehículos detectados/).waitFor({ timeout: 30000 })
await page.waitForTimeout(400)
await shot('calibracion')
await click('Guardar')
await page.getByText('Calibración guardada').waitFor()
await click('Volver a cámaras')

await page.getByRole('radio', { name: 'Archivo' }).click()
await page.locator('input[accept^="video"]').setInputFiles(photo)
await page.getByRole('button', { name: photo.split(/[\\/]/).pop() }).waitFor({ timeout: 15000 })
await click('Iniciar captura')
await page.getByRole('button', { name: 'Detener captura' }).waitFor({ timeout: 30000 })
await page.waitForTimeout(8000)
await shot('camara')
await page.getByRole('button', { name: 'Vista general' }).click()
await page.waitForTimeout(3500)
const seen = await statuses()
console.log('con foto A:', JSON.stringify(seen))
await page.locator('button[aria-label^="A-02,"]').first().click({ force: true })
await page.waitForTimeout(1800)
await shot('mapa')
const detail = await page.getByRole('region', { name: 'Detalle de A-02' }).innerText()
assert.match(detail, /Hora de llegada desconocida/, 'no se debe inventar la hora de llegada')
assert.deepEqual([seen['A-01'], seen['A-02'], seen['A-03'], seen['A-04']], ['Ocupado', 'Ocupado', 'Disponible', 'Ocupado'])
assert.ok(['B-01', 'B-02', 'B-03', 'B-04'].every((id) => seen[id] === 'Por verificar'), 'la zona sin cámara no se da por libre')

await page.getByRole('button', { name: 'Historial' }).first().click()
await page.waitForTimeout(900)
await shot('historial')
await page.getByRole('button', { name: 'Estadísticas' }).click()
await page.waitForTimeout(1200)
await shot('estadisticas')
await page.getByRole('button', { name: 'Cámaras' }).click()
await click('Detener captura')
await page.getByRole('button', { name: 'Iniciar captura' }).waitFor()
await page.getByRole('button', { name: 'Vista general' }).click()
await page.waitForTimeout(1500)
const after = await statuses()
console.log('captura detenida:', JSON.stringify(after))
assert.ok(!Object.values(after).includes('Disponible'), 'sin cámara nada figura como disponible')
await shot('sin-senal')
await browser.close()
console.log(problems.length ? `Errores de consola:\n${[...new Set(problems)].join('\n')}` : 'Integración En vivo correcta, sin errores de consola.')
