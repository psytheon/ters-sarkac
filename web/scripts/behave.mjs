// Gerçek arayüzde yön, sınır ve düğme davranışları.
import { chromium } from 'playwright-core'
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] })
const p = await b.newPage({ viewport: { width: 1440, height: 900 } }); const errs = []
p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()))
const num = (t) => parseFloat(t.replace('−', '-').replace(',', '.')), W = (t) => p.waitForTimeout(t)
const read = async () => [...(await p.locator('.now b').allTextContents()), await p.locator('.time').textContent()].map(num)
const say = (n, v) => console.log(n.padEnd(30), v)
const pick = async (menu, item) => { await p.locator('.menu-btn', { hasText: menu }).first().click(); await p.locator('.pop button', { hasText: item }).first().click() }
const slide = async (label, val) => { const s = p.locator('.slider', { hasText: label }).locator('input'); await s.fill(String(val)) }
await p.goto('http://localhost:8090/?senaryo=lqr'); await p.waitForFunction(() => parseFloat(document.querySelector('.time')?.textContent) >= 4)
await p.getByLabel('Sağa dürt').click(); let pk = [0, 0]; for (let i = 0; i < 12; i++) { await W(60); const r = await read(); if (Math.abs(r[1]) > Math.abs(pk[1])) pk = r } say('sağa dürtme: araba sağa mı', pk)
await W(4000); await p.getByLabel('Sola dürt').click(); pk = [0, 0]; for (let i = 0; i < 12; i++) { await W(60); const r = await read(); if (Math.abs(r[1]) > Math.abs(pk[1])) pk = r } say('sola dürtme: araba sola mı', pk)
await W(4000); for (let i = 0; i < 4; i++) { await p.getByLabel('Sağa dürt').click(); await W(150) } const msg = await p.locator('.toast').textContent({ timeout: 5000 }).catch(() => 'bildirim yok'); await W(1500); say('art arda 4 dürtme sonrası', await read()); say('  devrilme bildirimi', msg)
await p.getByLabel('Baştan başlat').click(); await W(400); say('baştan başlat (süre~0,4)', await read())
await p.getByRole('button', { name: 'Ayarlar' }).click()
await slide('Hedef konum', 0.5); await W(5000); say('hedef 0,5 m', await read())
await p.getByText('Sarkaç ve araba').click(); await slide('Başlangıç açısı', -15); await W(150); say('başlangıç -15', await read())
await slide('Sarkaç kütlesi', 0.5); await slide('Yarı boy l', 0.36); await W(4000); say('ağır uzun sarkaç', await read())
await p.getByText('Işık ve oynatma').click(); await p.getByRole('button', { name: '0,1×' }).click(); let a = await read(); await W(2000); let c = await read(); say('0,1x: 2 s içinde ilerleme', (c[3] - a[3]).toFixed(1))
await p.getByRole('button', { name: '2×', exact: true }).click(); a = await read(); await W(2000); c = await read(); say('2x: 2 s içinde ilerleme', (c[3] - a[3]).toFixed(1))
await p.getByRole('button', { name: '1×', exact: true }).click(); a = await read(); await W(3000); c = await read(); say('1x: 3 s içinde ilerleme', (c[3] - a[3]).toFixed(1))
await p.keyboard.press('Escape')
for (const s of ['PID ile denge', 'Yalnız açı PID', 'Aşağıdan kaldırma', 'Gürültülü sensör', 'Kontrolsüz']) { await pick(/LQR|PID|kaldırma|sensör|Kontrolsüz/, s); await W(6000); say(s, await read()) }
for (const k of ['Karşıdan', 'Mafsal', 'Takip', 'Alçak açı', 'Genel']) await pick('Kamera', k)
await W(2500)
await p.getByRole('button', { name: 'Yöntem' }).click(); await W(1500); await p.getByRole('button', { name: 'Benzetim' }).click(); a = await read(); await W(1000); c = await read(); say('sekme dönüşü akıyor mu', (c[3] - a[3]).toFixed(1))
// Duvardaki ışık anahtarı: bulunabiliyor mu, iki yönde de çalışıyor mu
let hit = null
for (let y = 480; y < 600 && !hit; y += 22) for (let x = 1180; x <= 1330 && !hit; x += 14) { await p.mouse.move(x, y); await W(16); if (await p.evaluate(() => document.body.style.cursor === 'pointer')) hit = [x, y] }
say('ışık anahtarı', hit ?? 'BULUNAMADI')
if (hit) for (let i = 0; i < 2; i++) { await p.mouse.click(...hit); await W(900); say('  tıklama ' + (i + 1), await p.locator('.toast').textContent({ timeout: 400 }).catch(() => 'bildirim yok')); await p.screenshot({ path: process.argv[2] + `/anahtar${i}.png` }) }
say('hatalar', errs.length ? errs.join('|') : 'yok'); await b.close()
