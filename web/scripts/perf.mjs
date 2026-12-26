// Kare hızı ve çizim yükü: tam, merceksiz, camsız.
import { chromium } from 'playwright-core'
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] })
const p = await b.newPage({ viewport: { width: 1600, height: 950 } })
await p.goto((process.env.URL ?? 'http://localhost:5199/') + '?' + (process.env.Q ?? '')); await p.waitForTimeout(12000)
const fps = () => p.evaluate(() => new Promise((r) => { let n = 0; const t = performance.now(); const f = () => (++n, performance.now() - t < 2500 ? requestAnimationFrame(f) : r(n / 2.5 + ' fps, tuval ' + document.querySelector('.stage canvas').width)); f() }))
console.log('tam', await fps())
await p.addStyleTag({ content: '.dock,.tabs,.gear{backdrop-filter:blur(22px) saturate(1.7) !important}' }); console.log('merceksiz', await fps())
await p.addStyleTag({ content: '.glass{backdrop-filter:none !important}' }); console.log('camsız', await fps())
await b.close()
