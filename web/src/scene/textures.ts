import * as THREE from 'three'

function rand(seed: number) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647 }
function canvas(w: number, h: number, draw: (g: CanvasRenderingContext2D, r: () => number) => void, color = true) {
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  draw(c.getContext('2d')!, rand(7))
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.anisotropy = 8
  if (color) t.colorSpace = THREE.SRGBColorSpace
  return t
}

/** Uzun damarlı ceviz; planks > 1 ise ek yerleri çizilir. */
export const wood = (base: string, dark: string, planks = 1) => canvas(2048, 512, (g, r) => {
  const ph = 512 / planks
  for (let p = 0; p < planks; p++) {
    g.save(); g.beginPath(); g.rect(0, p * ph, 2048, ph); g.clip()
    g.fillStyle = base; g.fillRect(0, p * ph, 2048, ph)
    g.fillStyle = dark; g.globalAlpha = r() * 0.25; g.fillRect(0, p * ph, 2048, ph)
    g.strokeStyle = dark
    for (let i = 0; i < 420 / planks; i++) {
      const y = p * ph + r() * ph, a = 2 + r() * 9, f = 0.002 + r() * 0.003, o = r() * 6
      g.globalAlpha = 0.05 + r() * 0.22; g.lineWidth = 0.5 + r() * 2.2
      g.beginPath()
      for (let x = 0; x <= 2048; x += 32) g.lineTo(x, y + Math.sin(x * f + o) * a)
      g.stroke()
    }
    g.globalAlpha = 0.75; g.lineWidth = 2; g.strokeStyle = '#120a06'
    if (planks > 1) { g.strokeRect(-4, p * ph, 2056, ph); const j = r() * 2048; g.beginPath(); g.moveTo(j, p * ph); g.lineTo(j, (p + 1) * ph); g.stroke() }
    g.restore()
  }
})

/** Mala izli sıva için kabartma haritası. */
export const plaster = () => canvas(1024, 1024, (g, r) => {
  g.fillStyle = '#808080'; g.fillRect(0, 0, 1024, 1024)
  for (let i = 0; i < 2600; i++) {
    const v = r() > 0.5 ? 255 : 0
    g.strokeStyle = `rgba(${v},${v},${v},${0.02 + r() * 0.05})`
    g.lineWidth = 3 + r() * 22
    const x = r() * 1024, y = r() * 1024, a = r() * Math.PI * 2, R = 30 + r() * 110
    g.beginPath(); g.arc(x, y, R, a, a + 0.5 + r()); g.stroke()
  }
}, false)

/** Ray cetveli: santimetre çizgileri ve metre değerleri. */
export const ruler = (half: number) => canvas(4096, 96, (g) => {
  g.fillStyle = '#d9b25a'; g.fillRect(0, 0, 4096, 96)
  g.fillStyle = '#1b1a14'; g.textAlign = 'center'; g.font = '600 40px sans-serif'
  const n = Math.round(half * 100)
  for (let c = -n; c <= n; c++) {
    const x = 2048 + (c / n) * 2030
    const h = c % 10 === 0 ? 44 : c % 5 === 0 ? 30 : 18
    g.fillRect(x - 1.5, 0, 3, h)
    if (c % 20 === 0) g.fillText(String(c), Math.max(50, Math.min(4046, x)), 86)
  }
})

/** Açı kadranı: 0 derece yukarıda. */
export const dial = () => canvas(1024, 1024, (g) => {
  g.fillStyle = '#efe6cf'; g.fillRect(0, 0, 1024, 1024)
  g.translate(512, 512)
  for (let d = 0; d < 360; d += 5) {
    const M = d % 30 === 0
    g.save(); g.rotate((d * Math.PI) / 180)
    g.fillStyle = d === 0 ? '#b3283f' : '#17292b'
    g.fillRect(M ? -4 : -2, -490, M ? 8 : 4, M ? 74 : 40)
    if (M) { g.font = '600 62px sans-serif'; g.textAlign = 'center'; g.fillText(String(d > 180 ? d - 360 : d), 0, -350) }
    g.restore()
  }
})
