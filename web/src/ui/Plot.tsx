import { useEffect, useRef } from 'react'
import uPlot from 'uplot'
import 'uplot/dist/uPlot.min.css'

export interface Series { label: string; color: string; dash?: number[]; digits?: number; width?: number }
interface Props {
  series: Series[]; data?: number[][]
  /** Verilirse saniyede ~20 kez çağrılır. */
  live?: () => number[][]
  xLabel: string; yLabel: string; height: number
  compact?: boolean // küçük kart: eksen adı ve lejant yok, değer ipucunda görünür
  logX?: boolean; logY?: boolean; yMin?: number; xDigits?: number; hline?: number
}
const FONT = '12px "Geist Variable", sans-serif'

export function Plot(p: Props) {
  const box = useRef<HTMLDivElement>(null)
  const tip = useRef<HTMLSpanElement>(null)
  const plot = useRef<uPlot | null>(null)
  const ref = useRef(p)
  useEffect(() => { ref.current = p })
  const key = JSON.stringify([p.series, p.xLabel, p.yLabel, p.height, p.logX, p.logY, p.yMin, p.hline, p.compact])

  useEffect(() => {
    const el = box.current!
    const c = ref.current
    const num = (d = 2) => (_: uPlot, v: number | null) => (v == null ? '–' : v.toFixed(d))
    const axis = { font: FONT, labelFont: FONT, stroke: 'rgba(255,255,255,.72)', grid: { stroke: 'rgba(255,255,255,.12)', width: 1 }, ticks: { show: false } }
    const u = new uPlot({
      width: el.clientWidth || 300, height: c.height,
      padding: c.compact ? [6, 6, 2, 0] : [10, 22, 0, 0],
      legend: { show: !c.compact },
      cursor: { points: { size: 8 }, drag: { x: false, y: false } },
      scales: {
        x: { time: false, distr: c.logX ? 3 : 1 },
        y: { distr: c.logY ? 3 : 1, range: c.logY ? undefined : (_u, lo, hi) => {
          const min = c.yMin ?? 0.1, a = Math.min(lo, -min), b = Math.max(hi, min), pad = (b - a) * 0.08
          return [a - pad, b + pad]
        } },
      },
      axes: [
        c.compact ? { ...axis, show: false } : { ...axis, label: c.xLabel, size: 28, labelSize: 18 },
        c.compact ? { ...axis, size: 36, gap: 4, space: 26 } : { ...axis, label: c.yLabel, size: 48, labelSize: 18 },
      ],
      series: [
        { label: c.xLabel, value: num(c.xDigits ?? 2) },
        ...c.series.map((s) => ({ label: s.label, stroke: s.color, width: s.width ?? 2, dash: s.dash, points: { show: false }, value: num(s.digits) })),
      ],
      hooks: { setCursor: [(q) => {
        if (!c.compact || !tip.current) return
        const i = q.cursor.idx, v = i == null ? null : q.data[1][i]
        tip.current.textContent = v == null ? '' : `${q.data[0][i!].toFixed(2)} s, ${v.toFixed(c.series[0].digits ?? 2)}`.replaceAll('.', ',').replace('-', '−')
      }], draw: [(q) => {
        if (c.hline == null) return
        const y = q.valToPos(c.hline, 'y', true)
        if (y < q.bbox.top || y > q.bbox.top + q.bbox.height) return
        q.ctx.save(); q.ctx.strokeStyle = 'rgba(255,255,255,.45)'; q.ctx.lineWidth = devicePixelRatio
        q.ctx.beginPath(); q.ctx.moveTo(q.bbox.left, y); q.ctx.lineTo(q.bbox.left + q.bbox.width, y); q.ctx.stroke(); q.ctx.restore()
      }] },
    }, (c.live ? c.live() : c.data) as uPlot.AlignedData, el)
    plot.current = u
    const ro = new ResizeObserver(() => u.setSize({ width: el.clientWidth, height: c.height }))
    ro.observe(el)
    let raf = 0, last = 0
    const tick = (t: number) => {
      if (t - last > 48) { last = t; u.setData(ref.current.live!() as uPlot.AlignedData) }
      raf = requestAnimationFrame(tick)
    }
    if (c.live) raf = requestAnimationFrame(tick)
    return () => { cancelAnimationFrame(raf); ro.disconnect(); u.destroy(); plot.current = null }
  }, [key])

  useEffect(() => { if (!p.live && p.data) plot.current?.setData(p.data as uPlot.AlignedData) }, [p.data, p.live])
  return <div ref={box} className="plot" style={{ minHeight: p.height + (p.compact ? 0 : 30) }} role="img" aria-label={`${p.yLabel} grafiği`}>{p.compact && <span ref={tip} className="tip" />}</div>
}
