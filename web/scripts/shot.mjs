// node scripts/shot.mjs <çıktı klasörü> ad=sorgu[@bekleme ms][@GxY] ...
import { chromium } from 'playwright-core'
const [dir, ...jobs] = process.argv.slice(2)
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] })
await Promise.all(jobs.map(async (j) => {
  const i = j.indexOf('='), name = j.slice(0, i), [query, wait = '5000', size = '1600x950'] = j.slice(i + 1).split('@')
  const [width, height] = size.split('x').map(Number)
  const p = await b.newPage({ viewport: { width, height } })
  p.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log(name, m.type(), m.text().slice(0, 300)))
  p.on('pageerror', (e) => console.log(name, 'HATA', e.message.slice(0, 300)))
  await p.goto((process.env.URL ?? 'http://localhost:5199/') + '?' + query)
  await p.waitForTimeout(+wait)
  if (process.env.FPS) console.log(name, 'fps', await p.evaluate(() => new Promise((r) => { let n = 0; const t = performance.now(); const f = () => (++n, performance.now() - t < 2000 ? requestAnimationFrame(f) : r(n / 2)); f() })), await p.evaluate(() => { const g = document.createElement('canvas').getContext('webgl2'); return g.getParameter(g.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL) }))
  await p.screenshot({ path: `${dir}/${name}.png`, fullPage: process.env.FULL === '1' })
}))
await b.close()
