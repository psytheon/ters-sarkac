// Yayındaki uygulamada temel kullanım denemesi: URL=http://... node scripts/smoke.mjs
import { chromium } from 'playwright-core'
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] })
const p = await b.newPage({ viewport: { width: 1440, height: 900 } })
const errors = []
p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
p.on('response', (r) => r.status() >= 400 && errors.push(r.status() + ' ' + r.url()))
const ok = (n, v) => { console.log(v ? 'TAMAM' : 'HATA ', n); if (!v) process.exitCode = 1 }
const num = (t) => parseFloat(t.replace('−', '-').replace(',', '.'))
const read = async () => [...(await p.locator('.now b').allTextContents()), await p.locator('.time').textContent()].map(num)
const scene = async (name) => { await p.locator('.wide .menu-btn').click(); await p.locator('.pop button', { hasText: name }).click() }
await p.goto(process.env.URL ?? 'http://localhost:5199/')
await p.waitForFunction(() => parseFloat(document.querySelector('.time')?.textContent) >= 4, null, { timeout: 40000 }).catch(() => {})
console.log('sahne ve 4 s benzetim:', Math.round(await p.evaluate(() => performance.now())), 'ms')
let r = await read(); ok(`LQR dengede ${r}`, Math.abs(r[0]) < 1 && r[3] > 1)
await p.getByLabel('Sağa dürt').click(); await p.waitForTimeout(500)
r = await read(); ok(`dürtme etkili ${r}`, Math.abs(r[0]) > 1 || Math.abs(r[1]) > 5)
await p.getByLabel('Duraklat').click(); await p.waitForTimeout(150); const a = await read(); await p.waitForTimeout(500); ok('duraklatma', a[3] === (await read())[3])
await scene('Kontrolsüz'); await p.waitForTimeout(4000); r = await read(); ok(`kontrolsüz devrilir ${r}`, Math.abs(r[0]) > 10)
await scene('Aşağıdan kaldırma'); await p.waitForTimeout(9000); r = await read(); ok(`kaldırma ${r}`, Math.abs(r[0]) < 1)
await p.getByRole('button', { name: 'Ayarlar' }).click(); await p.getByRole('button', { name: 'PID', exact: true }).click(); ok('PID kazançları', await p.getByText('Konum kazancı').isVisible())
await p.keyboard.press('Escape'); ok('Escape paneli kapatır', !(await p.locator('.panel').isVisible()))
const [dl] = await Promise.all([p.waitForEvent('download'), p.getByText('CSV indir').click()]); ok('CSV ' + dl.suggestedFilename(), true)
// Sürprizler: ekranı tarayıp tıklanabilir nesneleri dener.
const found = new Set()
for (const [x, y] of [[0.22, 0.24], [0.905, 0.255], [0.93, 0.25], [0.91, 0.895], [0.94, 0.27], [0.92, 0.9]]) for (const d of [0, 0.012]) {
  await p.mouse.click(1440 * (x + d), 900 * y); await p.waitForTimeout(200)
  const t = await p.locator('.toast').textContent({ timeout: 300 }).catch(() => null); if (t) found.add(t)
}
ok('sürprizler: ' + [...found].join(' / '), found.size > 0)
await p.getByRole('button', { name: 'Analiz' }).click(); ok('analiz', await p.getByRole('heading', { name: 'Transfer fonksiyonları' }).waitFor({ timeout: 8000 }).then(() => true, () => false))
await p.waitForTimeout(800); ok('analiz grafikleri', (await p.locator('.page .uplot canvas').count()) === 5)
await p.getByRole('button', { name: 'Yöntem' }).click(); ok('yöntem', await p.getByRole('heading', { name: 'Hareket denklemleri' }).waitFor({ timeout: 8000 }).then(() => true, () => false))
await p.setViewportSize({ width: 390, height: 844 }); await p.getByRole('button', { name: 'Benzetim' }).click(); await p.waitForTimeout(800)
const card = async () => Math.round((await p.locator('.signals').boundingBox()).height)
if (await p.locator('.signals .uplot').count()) await p.locator('.signals .link').last().click()
await p.locator('.signals .sig').nth(1).click(); await p.waitForTimeout(500)
ok(`telefonda tek grafik, kart ${await card()} px`, (await p.locator('.signals .uplot').count()) === 1 && (await card()) < 190)
await p.locator('.signals .sig').nth(0).click(); await p.waitForTimeout(200); ok('telefonda grafik değişir', (await p.locator('.signals .sig').nth(0).getAttribute('aria-pressed')) === 'true')
if (process.env.SHOT) { await p.screenshot({ path: process.env.SHOT + '/tel.png' }); await p.setViewportSize({ width: 844, height: 390 }); await p.waitForTimeout(1500); await p.screenshot({ path: process.env.SHOT + '/yatay.png' }); await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(300) }
ok('telefonda yatay taşma yok', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.glass')].every((e) => { const b = e.getBoundingClientRect(); return b.left >= 0 && b.right <= innerWidth + 1 })))
ok('konsol hatası yok ' + errors.join(' | '), errors.length === 0)
await b.close()
