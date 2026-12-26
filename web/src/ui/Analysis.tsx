import { useEffect, useMemo, useState } from 'react'
import { analyze, bode, metrics, phaseMargin, spectrum, type Metrics } from '../core/analysis'
import type { Cx } from '../core/linalg'
import type { Params } from '../core/model'
import { run, type Config } from '../core/sim'
import { engine } from '../engine'
import { Plot } from './Plot'
import { Tex } from './Tex'

const DEG = 180 / Math.PI
const PID = '#c08a2a', LQR = '#4c97dc', RED = '#e8606f'
const n = (v: number, d = 3) => (Math.abs(v) < 5e-7 ? '0' : v.toFixed(d))

function poly(p: number[]) {
  const top = Math.max(...p.map(Math.abs))
  const parts = p.map((c, i) => ({ c, e: p.length - 1 - i })).filter((q) => Math.abs(q.c) > 1e-9 * top)
  return parts.map(({ c, e }, i) => {
    const a = Math.abs(c), body = Math.abs(a - 1) < 1e-9 && e > 0 ? '' : a.toFixed(a >= 100 ? 1 : 3)
    return `${c < 0 ? '-' : i ? '+' : ''}${body}${e > 1 ? `s^{${e}}` : e === 1 ? 's' : ''}`
  }).join('')
}
const cxs = (c: Cx) => (Math.abs(c.im) < 1e-6 ? n(c.re) : `${n(c.re)} ${c.im < 0 ? '−' : '+'} ${Math.abs(c.im).toFixed(3)}j`).replaceAll('.', ',').replace('-', '−')

const verdict = (q: Cx[]) => { const m = Math.max(...q.map((c) => c.re)); return m < -1e-6 ? 'Kararlı' : m < 1e-4 ? 'Sınırda kararlı' : 'Kararsız' }

