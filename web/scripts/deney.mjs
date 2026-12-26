// Rapor için istatistiksel deneyler: gürültü tekrarı, parametre belirsizliği, çekim bölgesi, filtre frekansı.
import { writeFileSync } from 'node:fs'
import { createServer } from 'vite'
const v = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error' })
const { DEFAULT_PARAMS: P } = await v.ssrLoadModule('/src/core/model.ts')
const { DEFAULT_CONFIG: C, Simulator, RAIL } = await v.ssrLoadModule('/src/core/sim.ts')
const D = Math.PI / 180
const uni = (seed) => { let a = seed; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }
const gauss = (u) => () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u())
const stat = (a) => { const m = a.reduce((x, y) => x + y, 0) / a.length; return { ort: m, ss: Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1)) } }
/** Koşu: açının ve kuvvetin son 8 s etkin değeri, toplam ∫F²dt, dengede mi, en büyük konum. */
function kos(mode, { th0 = 10, T = 12, seed, fc = 25, plant } = {}) {
  const s = new Simulator(P, { ...C, mode, sensor: { ...C.sensor, enabled: seed !== undefined, fc } }, [0, 0, th0 * D, 0])
  if (seed !== undefined) s.gauss = gauss(uni(seed))
  if (plant) s.p = plant // kazançlar anma değerleriyle kalır
  let th2 = 0, u2 = 0, J = 0, n = 0, maxX = 0, son = 0; const N = Math.round(T * 1000)
  for (let i = 1; i <= N; i++) {
    s.step(); J += s.u * s.u * 1e-3; maxX = Math.max(maxX, Math.abs(s.state[0]))
    if (i > N - 8000) { th2 += s.state[2] ** 2; u2 += s.u ** 2; n++ }
    if (i > N - 1000) son = Math.max(son, Math.abs(Math.atan2(Math.sin(s.state[2]), Math.cos(s.state[2]))))
  }
  return { rms: Math.sqrt(th2 / n) / D, urms: Math.sqrt(u2 / n), J, maxX, denge: son < 2 * D }
}
const out = {}
for (const mode of ['pid', 'lqr']) {
  const r = Array.from({ length: 100 }, (_, i) => kos(mode, { seed: 1000 + i }))
  const bel = Array.from({ length: 300 }, (_, i) => { const u = uni(5000 + i), k = () => 0.7 + 0.6 * u(); return kos(mode, { T: 15, plant: { ...P, M: P.M * k(), m: P.m * k(), l: P.l * k(), b: P.b * k(), c: P.c * k() } }) })
  let raysiz = 0, sinir = 0
  for (let a = 1; a <= 89; a++) { const q = kos(mode, { th0: a, T: 15 }); if (q.denge && sinir === a - 1) sinir = a; if (q.denge && q.maxX < RAIL && raysiz === a - 1) raysiz = a }
  out[mode] = {
    gurultu: { n: r.length, denge: r.filter((q) => q.denge).length, rms: stat(r.map((q) => q.rms)), urms: stat(r.map((q) => q.urms)), J: stat(r.map((q) => q.J)) },
    belirsizlik: { n: bel.length, denge: bel.filter((q) => q.denge).length, maxX: Math.max(...bel.map((q) => q.maxX)) },
    cekim: { dengeSiniri: sinir, rayaCarpmadan: raysiz },
    filtre: [5, 10, 25, 50, 80].map((fc) => { const k = Array.from({ length: 30 }, (_, i) => kos(mode, { seed: 1000 + i, fc })); return { fc, denge: k.filter((q) => q.denge).length, rms: stat(k.map((q) => q.rms)).ort, urms: stat(k.map((q) => q.urms)).ort } }),
  }
}
writeFileSync('../verification/deneyler.json', JSON.stringify(out, null, 1)); console.log(JSON.stringify(out)); await v.close()
