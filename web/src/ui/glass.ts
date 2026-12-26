import { useEffect, useRef } from 'react'

/** backdrop-filter içinde SVG süzgeci yalnız Chromium'da çalışır; ötekiler buzlu camda kalır. */
const LENS = 'userAgentData' in navigator
let uid = 0

/** Kenara yakın pikselleri içeri büken yer değiştirme haritası. */
function lensMap(w: number, h: number, r: number, bezel: number) {
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  const g = c.getContext('2d')!, img = g.createImageData(w, h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const px = x + 0.5 - w / 2, py = y + 0.5 - h / 2
    const qx = Math.abs(px) - (w / 2 - r), qy = Math.abs(py) - (h / 2 - r)
    const ox = Math.max(qx, 0), oy = Math.max(qy, 0), len = Math.hypot(ox, oy)
    const depth = r - len - Math.min(Math.max(qx, qy), 0)
    let nx = 0, ny = 0
    if (len > 0) { nx = (ox / len) * Math.sign(px); ny = (oy / len) * Math.sign(py) } else if (qx > qy) nx = Math.sign(px); else ny = Math.sign(py)
    const k = Math.max(0, 1 - Math.max(0, depth) / bezel) ** 2
    const i = (y * w + x) * 4
    img.data[i] = 128 + nx * k * 127; img.data[i + 1] = 128 + ny * k * 127; img.data[i + 2] = 128; img.data[i + 3] = 255
  }
  g.putImageData(img, 0, 0)
  return c.toDataURL()
}

export function useLens<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  useEffect(() => {
    const el = ref.current
    if (!el || !LENS) return
    const id = `mercek-${++uid}`
    const holder = document.createElement('div')
    holder.setAttribute('aria-hidden', 'true')
    holder.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden'
    document.body.append(holder)
    let last = ''
    const build = () => {
      const w = Math.round(el.offsetWidth), h = Math.round(el.offsetHeight)
      if (!w || !h || last === `${w}x${h}`) return
      last = `${w}x${h}`
      const r = Math.min(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, h / 2)
      holder.innerHTML = `<svg width="0" height="0"><filter id="${id}" x="0" y="0" width="${w}" height="${h}" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB"><feImage href="${lensMap(w, h, r, Math.min(22, h / 2))}" x="0" y="0" width="${w}" height="${h}" preserveAspectRatio="none" result="m"/><feDisplacementMap in="SourceGraphic" in2="m" scale="-46" xChannelSelector="R" yChannelSelector="G"/></filter></svg>`
      el.style.backdropFilter = `blur(3px) url(#${id}) blur(1px) saturate(1.7) brightness(.66)`
    }
    const ro = new ResizeObserver(build)
    ro.observe(el); build()
    return () => { ro.disconnect(); holder.remove() }
  }, [])
  return ref
}
