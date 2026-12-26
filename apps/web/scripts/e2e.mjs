/**
 * Pruebas de flujos reales en Chrome: pnpm e2e
 * Requiere la app en BASE_URL. Cada flujo usa su propio contexto y corren en paralelo.
 */
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const base = process.env.BASE_URL ?? 'http://127.0.0.1:5173'
const only = process.argv.slice(2)
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu'] })

async function open(path = '/', options = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'es-DO', acceptDownloads: true, ...options })
  const page = await context.newPage()
  page.problems = []
  page.on('pageerror', (error) => page.problems.push(error.message))
  page.on('console', (message) => message.type() === 'error' && !/ERR_CONNECTION_REFUSED|WebSocket connection/.test(message.text()) && page.problems.push(message.text()))
  await page.goto(base + path)
  await page.waitForSelector('[data-scene-ready="true"]', { state: 'attached', timeout: 45000 })
  await page.waitForTimeout(2300)
  return page
}
const counts = (page) => page.getByRole('tab').evaluateAll((tabs) => tabs.map((tab) => parseInt(tab.textContent, 10)))
const expectCounts = async (page, expected, timeout = 26000) => {
  const deadline = Date.now() + timeout
  let current
  do {
    current = await counts(page)
    if (String(current) === String(expected)) return
    await page.waitForTimeout(150)
  } while (Date.now() < deadline)
  assert.deepEqual(current, expected)
}
const click = (page, name) => page.getByRole('button', { name, exact: true }).first().click()

