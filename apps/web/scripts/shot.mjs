// Captura rapida para desarrollo: node scripts/shot.mjs <salida.png> [ancho] [alto] [ruta] [js previo] [espera ms]
import { chromium } from 'playwright-core'
const [out, w = '1440', h = '900', path = '/', script = '', wait = '3500'] = process.argv.slice(2)
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] })
const page = await browser.newPage({ viewport: { width: +w, height: +h } })
const logs = []
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && logs.push(`${m.type()}: ${m.text().slice(0, 600)}`))
page.on('pageerror', (e) => logs.push(`pageerror: ${e.message.slice(0, 900)}`))
await page.goto(`${process.env.BASE_URL ?? 'http://127.0.0.1:5173'}${path}`)
await page.waitForTimeout(+wait)
if (script) { console.log('->', JSON.stringify(await page.evaluate(script))); await page.waitForTimeout(1800) }
await page.screenshot({ path: out })
console.log([...new Set(logs)].slice(0, 12).join('\n') || 'sin errores de consola')
await browser.close()