function PoleMap({ sets }: { sets: { name: string; color: string; poles: Cx[]; shape: 'x' | '+' | 'o' }[] }) {
  const all = sets.flatMap((s) => s.poles)
  const lo = Math.min(-4, ...all.map((q) => q.re)) * 1.12, hi = Math.max(3, ...all.map((q) => q.re)) * 1.25
  const im = Math.max(3, ...all.map((q) => Math.abs(q.im))) * 1.2
  const W = 560, Ht = 300, px = (r: number) => ((r - lo) / (hi - lo)) * W, py = (i: number) => Ht / 2 - (i / im) * (Ht / 2 - 8)
  const [tip, setTip] = useState('')
  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${Ht + 22}`} className="pz" role="img" aria-label="Kutup haritası">
        <rect width={px(0)} height={Ht} fill="rgba(255,255,255,.07)" /><rect x={px(0)} width={W - px(0)} height={Ht} fill="rgba(232,96,111,.16)" />
        <line x1={0} x2={W} y1={Ht / 2} y2={Ht / 2} stroke="rgba(255,255,255,.45)" /><line x1={px(0)} x2={px(0)} y1={0} y2={Ht} stroke="rgba(255,255,255,.45)" />
        <text x={8} y={18}>Kararlı bölge</text><text x={W - 8} y={18} textAnchor="end">Kararsız</text>
        <text x={W - 6} y={Ht / 2 - 6} textAnchor="end">Re</text><text x={px(0) + 6} y={Ht - 6}>Im</text>
        {Array.from({ length: Math.floor((hi - lo) / 5) + 1 }, (_, i) => Math.ceil(lo / 5) * 5 + i * 5).filter((v) => v <= hi).map((v) => <text key={v} x={px(v)} y={Ht + 16} textAnchor="middle">{v}</text>)}
        {sets.map((s) => s.poles.map((q, i) => {
          const X = px(q.re), Y = py(q.im), r = 6.5
          return (
            <g key={s.name + i} tabIndex={0} aria-label={`${s.name}: ${cxs(q)}`} onPointerEnter={() => setTip(`${s.name}: s = ${cxs(q)}`)} onFocus={() => setTip(`${s.name}: s = ${cxs(q)}`)} onPointerLeave={() => setTip('')} onBlur={() => setTip('')}>
              <circle cx={X} cy={Y} r={14} fill="transparent" />
              {s.shape === 'x' && <path d={`M${X - r} ${Y - r}L${X + r} ${Y + r}M${X - r} ${Y + r}L${X + r} ${Y - r}`} stroke={s.color} strokeWidth={2.5} />}
              {s.shape === '+' && <path d={`M${X - r - 2} ${Y}H${X + r + 2}M${X} ${Y - r - 2}V${Y + r + 2}`} stroke={s.color} strokeWidth={2.5} />}
              {s.shape === 'o' && <circle cx={X} cy={Y} r={r} fill="none" stroke={s.color} strokeWidth={2.5} />}
            </g>
          )
        }))}
      </svg>
      <figcaption>{tip || sets.map((s) => <span key={s.name} className="key"><i style={{ color: s.color }}>{s.shape === 'x' ? '×' : s.shape === '+' ? '+' : '○'}</i>{s.name}</span>)}</figcaption>
    </figure>
  )
}

function Spectrum() {
  const get = () => {
    const b = engine.buf.slice(-1024)
    const m = spectrum(b.map((q) => q.thMeas * DEG), 100), t = spectrum(b.map((q) => q.th * DEG), 100)
    if (!m.f.length) return [[0.1, 50], [1e-4, 1e-4], [1e-4, 1e-4]]
    const fl = (a: number[]) => a.slice(1).map((v) => Math.max(v, 1e-6))
    return [m.f.slice(1), fl(m.a), fl(t.a)]
  }
  return <Plot live={get} height={250} logY xLabel="Frekans (Hz)" yLabel="Genlik (°)" series={[{ label: 'Ölçülen açı', color: RED, digits: 5, width: 1.5 }, { label: 'Gerçek açı', color: LQR, digits: 5 }]} />
}

export function Analysis({ params, cfg }: { params: Params; cfg: Config }) {
  const [d, setD] = useState({ params, cfg })
  useEffect(() => { const t = setTimeout(() => setD({ params, cfg }), 200); return () => clearTimeout(t) }, [params, cfg])
  const r = useMemo(() => {
    const pid = { ...d.cfg, mode: 'pid' as const, xRef: 0 }, lqr = { ...d.cfg, mode: 'lqr' as const, xRef: 0 }
    const ap = analyze(d.params, pid), al = analyze(d.params, lqr)
    const s0: [number, number, number, number] = [0, 0, 10 / DEG, 0]
    const rp = run(d.params, pid, s0, 10, 5), rl = run(d.params, lqr, s0, 10, 5)
    const bp = bode(ap.loop), bl = bode(al.loop)
    return { pp: phaseMargin(bp), pl: phaseMargin(bl), ap, al, rp, rl, mp: metrics(rp), ml: metrics(rl), bp, bl }
  }, [d])
  const t = r.rp.map((q) => q.t)
  const pair = (dg = 2) => [{ label: 'PID', color: PID, dash: [7, 4], digits: dg }, { label: 'LQR', color: LQR, digits: dg }]
  const rows: [string, (m: Metrics) => string][] = [
    ['Açı yerleşme süresi (±0,5°)', (m) => (m.settling == null ? 'yerleşmedi' : `${(m.settling + 1e-9).toFixed(2)} s`)],
    ['Konum yerleşme süresi (±1 cm)', (m) => (m.settlingX == null ? 'yerleşmedi' : `${(m.settlingX + 1e-9).toFixed(2)} s`)],
    ['Ters yönde aşım', (m) => `${m.overshootDeg.toFixed(2)}°`],
    ['En büyük kuvvet', (m) => `${m.peakU.toFixed(2)} N`],
    ['Denetim enerjisi ∫u²dt', (m) => `${m.effort.toFixed(2)} N²s`],
    ['En büyük araba sapması', (m) => `${(m.maxX * 100).toFixed(1)} cm`],
  ]
  return (
    <div className="page">
      <h2>Sistem analizi</h2>
      <p className="lead">Sonuçlar, Ayarlar panelindeki değerlerle anında yenilenir. Karşılaştırma, her iki denetleyici için aynı 10° başlangıç açısını kullanır.</p>
      <section>
        <h3>PID ve LQR karşılaştırması</h3>
        <div className="two">
          <Plot height={230} data={[t, r.rp.map((q) => q.th * DEG), r.rl.map((q) => q.th * DEG)]} series={pair()} xLabel="Zaman (s)" yLabel="Açı (°)" />
          <Plot height={230} data={[t, r.rp.map((q) => q.x * 100), r.rl.map((q) => q.x * 100)]} series={pair()} xLabel="Zaman (s)" yLabel="Konum (cm)" />
        </div>
        <table>
          <thead><tr><th>Ölçüt</th><th>PID</th><th>LQR</th></tr></thead>
          <tbody>{rows.map(([k, f]) => <tr key={k}><td>{k}</td><td>{f(r.mp).replace('.', ',')}</td><td>{f(r.ml).replace('.', ',')}</td></tr>)}</tbody>
        </table>
      </section>
      <section>
        <h3>Kutuplar</h3>
        <p>Açık çevrimde sağ yarı düzlemdeki kutup sarkacı devirir. {r.ap.stable && r.al.stable ? 'Bu kazançlarla iki denetleyici de bütün kutupları sol yarı düzleme taşır.' : 'Bu kazançlarla denetleyicilerden en az biri kararlı değildir. PID konum kazancı sıfırsa araba merkeze dönmez.'}</p>
        <div className="two">
          <PoleMap sets={[{ name: 'Açık çevrim', color: RED, poles: r.al.openPoles, shape: 'x' }, { name: 'PID', color: PID, poles: r.ap.closedPoles, shape: '+' }, { name: 'LQR', color: LQR, poles: r.al.closedPoles, shape: 'o' }]} />
          <table>
            <thead><tr><th>Açık çevrim</th><th>PID</th><th>LQR</th></tr></thead>
            <tbody>
              {[0, 1, 2, 3, 4].map((i) => <tr key={i}>{[r.al.openPoles, r.ap.closedPoles, r.al.closedPoles].map((q, j) => <td key={j}>{q[i] ? cxs(q[i]) : ''}</td>)}</tr>)}
              <tr className="sum"><td>Kararsız</td><td>{verdict(r.ap.closedPoles)}</td><td>{verdict(r.al.closedPoles)}</td></tr>
            </tbody>
          </table>
        </div>
      </section>
      <section>
        <h3>Transfer fonksiyonları</h3>
        <Tex block t={`\\frac{\\Theta(s)}{F(s)}=\\frac{${poly(r.al.tfTheta.num)}}{${poly(r.al.tfTheta.den)}}`} />
        <Tex block t={`\\frac{X(s)}{F(s)}=\\frac{${poly(r.al.tfX.num)}}{${poly(r.al.tfX.den)}}`} />
        <Tex block t={`K_{LQR}=\\begin{bmatrix}${r.al.K.map((k) => k.toFixed(3)).join('&')}\\end{bmatrix}`} />
      </section>
      <section>
        <h3>Bode diyagramı, açık döngü kazancı L(jω)</h3>
        <p>{([['PID', r.pp], ['LQR', r.pl]] as const).map(([k, m]) => m && `${k} için faz payı ${m.pm.toFixed(1)}°, kesim frekansı ${m.wc.toFixed(1)} rad/s. `.replace(/(\d)\.(\d)/g, '$1,$2'))}</p>
        <div className="two">
          <Plot height={240} logX data={[r.bp.w, r.bp.mag, r.bl.mag]} series={pair(1)} xLabel="ω (rad/s)" yLabel="Genlik (dB)" hline={0} />
          <Plot height={240} logX data={[r.bp.w, r.bp.phase, r.bl.phase]} series={pair(1)} xLabel="ω (rad/s)" yLabel="Faz (°)" hline={-180} />
        </div>
      </section>
      <section>
        <h3>Canlı açı sinyalinin spektrumu</h3>
        <p>Son 10,24 saniyenin Hann pencereli FFT sonucu. Gürültülü sensör açıkken ölçülen açının tabanı yükselir, gerçek açının enerjisi düşük frekanslarda kalır.</p>
        <Spectrum />
      </section>
    </div>
  )
}
