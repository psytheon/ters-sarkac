// Arayüzdeki ayar aralıklarının uçlarında davranış taraması.
import { createServer } from 'vite'
const v = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error' })
const { DEFAULT_PARAMS: P } = await v.ssrLoadModule('/src/core/model.ts')
const { DEFAULT_CONFIG: C, run, RAIL } = await v.ssrLoadModule('/src/core/sim.ts')
const { analyze, metrics } = await v.ssrLoadModule('/src/core/analysis.ts')
const D = Math.PI / 180
const okEnd = (s) => s.slice(-50).every((q) => Math.abs(q.th) < 1.5 * D) 
const params = []
for (const M of [0.2, 0.5, 2]) for (const m of [0.05, 0.2, 0.5]) for (const l of [0.15, 0.3, 0.36]) for (const g of [1.62, 9.81]) params.push({ ...P, M, m, l, g })
for (const mode of ['pid', 'lqr', 'swing']) {
  const bad = []
  let nan = 0, rail = 0
  for (const p of params) {
    const s = run(p, { ...C, mode }, [0, 0, mode === 'swing' ? Math.PI : 10 * D, 0], mode === 'swing' ? 30 : 15)
    if (s.some((q) => !Number.isFinite(q.th + q.x + q.u))) nan++
    if (metrics(s).maxX >= RAIL) rail++
    if (!okEnd(s)) bad.push(`M${p.M} m${p.m} l${p.l} g${p.g} lin:${mode === 'swing' ? '-' : analyze(p, { ...C, mode }).stable}`)
  }
  console.log(mode, 'toplam', params.length, 'dengelenmeyen', bad.length, 'NaN', nan, 'raya çarpan', rail, bad.slice(0, 12).join(' | '))
}
const one = (n, cfg, s0, T = 15, push, p = P) => { const s = run(p, { ...C, ...cfg }, s0, T, 10, push), e = s.at(-1); console.log(n.padEnd(34), okEnd(s) ? 'dengede' : 'DÜŞTÜ  ', `x=${e.x.toFixed(3)} maxX=${metrics(s).maxX.toFixed(2)} maxU=${metrics(s).peakU.toFixed(1)}`) }
for (const mode of ['pid', 'lqr']) {
  for (const x of [-0.6, 0.6]) one(`${mode} hedef ${x}`, { mode, xRef: x }, [0, 0, 0, 0], 25)
  for (const Ts of [0.001, 0.01, 0.02, 0.03, 0.05]) one(`${mode} Ts ${Ts}`, { mode, Ts }, [0, 0, 10 * D, 0])
  for (const F of [1.5, 3]) one(`${mode} dürtme ${F} N`, { mode }, [0, 0, 0, 0], 15, { t: 1, F, d: 0.1 })
  for (const a of [20, 30, 40, 50, 60]) one(`${mode} başlangıç ${a}`, { mode }, [0, 0, a * D, 0])
  for (const u of [2, 5, 10]) one(`${mode} kuvvet sınırı ${u}`, { mode, uMax: u }, [0, 0, 10 * D, 0])
  for (const fc of [2, 5, 10, 80]) one(`${mode} gürültü fc ${fc}`, { mode, sensor: { ...C.sensor, enabled: true, fc } }, [0, 0, 10 * D, 0])
}
for (const u of [2, 5, 10]) one(`kaldırma sınır ${u}`, { mode: 'swing', uMax: u }, [0, 0, Math.PI, 0], 40)
one('kaldırma gürültülü', { mode: 'swing', sensor: { ...C.sensor, enabled: true } }, [0, 0, Math.PI, 0], 30)
one('kaldırma dürtme 1.5', { mode: 'swing' }, [0, 0, Math.PI, 0], 30, { t: 10, F: 1.5, d: 0.1 })
const dr = run(P, { ...C, mode: 'pid', pid: { ...C.pid, kpx: 0, kdx: 0 } }, [0, 0, 5 * D, 0], 40)
console.log('sürüklenme:', [1, 5, 10, 20, 30, 40].map((t) => `${t}s x=${dr[t * 100].x.toFixed(2)} θ=${(dr[t * 100].th / D).toFixed(1)}`).join(', '))
await v.close()
