import { describe, expect, it } from 'vitest'
import { add, mul, scale, transpose, lqr } from './linalg'
import { DEFAULT_PARAMS as P, derivatives, energy, inertia, linearize, rk4, type State } from './model'
import { DEFAULT_CONFIG as C, RAIL, run, type Config } from './sim'
import { analyze, metrics, spectrum } from './analysis'

const th0: State = [0, 0, (10 * Math.PI) / 180, 0]
const show = (n: string, v: unknown) => console.log(n, JSON.stringify(v))

describe('model', () => {
  it('doğrusallaştırma sayısal Jacobian ile aynı', () => {
    const { A, B } = linearize(P), e = 1e-6
    for (let j = 0; j < 4; j++) {
      const a: State = [0, 0, 0, 0], b: State = [0, 0, 0, 0]
      a[j] = e; b[j] = -e
      const fa = derivatives(a, 0, 0, P), fb = derivatives(b, 0, 0, P)
      for (let i = 0; i < 4; i++) expect((fa[i] - fb[i]) / (2 * e)).toBeCloseTo(A[i][j], 5)
    }
    derivatives([0, 0, 0, 0], 1, 0, P).forEach((v, i) => expect(v).toBeCloseTo(B[i], 8))
  })
  it('sürtünmesiz sistemde toplam enerji korunur', () => {
    const p = { ...P, b: 0, c: 0 }
    const E = (s: State) => 0.5 * (p.M + p.m) * s[1] ** 2 + p.m * p.l * s[1] * s[3] * Math.cos(s[2]) + energy(s, p)
    let s: State = [0, 0.2, 0.5, 0]
    const e0 = E(s)
    for (let i = 0; i < 10000; i++) s = rk4(s, 0, 0, p, 0.001)
    expect(Math.abs(E(s) - e0)).toBeLessThan(1e-7)
    expect(inertia(p)).toBeCloseTo(0.006)
  })
})

it('ray sonuna çarpma enerji üretmez ve arabayı durdurur', () => {
  const E = (s: { v: number; th: number; w: number; x: number }) =>
    0.5 * (P.M + P.m) * s.v ** 2 + P.m * P.l * s.v * s.w * Math.cos(s.th) + energy([s.x, s.v, s.th, s.w], P)
  const s = run(P, { ...C, mode: 'none' }, [1.0, 1.5, 0.3, 0], 6, 1)
  expect(Math.max(...s.map((q) => q.x))).toBe(RAIL)
  for (let i = 1; i < s.length; i++) expect(E(s[i])).toBeLessThanOrEqual(E(s[i - 1]) + 1e-9)
})

describe('kontrol', () => {
  it('Riccati artığı sıfır', () => {
    const { A, B } = linearize(P), q = [20, 1, 50, 1], r = 0.1
    const { K, P: S } = lqr(A, B, q, r)
    const R = add(add(mul(transpose(A), S), mul(S, A)), scale(mul(K.map((k) => [k]), [K]), r), -1)
    R.forEach((row, i) => row.forEach((v, j) => expect(v + (i === j ? q[i] : 0)).toBeCloseTo(0, 6)))
    show('K', K)
  })
  it('kontrolsüz devrilir', () => {
    expect(analyze(P, { ...C, mode: 'none' }).stable).toBe(false)
    show('acik', analyze(P, C).openPoles)
    expect(Math.max(...run(P, { ...C, mode: 'none' }, th0, 3).map((s) => Math.abs(s.th)))).toBeGreaterThan(3)
  })
  it.each(['pid', 'lqr'] as const)('%s dengeler ve bozucuyu söndürür', (mode) => {
    const cfg: Config = { ...C, mode }
    const a = analyze(P, cfg)
    show(mode, a.closedPoles)
    const s = run(P, cfg, th0, 10)
    show(mode, metrics(s))
    expect(a.stable).toBe(true)
    expect(Math.abs(s.at(-1)!.th)).toBeLessThan(0.005)
    expect(metrics(s).maxX).toBeLessThan(RAIL)
    const d = run(P, cfg, [0, 0, 0, 0], 12, 10, { t: 1, F: 2, d: 0.1 })
    show(mode + ' itme', metrics(d))
    expect(Math.abs(d.at(-1)!.th)).toBeLessThan(0.005)
    const n = run(P, { ...cfg, sensor: { ...C.sensor, enabled: true } }, th0, 10)
    show(mode + ' gurultu', metrics(n))
    expect(metrics(n).rmsLate).toBeLessThan(2)
  })
  it.each([{}, { m: 0.1 }, { m: 0.4 }, { l: 0.2 }, { l: 0.45 }])('aşağıdan kaldırır %j', (o) => {
    const s = run({ ...P, ...o }, { ...C, mode: 'swing' }, [0, 0, Math.PI, 0], 25)
    show('swing', { ...metrics(s), o })
    expect(Math.abs(s.at(-1)!.th)).toBeLessThan(0.01)
    expect(metrics(s).maxX).toBeLessThan(RAIL)
  })
})

it('FFT sinüsün frekansını ve genliğini bulur', () => {
  const fs = 128
  const r = spectrum(Array.from({ length: 1024 }, (_, i) => 3 * Math.sin((2 * Math.PI * 8 * i) / fs)), fs)
  const k = r.a.indexOf(Math.max(...r.a))
  expect(r.f[k]).toBe(8)
  expect(r.a[k]).toBeCloseTo(3, 3)
})
