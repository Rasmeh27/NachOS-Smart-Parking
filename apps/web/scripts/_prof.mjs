import { chromium } from 'playwright-core'
import { mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'
const dir = mkdtempSync(join(tmpdir(), 'nachos-'))
const launch = () => chromium.launchPersistentContext(dir, { channel: 'chrome', headless: true, viewport: { width: 1920, height: 1080 }, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu'] })
let c = await launch(); let p = await c.newPage(); await p.goto('http://127.0.0.1:5173/'); await p.waitForSelector('[data-scene-ready="true"]', { state: 'attached', timeout: 60000 }); await p.waitForTimeout(1500); await c.close()
c = await launch(); p = await c.newPage(); const s = await c.newCDPSession(p); await s.send('Profiler.enable'); await s.send('Profiler.setSamplingInterval', { interval: 300 })
const top = (profile, n) => { const self = new Map(), byId = new Map(profile.nodes.map((x) => [x.id, x])); profile.samples.forEach((id, i) => { const f = byId.get(id).callFrame; const k = `${f.functionName || '(anon)'} ${f.url.split('/').pop().split('?')[0]}:${f.lineNumber}`; self.set(k, (self.get(k) ?? 0) + profile.timeDeltas[i] / 1000) }); console.log([...self].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${v.toFixed(0).padStart(6)} ms  ${k}`).join('\n')) }
await s.send('Profiler.start'); const t = Date.now(); await p.goto('http://127.0.0.1:5173/'); await p.waitForSelector('[data-scene-ready="true"]', { state: 'attached', timeout: 60000 }); console.log('segunda carga', Date.now() - t, 'ms'); top((await s.send('Profiler.stop')).profile, 14)
await p.waitForTimeout(2500); await s.send('Profiler.start'); await p.locator('button[aria-label^="A-02,"]').first().click({ force: true }); await p.waitForTimeout(900); console.log('--- seleccionar'); top((await s.send('Profiler.stop')).profile, 12)
await c.close()
