// TypeScript çekirdeğinin sonuçlarını Python doğrulaması için dışa aktarır.
import { createServer } from 'vite'
import { mkdirSync, writeFileSync } from 'node:fs'
const v = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error' })
const { DEFAULT_PARAMS: P } = await v.ssrLoadModule('/src/core/model.ts')
const { DEFAULT_CONFIG: C, run } = await v.ssrLoadModule('/src/core/sim.ts')
const { analyze, bode, metrics, phaseMargin } = await v.ssrLoadModule('/src/core/analysis.ts')
const s10 = [0, 0, (10 * Math.PI) / 180, 0]
const noisy = { ...C.sensor, enabled: true }
const cases = {
  none: [{ ...C, mode: 'none' }, s10, 3],
  pid: [{ ...C, mode: 'pid' }, s10, 8],
  lqr: [{ ...C, mode: 'lqr' }, s10, 8],
  pid_push: [{ ...C, mode: 'pid' }, [0, 0, 0, 0], 8, { t: 1, F: 2, d: 0.1 }],
  lqr_push: [{ ...C, mode: 'lqr' }, [0, 0, 0, 0], 8, { t: 1, F: 2, d: 0.1 }],
  lqr_noise: [{ ...C, mode: 'lqr', sensor: noisy }, s10, 12],
  pid_noise: [{ ...C, mode: 'pid', sensor: noisy }, s10, 12],
  swing: [{ ...C, mode: 'swing' }, [0, 0, Math.PI, 0], 10],
}
const out = { params: P, config: C, runs: {}, analysis: {} }
for (const [k, [cfg, s0, T, push]] of Object.entries(cases)) {
  const s = run(P, cfg, s0, T, 5, push)
  const col = (q) => s.map((r) => r[q])
  out.runs[k] = { t: col('t'), x: col('x'), v: col('v'), th: col('th'), w: col('w'), u: col('u'), thMeas: col('thMeas'), Fd: col('Fd'), metrics: metrics(s) }
}
for (const mode of ['none', 'pid', 'lqr']) {
  const a = analyze(P, { ...C, mode })
  out.analysis[mode] = { ...a, loopBode: mode === 'none' ? null : bode(a.loop), margin: mode === 'none' ? null : phaseMargin(bode(a.loop, 0, 3, 3000)) }
}
out.analysis.plantBode = bode(analyze(P, C).tfTheta)
mkdirSync('../verification', { recursive: true })
writeFileSync('../verification/ts_results.json', JSON.stringify(out))
await v.close()
