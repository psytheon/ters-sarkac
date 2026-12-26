import { lazy, Suspense, useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { DEFAULT_PARAMS, type Params } from './core/model'
import { DEFAULT_CONFIG, type Config, type Mode } from './core/sim'
import { advance, downloadCsv, engine, resetSim } from './engine'
import { CAMS, LIGHTS, SCENARIOS, type CamId, type LightId } from './scenarios'
import { useLens } from './ui/glass'
import { Icon } from './ui/Icon'
import { Menu } from './ui/Menu'
import { Plot } from './ui/Plot'

const Lab = lazy(() => import('./scene/Lab'))
const Props = lazy(() => import('./scene/Props').then((m) => ({ default: m.Props })))
const Analysis = lazy(() => import('./ui/Analysis').then((m) => ({ default: m.Analysis })))
const Method = lazy(() => import('./ui/Method').then((m) => ({ default: m.Method })))
type Tab = 'sim' | 'analiz' | 'yontem'
const TABS: [Tab, string][] = [['sim', 'Benzetim'], ['analiz', 'Analiz'], ['yontem', 'Yöntem']]
const MODES: [Mode, string][] = [['none', 'Yok'], ['pid', 'PID'], ['lqr', 'LQR'], ['swing', 'Kaldırma']]
const q = new URLSearchParams(location.search)
const pick = <T extends string>(v: string | null, ok: string[], d: T) => (v && ok.includes(v) ? v : d) as T
const DEG = 180 / Math.PI

function Slider({ label, unit = '', value, min, max, step, onChange }: { label: string; unit?: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void }) {
  const d = step >= 1 ? 0 : step >= 0.1 ? 1 : step >= 0.01 ? 2 : 3
  return (
    <label className="slider"><span>{label}</span><output>{value.toFixed(d).replace('.', ',')} {unit}</output>
      <input type="range" min={min} max={max} step={step} value={value} style={{ '--f': `${((value - min) / (max - min)) * 100}%` } as React.CSSProperties} onChange={(e) => onChange(+e.target.value)} />
    </label>
  )
}
const Group = ({ title, open, children }: { title: string; open?: boolean; children: ReactNode }) => <details open={open}><summary>{title}</summary><div className="group">{children}</div></details>

function useSample() {
  const [s, set] = useState(engine.sim.sample())
  useEffect(() => { const i = setInterval(() => set(engine.sim.sample()), 100); return () => clearInterval(i) }, [])
  return s
}
const fmt = (v: number, d: number) => (Math.abs(v) < 0.5 * 10 ** -d ? 0 : v).toFixed(d).replace('.', ',').replace('-', '−')

const phone = matchMedia('(max-width:860px)')
const usePhone = () => useSyncExternalStore((f) => { phone.addEventListener('change', f); return () => phone.removeEventListener('change', f) }, () => phone.matches)

function Signals({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const s = useSample()
  const small = usePhone()
  const [pick1, setPick1] = useState(0) // telefonda tek grafik gösterilir
  const rows = [
    { k: 'Açı', v: `${fmt(s.th * DEG, 1)}°`, c: '#e8606f', live: thView, min: 2, u: '°' },
    { k: 'Konum', v: `${fmt(s.x * 100, 1)} cm`, c: '#c08a2a', live: xView, min: 5, u: 'cm' },
    { k: 'Kuvvet', v: `${fmt(s.u, 1)} N`, c: '#4c97dc', live: uView, min: 2, u: 'N' },
  ]
  return (
    <section className={`glass signals${open ? ' open' : ''}`} aria-label="Sinyaller">
      {small && rows.map((r, i) => (
        <button className="sig now" key={r.k} aria-pressed={open && pick1 === i} aria-label={`${r.k} grafiği`}
          onClick={() => { if (!open || pick1 === i) onToggle(); setPick1(i) }}><span><i style={{ background: r.c }} />{r.k}</span><b>{r.v}</b></button>
      ))}
      {small && open && [rows[pick1]].map((r) => <Plot key={r.k} compact live={r.live} height={64} xLabel="Zaman (s)" yLabel={`${r.k} (${r.u})`} yMin={r.min} series={[{ label: r.k, color: r.c }]} />)}
      {!small && rows.map((r) => (
        <div className="sig" key={r.k}>
          <div className="now"><span><i style={{ background: r.c }} />{r.k}</span><b>{r.v}</b></div>
          {open && <Plot compact live={r.live} height={76} xLabel="Zaman (s)" yLabel={`${r.k} (${r.u})`} yMin={r.min} series={[{ label: r.k, color: r.c }]} />}
        </div>
      ))}
      <footer><span className="time">{fmt(s.t, 1)} s</span>
        {open && <button className="link" onClick={downloadCsv}><Icon n="download" />CSV indir</button>}
        <button className="link" aria-expanded={open} onClick={onToggle}>{open ? (small ? 'Grafiği gizle' : 'Grafikleri gizle') : small ? 'Grafik' : 'Grafikler'}</button></footer>
    </section>
  )
}

const view = (get: (s: (typeof engine.buf)[number]) => number) => () => {
  const b = engine.buf.slice(-1000), t0 = b[0]?.t ?? 0
  const end = Math.max(10, b.at(-1)?.t ?? 0)
  // Eksen 10 saniyelik sabit pencere gösterir.
  return [[...b.map((s) => s.t), ...(end - t0 < 10 || b.length < 1000 ? [end] : [])], [...b.map(get), ...(end - t0 < 10 || b.length < 1000 ? [null as unknown as number] : [])]]
}
// Açı kesintisiz çizilir ve son değer ±180° aralığına getirilir; böylece dik konum hep 0'dır.
const thRaw = view((s) => s.th * DEG)
const thView = () => {
  const d = thRaw(), y = d[1]
  let turn = 0, prev = NaN
  for (let i = 0; i < y.length; i++) {
    if (y[i] == null) continue
    const v = y[i]
    if (v - prev > 180) turn -= 360
    else if (v - prev < -180) turn += 360
    prev = v; y[i] = v + turn
  }
  d[1] = y.map((v) => (v == null ? v : v - turn))
  return d
}
const xView = view((s) => s.x * 100), uView = view((s) => s.u)

export default function App() {
  const [tab, setTab] = useState<Tab>(pick(q.get('sekme'), ['sim', 'analiz', 'yontem'], 'sim'))
  const [params, setParams] = useState<Params>(DEFAULT_PARAMS)
  const [scn, setScn] = useState<string>(() => pick(q.get('senaryo'), SCENARIOS.map((s) => s.id), 'lqr'))
  const first = SCENARIOS.find((s) => s.id === scn)!
  const [cfg, setCfg] = useState<Config>({ ...DEFAULT_CONFIG, ...first.cfg })
  const [th0, setTh0] = useState(first.th0)
  const [running, setRunning] = useState(true)
  const [speed, setSpeed] = useState(1)
  const [light, setLight] = useState<LightId>(pick(q.get('isik'), Object.keys(LIGHTS), 'aksam'))
  const [sun, setSun] = useState({ az: LIGHTS[light].az, el: LIGHTS[light].el, power: 1 })
  const [cam, setCam] = useState<CamId>(pick(q.get('kamera'), CAMS.map((c) => c.id), 'genel'))
  const [nonce, setNonce] = useState(0)
  const [panel, setPanel] = useState(q.get('ayar') === '1')
  const [charts, setCharts] = useState(() => innerWidth > 860)
  const [moon, setMoon] = useState(false)
  const [toast, setToast] = useState<{ text: string; n: number } | null>(null)
  const nav = useLens<HTMLElement>(), dock = useLens<HTMLDivElement>(), gear = useLens<HTMLButtonElement>()
  const say = useCallback((text: string) => setToast((t) => ({ text, n: (t?.n ?? 0) + 1 })), [])
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 4200); return () => clearTimeout(t) }, [toast])
  useEffect(() => { const f = (e: KeyboardEvent) => { if (e.key === 'Escape') setPanel(false) }; addEventListener('keydown', f); return () => removeEventListener('keydown', f) }, [])

  const fallen = useRef(-1)
  useEffect(() => { engine.sim.configure(params, cfg) }, [params, cfg])
  useEffect(() => { engine.running = running && tab !== 'yontem'; engine.speed = speed }, [running, speed, tab])
  useEffect(() => { resetSim(DEFAULT_PARAMS, { ...DEFAULT_CONFIG, ...first.cfg }, first.th0) // yalnız ilk açılışta
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    let raf = 0, last = performance.now()
    const tick = (t: number) => {
      // Sahne yüklenirken ilk saniyeler kaçmasın diye benzetim onu bekler.
      if (engine.ready || tab !== 'sim') advance((t - last) / 1000)
      last = t
      // Doğrusal denetleyici devrilen sarkacı kaldıramaz; kullanıcıya bir kez çıkış yolu gösterilir.
      const { state, cfg: { mode } } = engine.sim
      if (tab === 'sim' && fallen.current !== engine.version && (mode === 'pid' || mode === 'lqr') && Math.cos(state[2]) < 0) {
        fallen.current = engine.version
        say('Sarkaç devrildi. Baştan başlat veya Aşağıdan kaldırma senaryosunu seç.')
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    const giveUp = setTimeout(() => { engine.ready = true }, 6000) // WebGL yoksa grafikler yine çalışır
    return () => { cancelAnimationFrame(raf); clearTimeout(giveUp) }
  }, [tab, say])

  const restart = useCallback((c = cfg, t = th0) => { resetSim(params, c, t); setRunning(true) }, [cfg, th0, params])
  const choose = (id: string) => {
    const s = SCENARIOS.find((k) => k.id === id)!
    const c = { ...DEFAULT_CONFIG, ...s.cfg }
    setScn(id); setCfg(c); setTh0(s.th0); restart(c, s.th0)
  }
  const chooseLight = (id: LightId) => { setLight(id); setSun({ az: LIGHTS[id].az, el: LIGHTS[id].el, power: 1 }) }
  const toggleMoon = () => {
    setMoon(!moon); setParams({ ...params, g: moon ? 9.81 : 1.62 })
    say(moon ? 'Dünya\'ya dönüldü, g = 9,81 m/s².' : 'Ay yerçekimi açık, g = 1,62 m/s². Aynı sarkaç şimdi daha yavaş devrilir.')
  }
  const lampClick = () => { chooseLight(light === 'gece' ? 'aksam' : 'gece'); say(light === 'gece' ? 'Lamba söndü, güneş geri geldi.' : 'Gece mesaisi başladı.') }
  const P = (k: keyof Params) => (v: number) => setParams({ ...params, [k]: v })
  const pid = (k: keyof Config['pid']) => (v: number) => setCfg({ ...cfg, pid: { ...cfg.pid, [k]: v } })
  const lq = (k: keyof Config['lqr']) => (v: number) => setCfg({ ...cfg, lqr: { ...cfg.lqr, [k]: v } })
  const sen = (o: Partial<Config['sensor']>) => setCfg({ ...cfg, sensor: { ...cfg.sensor, ...o } })

  return (
    <div className={`app tab-${tab}${q.get('sade') === '1' ? ' bare' : ''}`}>
      <div className="stage" inert={tab !== 'sim'}>
        <Suspense fallback={<p className="nogl">Laboratuvar hazırlanıyor</p>}>
          <Lab active={tab === 'sim'} light={light} az={sun.az} el={sun.el} power={sun.power} cam={cam} nonce={nonce} onLamp={lampClick}>
            <Suspense fallback={null}><Props moon={moon} onMoon={toggleMoon} onSay={say} /></Suspense>
          </Lab>
        </Suspense>
      </div>

      <h1>Ters Sarkaç Laboratuvarı</h1>
      <nav className="glass tabs" ref={nav} aria-label="Bölümler">{TABS.map(([id, name]) => <button key={id} aria-current={tab === id ? 'page' : undefined} onClick={() => setTab(id)}>{name}</button>)}</nav>
      {tab !== 'yontem' && <button className="glass gear" ref={gear} aria-expanded={panel} onClick={() => setPanel(!panel)}><Icon n={panel ? 'close' : 'settings'} /><span>Ayarlar</span></button>}

      {tab === 'sim' && <>
        <Signals open={charts} onToggle={() => setCharts(!charts)} />
        <div className="glass dock" ref={dock}>
          <Menu wide label="Senaryo" value={scn} items={SCENARIOS} onPick={choose} />
          <div className="keys">
            <button aria-label="Sola dürt" title="Sola dürt" onClick={() => engine.sim.push(-1.5)}><Icon n="left" /></button>
            <button className="play" aria-label={running ? 'Duraklat' : 'Sürdür'} title={running ? 'Duraklat' : 'Sürdür'} onClick={() => setRunning(!running)}><Icon n={running ? 'pause' : 'play'} /></button>
            <button aria-label="Sağa dürt" title="Sağa dürt" onClick={() => engine.sim.push(1.5)}><Icon n="right" /></button>
            <button aria-label="Baştan başlat" title="Baştan başlat" onClick={() => restart()}><Icon n="restart" /></button>
          </div>
          <Menu label="Kamera" value={cam} items={CAMS} onPick={(id) => { setCam(id); setNonce(nonce + 1) }} />
          <Menu label="Işık" value={light} items={(Object.keys(LIGHTS) as LightId[]).map((id) => ({ id, name: LIGHTS[id].name }))} onPick={chooseLight} />
        </div>
      </>}

      {tab !== 'sim' && <main className="sheet"><Suspense fallback={null}>{tab === 'analiz' ? <Analysis params={params} cfg={cfg} /> : <Method />}</Suspense></main>}

      {panel && tab !== 'yontem' && <aside className="glass panel" aria-label="Ayarlar">
        <Group title="Denetleyici" open>
          <div className="seg" role="group" aria-label="Denetleyici türü">{MODES.map(([m, name]) => <button key={m} aria-pressed={cfg.mode === m} onClick={() => setCfg({ ...cfg, mode: m })}>{name}</button>)}</div>
          {cfg.mode === 'pid' && <>
            <Slider label="Kp" unit="N/rad" value={cfg.pid.kp} min={0} max={150} step={1} onChange={pid('kp')} />
            <Slider label="Ki" unit="N/(rad·s)" value={cfg.pid.ki} min={0} max={100} step={1} onChange={pid('ki')} />
            <Slider label="Kd" unit="N·s/rad" value={cfg.pid.kd} min={0} max={30} step={0.5} onChange={pid('kd')} />
            <Slider label="Konum kazancı" unit="rad/m" value={cfg.pid.kpx} min={0} max={0.4} step={0.01} onChange={pid('kpx')} />
            <Slider label="Hız kazancı" unit="rad·s/m" value={cfg.pid.kdx} min={0} max={0.4} step={0.01} onChange={pid('kdx')} />
          </>}
          {(cfg.mode === 'lqr' || cfg.mode === 'swing') && <>
            <Slider label="Q konum" value={cfg.lqr.qx} min={1} max={200} step={1} onChange={lq('qx')} />
            <Slider label="Q hız" value={cfg.lqr.qv} min={0} max={50} step={1} onChange={lq('qv')} />
            <Slider label="Q açı" value={cfg.lqr.qth} min={1} max={500} step={1} onChange={lq('qth')} />
            <Slider label="Q açısal hız" value={cfg.lqr.qw} min={0} max={50} step={1} onChange={lq('qw')} />
            <Slider label="R kuvvet" value={cfg.lqr.r} min={0.01} max={2} step={0.01} onChange={lq('r')} />
          </>}
          {cfg.mode === 'none' ? <p className="note">Arabaya kuvvet uygulanmıyor.</p> : <>
            <Slider label="Hedef konum" unit="m" value={cfg.xRef} min={-0.6} max={0.6} step={0.05} onChange={(v) => setCfg({ ...cfg, xRef: v })} />
            <Slider label="Kuvvet sınırı" unit="N" value={cfg.uMax} min={2} max={40} step={1} onChange={(v) => setCfg({ ...cfg, uMax: v })} /></>}
        </Group>
        <Group title="Sarkaç ve araba">
          <Slider label="Başlangıç açısı" unit="°" value={th0} min={-180} max={180} step={1} onChange={(v) => { setTh0(v); resetSim(params, cfg, v) }} />
          <Slider label="Araba kütlesi" unit="kg" value={params.M} min={0.2} max={2} step={0.05} onChange={P('M')} />
          <Slider label="Sarkaç kütlesi" unit="kg" value={params.m} min={0.05} max={0.5} step={0.01} onChange={P('m')} />
          <Slider label="Yarı boy l" unit="m" value={params.l} min={0.15} max={0.36} step={0.01} onChange={P('l')} />
          <Slider label="Araba sürtünmesi" unit="N·s/m" value={params.b} min={0} max={1} step={0.01} onChange={P('b')} />
          <Slider label="Mafsal sürtünmesi" unit="N·m·s" value={params.c} min={0} max={0.02} step={0.001} onChange={P('c')} />
        </Group>
        <Group title="Sensör ve örnekleme">
          <label className="check"><input type="checkbox" checked={cfg.sensor.enabled} onChange={(e) => sen({ enabled: e.target.checked })} />Gürültülü ölçüm ve filtre</label>
          <Slider label="Açı gürültüsü" unit="°" value={cfg.sensor.noiseDeg} min={0} max={1} step={0.05} onChange={(v) => sen({ noiseDeg: v })} />
          <Slider label="Konum gürültüsü" unit="mm" value={cfg.sensor.noiseMm} min={0} max={5} step={0.1} onChange={(v) => sen({ noiseMm: v })} />
          <Slider label="Filtre kesimi" unit="Hz" value={cfg.sensor.fc} min={2} max={80} step={1} onChange={(v) => sen({ fc: v })} />
          <Slider label="Örnekleme periyodu" unit="ms" value={cfg.Ts * 1000} min={1} max={50} step={1} onChange={(v) => setCfg({ ...cfg, Ts: v / 1000 })} />
        </Group>
        <Group title="Işık ve oynatma">
          <Slider label="Işık yönü" unit="°" value={sun.az} min={-65} max={65} step={1} onChange={(az) => setSun({ ...sun, az })} />
          <Slider label="Işık yüksekliği" unit="°" value={sun.el} min={8} max={65} step={1} onChange={(el) => setSun({ ...sun, el })} />
          <Slider label="Işık şiddeti" value={sun.power} min={0.2} max={1.8} step={0.1} onChange={(power) => setSun({ ...sun, power })} />
          <div className="seg" role="group" aria-label="Oynatma hızı">{[0.1, 0.25, 0.5, 1, 2].map((v) => <button key={v} aria-pressed={speed === v} onClick={() => setSpeed(v)}>{String(v).replace('.', ',')}×</button>)}</div>
        </Group>
      </aside>}
      <div className="toast-area" role="status">{toast && <p className="glass toast" key={toast.n}>{toast.text}</p>}</div>
    </div>
  )
}
