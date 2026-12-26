import { cabs, cdiv, cx, polyval, roots, ss2tf, type Cx, type Mat } from './linalg'
import { linearize, type Params } from './model'
import { lqrGain, type Config, type Sample } from './sim'

/** Kapalı çevrimi u = -K z biçiminde verir; PID'de z integral durumunu da içerir. */
export function loopModel(p: Params, cfg: Config): { A: Mat; B: number[]; K: number[] } {
  const { A, B } = linearize(p)
  if (cfg.mode === 'none') return { A, B, K: [0, 0, 0, 0] }
  if (cfg.mode !== 'pid') return { A, B, K: lqrGain(p, cfg.lqr) }
  const { kp, ki, kd, kpx, kdx } = cfg.pid
  return {
    A: [...A.map((r) => [...r, 0]), [kpx, kdx, 1, 0, 0]],
    B: [...B, 0],
    K: [-kp * kpx, -kp * kdx, -kp, -kd, -ki],
  }
}

export interface Analysis {
  tfTheta: { num: number[]; den: number[] }
  tfX: { num: number[]; den: number[] }
  openPoles: Cx[]; zerosTheta: Cx[]; closedPoles: Cx[]
  K: number[]; stable: boolean
  loop: { num: number[]; den: number[] }
}

export function analyze(p: Params, cfg: Config): Analysis {
  const { A, B } = linearize(p)
  const tfTheta = ss2tf(A, B, [0, 0, 1, 0])
  const tfX = ss2tf(A, B, [1, 0, 0, 0])
  const m = loopModel(p, cfg)
  const Acl = m.A.map((r, i) => r.map((v, j) => v - m.B[i] * m.K[j]))
  const closedPoles = roots(ss2tf(Acl, m.B, m.K).den)
  return {
    tfTheta, tfX,
    openPoles: roots(tfTheta.den), zerosTheta: roots(tfTheta.num), closedPoles,
    K: m.K, stable: closedPoles.every((q) => q.re < -1e-6),
    loop: ss2tf(m.A, m.B, m.K),
  }
}

export interface Bode { w: number[]; mag: number[]; phase: number[] }
export function bode(tf: { num: number[]; den: number[] }, lo = -2, hi = 3, n = 300): Bode {
  const w: number[] = [], mag: number[] = [], phase: number[] = []
  let prev = NaN
  for (let i = 0; i < n; i++) {
    const wi = 10 ** (lo + ((hi - lo) * i) / (n - 1))
    const s = cx(0, wi)
    const h = cdiv(polyval(tf.num, s), polyval(tf.den, s))
    let ph = (Math.atan2(h.im, h.re) * 180) / Math.PI
    if (!Number.isNaN(prev)) { while (ph - prev > 180) ph -= 360; while (ph - prev < -180) ph += 360 }
    prev = ph
    w.push(wi); mag.push(20 * Math.log10(Math.max(cabs(h), 1e-300))); phase.push(ph)
  }
  // Faz, yüksek frekansta (-360, 0] aralığına düşecek dala taşınır.
  const shift = 360 * Math.ceil(phase[n - 1] / 360 - 1e-9)
  return { w, mag, phase: phase.map((v) => v - shift) }
}

/** Hann pencereli radix-2 FFT; tek yanlı genlik spektrumu. */
export function spectrum(sig: number[], fs: number): { f: number[]; a: number[] } {
  const N = 2 ** Math.floor(Math.log2(sig.length))
  if (N < 8) return { f: [], a: [] }
  const seg = sig.slice(-N)
  const mean = seg.reduce((s, v) => s + v, 0) / N
  const re = seg.map((v, i) => (v - mean) * 0.5 * (1 - Math.cos((2 * Math.PI * i) / N)))
  const im = new Array<number>(N).fill(0)
  for (let i = 1, j = 0; i < N; i++) {
    let bit = N >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) [re[i], re[j]] = [re[j], re[i]]
  }
  for (let len = 2; len <= N; len <<= 1) {
    for (let i = 0; i < N; i += len) for (let k = 0; k < len / 2; k++) {
      const a = (-2 * Math.PI * k) / len, c = Math.cos(a), s = Math.sin(a), q = i + k + len / 2
      const tr = re[q] * c - im[q] * s, ti = re[q] * s + im[q] * c
      re[q] = re[i + k] - tr; im[q] = im[i + k] - ti
      re[i + k] += tr; im[i + k] += ti
    }
  }
  const f: number[] = [], a: number[] = []
  for (let k = 0; k < N / 2; k++) { f.push((k * fs) / N); a.push((4 * Math.hypot(re[k], im[k])) / N) }
  return { f, a }
}

/** Kazanç kesim frekansı ve faz payı (son 0 dB geçişi). */
export function phaseMargin(b: Bode): { wc: number; pm: number } | null {
  for (let i = b.w.length - 1; i > 0; i--) if (b.mag[i] <= 0 && b.mag[i - 1] > 0) {
    const k = b.mag[i - 1] / (b.mag[i - 1] - b.mag[i])
    return { wc: b.w[i - 1] * (b.w[i] / b.w[i - 1]) ** k, pm: 180 + b.phase[i - 1] + k * (b.phase[i] - b.phase[i - 1]) }
  }
  return null
}

export interface Metrics { settling: number | null; settlingX: number | null; overshootDeg: number; peakU: number; effort: number; rmsLate: number; maxX: number }
/** Yerleşme: değerin banttan (açı 0.5 derece, konum 1 cm) bir daha çıkmadığı an. */
export function metrics(s: Sample[]): Metrics {
  const deg = 180 / Math.PI
  const band = 0.5 / deg
  const settle = (out: (q: Sample) => boolean) => {
    let last = -1
    s.forEach((q, i) => { if (out(q)) last = i })
    return last >= s.length - 1 ? null : last < 0 ? 0 : s[last + 1].t - s[0].t
  }
  const sign = Math.sign(s[0].th) || 1
  const late = s.slice(Math.floor(s.length * 0.8))
  const dt = s.length > 1 ? s[1].t - s[0].t : 0
  return {
    settling: settle((q) => Math.abs(q.th) > band),
    settlingX: settle((q) => Math.abs(q.x) > 0.01),
    overshootDeg: Math.max(0, ...s.map((q) => -sign * q.th)) * deg,
    peakU: Math.max(...s.map((q) => Math.abs(q.u))),
    effort: s.reduce((a, q) => a + q.u * q.u * dt, 0),
    rmsLate: Math.sqrt(late.reduce((a, q) => a + q.th * q.th, 0) / late.length) * deg,
    maxX: Math.max(...s.map((q) => Math.abs(q.x))),
  }
}