const flows = {
  async 'estado inicial basado en las fotografías'() {
    const page = await open()
    await expectCounts(page, [1, 6, 1])
    return page
  },
  async 'seleccionar en el mapa 3D, no solo en la lista'() {
    const page = await open()
    // El punto se toma de la etiqueta y se pulsa mas abajo, directamente sobre el lienzo
    const box = await page.locator('button[aria-label^="A-01,"]').first().boundingBox()
    const point = [box.x + box.width / 2, box.y + box.height + 34]
    assert.equal(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.tagName, point), 'CANVAS')
    await page.mouse.move(...point)
    await page.waitForTimeout(150)
    assert.equal(await page.evaluate(() => document.body.style.cursor), 'pointer')
    await page.mouse.click(...point)
    const card = page.getByRole('region', { name: 'Detalle de A-01' })
    await card.waitFor()
    assert.match(await card.innerText(), /Tiempo de ocupación/)
    await page.mouse.move(900, 500)
    await page.mouse.down()
    await page.mouse.move(980, 520, { steps: 6 })
    await page.mouse.up()
    assert.equal(await card.count(), 1, 'arrastrar no debe cambiar la seleccion')
    return page
  },
  async 'cronómetro y hora de llegada desconocida'() {
    const page = await open()
    await page.locator('button[aria-label^="A-02,"]').last().click({ force: true })
    const timer = page.getByText(/^\d\d:\d\d:\d\d$/).first()
    const before = await timer.innerText()
    await page.waitForTimeout(2300)
    assert.notEqual(await timer.innerText(), before)
    await page.locator('button[aria-label^="B-03,"]').first().click({ force: true })
    await page.getByText('Hora de llegada desconocida').waitFor()
    await page.getByText('Observado desde').waitFor()
    return page
  },
  async 'entrada y salida simuladas'() {
    const page = await open()
    await click(page, 'Simular entrada')
    await expectCounts(page, [0, 7, 1])
    await click(page, 'Simular salida')
    await expectCounts(page, [1, 6, 1])
    await click(page, 'Reiniciar')
    await expectCounts(page, [1, 6, 1], 3000)
    return page
  },
  async 'pérdida de conexión nunca muestra disponibles'() {
    const page = await open()
    await click(page, 'Perder conexión')
    await expectCounts(page, [0, 0, 8], 3000)
    assert.match(await page.getByRole('status').first().innerText(), /Sin conexión/)
    await click(page, 'Reconectar')
    await expectCounts(page, [1, 6, 1], 3000)
    return page
  },
  async 'mal estacionado: alerta y falso positivo'() {
    const page = await open()
    await click(page, 'Mal estacionado')
    const alert = page.getByText('Posible estacionamiento incorrecto entre A-02 y A-03.').first()
    await alert.waitFor({ timeout: 30000 })
    await expectCounts(page, [0, 6, 2], 3000)
    await click(page, 'Descartar')
    await expectCounts(page, [1, 6, 1], 3000)
    return page
  },
  async 'estado manual reservado'() {
    const page = await open()
    await page.locator('button[aria-label^="A-03,"]').last().click({ force: true })
    await click(page, 'Gestionar')
    await click(page, 'Reservar')
    await expectCounts(page, [0, 6, 1], 3000)
    await click(page, 'Liberar')
    await expectCounts(page, [1, 6, 1], 3000)
    return page
  },
  async 'demo automática completa y repetible'() {
    const page = await open()
    await click(page, 'Reproducir demo de 30 s')
    await page.waitForTimeout(900)
    await click(page, 'Pausar')
    await page.getByText('En pausa').waitFor()
    await click(page, 'Continuar')
    await expectCounts(page, [0, 7, 1], 24000)
    await expectCounts(page, [1, 6, 1], 14000)
    await page.getByRole('button', { name: 'Reproducir demo de 30 s' }).waitFor({ timeout: 14000 })
    return page
  },
  async 'calibración: dibujar, guardar y exportar'() {
    const page = await open('/#/camaras')
    await click(page, 'Practicar calibración')
    const image = page.getByAltText('Fotograma para calibrar')
    await image.waitFor()
    await page.waitForTimeout(600)
    await page.getByRole('button', { name: 'B-01' }).last().click()
    const box = await image.boundingBox()
    for (const [x, y] of [[0.62, 0.3], [0.9, 0.3], [0.9, 0.7]]) await page.mouse.click(box.x + box.width * x, box.y + box.height * y)
    assert.equal(await page.getByRole('button', { name: /^Vértice/ }).count(), 3)
    await click(page, 'Guardar')
    await page.getByText('Calibración guardada').waitFor()
    const [download] = await Promise.all([page.waitForEvent('download'), click(page, 'Exportar')])
    assert.equal(download.suggestedFilename(), 'calibracion-cam-01.json')
    return page
  },
  async 'en vivo sin servicios: nada figura como disponible'() {
    const page = await open()
    await page.getByRole('radio', { name: 'En vivo' }).click()
    await expectCounts(page, [0, 0, 8], 6000)
    assert.equal(await page.getByText('Datos simulados').count(), 0)
    return page
  },
  async 'studio: grabación de la escena 3D'() {
    const page = await open('/?studio=9:16')
    const waiting = page.waitForEvent('download', { timeout: 150000 })
    await click(page, 'Grabar 3D')
    if (!process.env.KEEP_VIDEO) {
      await page.waitForTimeout(5000)
      await click(page, 'Exportando, detener')
    }
    const file = await waiting
    assert.equal(file.suggestedFilename(), 'nachos-smart-parking-9x16.mp4')
    if (process.env.KEEP_VIDEO) await file.saveAs(process.env.KEEP_VIDEO)
    return page
  },
  async 'móvil: tocar un espacio abre la hoja inferior'() {
    const page = await open('/', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })
    await page.locator('button[aria-label^="A-04,"]').first().tap({ force: true })
    await page.getByRole('region', { name: 'Detalle de A-04' }).waitFor()
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    assert.ok(overflow <= 0, 'no debe haber desplazamiento horizontal')
    return page
  },
}

const queue = Object.entries(flows).filter(([name]) => only.length === 0 || only.some((text) => name.includes(text)))
let failed = 0
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let next = queue.shift(); next; next = queue.shift()) {
    const [name, run] = next
    const start = Date.now()
    try {
      const page = await run()
      assert.deepEqual(page.problems, [], 'errores de consola')
      console.log(`ok     ${name} (${((Date.now() - start) / 1000).toFixed(1)} s)`)
      await page.context().close()
    } catch (error) {
      failed++
      console.log(`FALLA  ${name}\n       ${error.message.split('\n').slice(0, 6).join('\n       ')}`)
    }
  }
}))
await browser.close()
console.log(failed === 0 ? '\nTodos los flujos pasan.' : `\n${failed} flujos fallan.`)
process.exitCode = failed === 0 ? 0 : 1
