import { DEFAULT_PARAMS, type Params, type State } from './core/model'
import { DEFAULT_CONFIG, H, Simulator, type Config, type Sample } from './core/sim'

/** React dışında yaşayan benzetim döngüsü; 3B sahne her karede ilerletir. */
export const engine = {
  sim: new Simulator(DEFAULT_PARAMS, DEFAULT_CONFIG, [0, 0, 0.17, 0]),
  buf: [] as Sample[],
  running: true,
  speed: 1,
  acc: 0,
  ready: false, // 3B sahne ilk kareyi çizdi
  version: 0,
}
const EVERY = 10
const KEEP = 60 / (EVERY * H)

export function resetSim(p: Params, c: Config, thDeg: number) {
  const s0: State = [0, 0, (thDeg * Math.PI) / 180, 0]
  engine.sim = new Simulator(p, c, s0)
  engine.buf = [engine.sim.sample()]
  engine.acc = 0
  engine.version++
}

let count = 0
export function advance(dt: number) {
  if (!engine.running) return
  engine.acc += Math.min(dt, 0.1) * engine.speed
  while (engine.acc >= H) {
    engine.sim.step()
    engine.acc -= H
    if (++count % EVERY === 0) engine.buf.push(engine.sim.sample())
  }
  if (engine.buf.length > KEEP * 1.2) engine.buf = engine.buf.slice(-KEEP)
}

export function downloadCsv() {
  const head = 't_s,x_m,v_m_s,theta_rad,omega_rad_s,u_N,theta_olculen_rad,Fd_N'
  const rows = engine.buf.map((q) => [q.t, q.x, q.v, q.th, q.w, q.u, q.thMeas, q.Fd].map((n) => n.toFixed(6)).join(','))
  const url = URL.createObjectURL(new Blob([[head, ...rows].join('\n')], { type: 'text/csv' }))
  const a = document.createElement('a')
  a.href = url; a.download = 'ters-sarkac.csv'; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
