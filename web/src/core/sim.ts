import { lqr } from './linalg'
import { derivatives, energy, inertia, linearize, rk4, wrap, type Params, type State } from './model'

export type Mode = 'none' | 'pid' | 'lqr' | 'swing'
export interface PidGains { kp: number; ki: number; kd: number; kpx: number; kdx: number }
export interface LqrWeights { qx: number; qv: number; qth: number; qw: number; r: number }
export interface Sensor { enabled: boolean; noiseDeg: number; noiseMm: number; fc: number }
export interface Config {
  mode: Mode; pid: PidGains; lqr: LqrWeights; sensor: Sensor
  xRef: number
  uMax: number // eyleyici doyması [N]
  Ts: number // kontrol örnekleme periyodu [s]
}
export interface Sample { t: number; x: number; v: number; th: number; w: number; u: number; thMeas: number; Fd: number }

export const RAIL = 1.2 // rayın yarı uzunluğu [m]
export const H = 0.001 // RK4 adımı [s]

export const DEFAULT_CONFIG: Config = {
  mode: 'lqr',
  pid: { kp: 60, ki: 20, kd: 8, kpx: 0.12, kdx: 0.15 },
  lqr: { qx: 20, qv: 1, qth: 50, qw: 1, r: 0.1 },
  sensor: { enabled: false, noiseDeg: 0.2, noiseMm: 1, fc: 25 },
  xRef: 0, uMax: 20, Ts: 0.005,
}

export const lqrGain = (p: Params, w: LqrWeights): number[] => {
  const { A, B } = linearize(p)
  return lqr(A, B, [w.qx, w.qv, w.qth, w.qw], w.r).K
}

function rng(seed: number) {
  let a = seed
  const uni = () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return () => Math.sqrt(-2 * Math.log(1 - uni())) * Math.cos(2 * Math.PI * uni())
}

export class Simulator {
  t = 0
  u = 0
  state: State
  hitRail = false
  catching = false
  private n = 0
  private z = 0
  private est: State
  private meas = 0
  private gauss = rng(42)
  private pushes: { until: number; F: number }[] = []
  private K: number[]
  p: Params
  cfg: Config

  constructor(p: Params, cfg: Config, s0: State) {
    this.p = p; this.cfg = cfg
    this.state = [...s0]; this.est = [...s0]; this.meas = s0[2]
    this.K = lqrGain(p, cfg.lqr)
  }

  /** Simülasyonu durdurmadan ayar değiştirir. */
  configure(p: Params, cfg: Config) {
    if (cfg.mode !== this.cfg.mode) { this.z = 0; this.catching = false }
    this.p = p; this.cfg = cfg; this.K = lqrGain(p, cfg.lqr)
  }

  push(F: number, duration = 0.1) { this.pushes.push({ until: this.t + duration, F }) }

  private sense() {
    const { sensor, Ts } = this.cfg
    const s = this.state
    if (!sensor.enabled) { this.est = [...s]; this.meas = s[2]; return }
    const xm = s[0] + this.gauss() * sensor.noiseMm * 1e-3
    this.meas = s[2] + (this.gauss() * sensor.noiseDeg * Math.PI) / 180
    const a = 1 - Math.exp(-2 * Math.PI * sensor.fc * Ts)
    const [x0, , th0] = this.est
    const x = x0 + a * (xm - x0), th = th0 + a * (this.meas - th0)
    this.est = [x, (x - x0) / Ts, th, (th - th0) / Ts]
  }

  private control(): number {
    const { mode, pid, xRef, Ts, uMax } = this.cfg
    const [x, v, thRaw, w] = this.est
    const th = wrap(thRaw)
    const ex = x - xRef
    const lq = () => -(this.K[0] * ex + this.K[1] * v + this.K[2] * th + this.K[3] * w)
    if (mode === 'none') return 0
    if (mode === 'lqr') return lq()
    if (mode === 'pid') {
      const e = th + pid.kpx * ex + pid.kdx * v // theta - theta_ref
      const u = pid.kp * e + pid.ki * (this.z + e * Ts) + pid.kd * w
      if (Math.abs(u) < uMax) this.z += e * Ts // integral sarmasını önler
      return u
    }
    // Enerji tabanlı kaldırma, dik konuma yaklaşınca LQR
    if (this.catching ? Math.abs(th) > 0.7 : Math.abs(th) < 0.35 && Math.abs(w) < 4) this.catching = !this.catching
    if (this.catching) return lq()
    const p = this.p
    const ml = p.m * p.l, J = inertia(p) + ml * p.l
    const E = energy([x, v, th, w], p)
    const cs = Math.cos(th), sn = Math.sin(th)
    const wc = Math.abs(w) < 0.02 ? 0.3 : w * cs
    const pump = Math.max(-7, Math.min(7, 12 * (E / (ml * p.g)) * wc * 3))
    const acc = pump - 6 * ex - 2 * v
    const al = (ml * p.g * sn - p.c * w - ml * acc * cs) / J
    return (p.M + p.m) * acc + ml * al * cs - ml * w * w * sn + p.b * v
  }

  /** Bir RK4 adımı ilerler. */
  step(): void {
    const every = Math.max(1, Math.round(this.cfg.Ts / H))
    if (this.n % every === 0) {
      this.sense()
      this.u = Math.max(-this.cfg.uMax, Math.min(this.cfg.uMax, this.control()))
    }
    const Fd = this.Fd, p = this.p
    const wall = Math.abs(this.state[0]) >= RAIL ? Math.sign(this.state[0]) : 0
    const locked = wall !== 0 && this.state[1] === 0 && derivatives(this.state, this.u, Fd, p)[1] * wall > 0
    this.state = rk4(this.state, this.u, Fd, p, H, locked)
    const s = this.state
    this.hitRail = Math.abs(s[0]) >= RAIL
    if (this.hitRail) {
      const side = Math.sign(s[0])
      s[0] = side * RAIL
      if (s[1] * side > 0) {
        // Esnek olmayan çarpma: mafsala göre açısal momentum korunur.
        s[3] += (p.m * p.l * Math.cos(s[2]) * s[1]) / (inertia(p) + p.m * p.l * p.l)
        s[1] = 0
      }
    }
    this.n++
    this.t = this.n * H
  }

  get Fd() {
    this.pushes = this.pushes.filter((q) => q.until > this.t + H / 2)
    return this.pushes.reduce((a, q) => a + q.F, 0)
  }

  sample(): Sample {
    const [x, v, th, w] = this.state
    return { t: this.t, x, v, th: wrap(th), w, u: this.u, thMeas: wrap(this.meas), Fd: this.Fd }
  }
}

/** Çevrimdışı koşu; every adımda bir örnek döndürür. */
export function run(p: Params, cfg: Config, s0: State, T: number, every = 10, push?: { t: number; F: number; d: number }): Sample[] {
  const sim = new Simulator(p, cfg, s0)
  const out = [sim.sample()]
  const N = Math.round(T / H)
  for (let i = 1; i <= N; i++) {
    if (push && i - 1 === Math.round(push.t / H)) sim.push(push.F, push.d)
    sim.step()
    if (i % every === 0) out.push(sim.sample())
  }
  return out
}
