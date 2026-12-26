import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame, type ThreeEvent } from '@react-three/fiber'
import { RoundedBox } from '@react-three/drei'
import * as THREE from 'three'
import { engine } from '../engine'
import type { Sample } from '../core/sim'
import { wood } from './textures'

const WALL_Z = -0.95
const RAD2DEG = 180 / Math.PI

/** Deterministik sözde rastgele üreteç. */
function rand(seed: number) {
  let s = seed
  return () => (s = (s * 16807) % 2147483647) / 2147483647
}

/** Tuval tabanlı doku yardımcısı. */
function makeTex(
  w: number,
  h: number,
  draw: (g: CanvasRenderingContext2D, r: () => number) => void,
  seed = 11,
  color = true,
) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d')!, rand(seed))
  const t = new THREE.CanvasTexture(c)
  t.anisotropy = 8
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping
  if (color) t.colorSpace = THREE.SRGBColorSpace
  return t
}

/** Torna profili yardımcısı. */
const lathe = (pts: [number, number][], seg = 40) =>
  new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg)

/** Dikdörtgen pahlı çerçeve geometrisi (iç boşluklu). */
function frameGeo(w: number, h: number, border: number, depth: number, bevel: number) {
  const s = new THREE.Shape()
  const hw = w / 2, hh = h / 2
  s.moveTo(-hw, -hh); s.lineTo(hw, -hh); s.lineTo(hw, hh); s.lineTo(-hw, hh); s.closePath()
  const hole = new THREE.Path()
  const iw = hw - border, ih = hh - border
  hole.moveTo(-iw, -ih); hole.lineTo(-iw, ih); hole.lineTo(iw, ih); hole.lineTo(iw, -ih); hole.closePath()
  s.holes.push(hole)
  return new THREE.ExtrudeGeometry(s, {
    depth,
    bevelEnabled: true,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 4,
  })
}

/** Köşeleri yuvarlatılmış dikdörtgen şekil. */
function roundRectShape(w: number, h: number, r: number) {
  const s = new THREE.Shape()
  const hw = w / 2, hh = h / 2
  s.moveTo(-hw + r, -hh)
  s.lineTo(hw - r, -hh); s.quadraticCurveTo(hw, -hh, hw, -hh + r)
  s.lineTo(hw, hh - r); s.quadraticCurveTo(hw, hh, hw - r, hh)
  s.lineTo(-hw + r, hh); s.quadraticCurveTo(-hw, hh, -hw, hh - r)
  s.lineTo(-hw, -hh + r); s.quadraticCurveTo(-hw, -hh, -hw + r, -hh)
  return s
}

/** Kavisli yaprak geometrisi (+z yönünde uzanır, tabanı orijinde). */
function leafGeo(len: number, wid: number, arch: number, cup: number, heart: boolean) {
  const su = 6, sv = 10
  const pos: number[] = []
  const uvs: number[] = []
  const idx: number[] = []
  for (let iv = 0; iv <= sv; iv++) {
    const v = iv / sv
    let halfW: number
    if (heart) {
      // Kalp biçimli sarmaşık yaprağı profili
      const base = Math.sin(Math.pow(v, 0.55) * Math.PI)
      halfW = wid * 0.5 * base * (1 - 0.18 * v)
    } else {
      // Geniş kauçuk yaprağı profili
      const base = Math.sin(Math.pow(v, 0.72) * Math.PI)
      halfW = wid * 0.5 * Math.pow(base, 0.78)
    }
    const zBase = heart ? v * len - 0.12 * len * (1 - v) * (1 - v) : v * len
    const yArch = Math.sin(v * Math.PI) * arch - v * v * arch * 0.65
    for (let iu = 0; iu <= su; iu++) {
      const u = (iu / su) * 2 - 1 // -1..1
      const x = u * halfW
      const zNotch = heart ? Math.abs(u) * 0.08 * len * (1 - v) * (1 - v) : 0
      const yCup = Math.abs(u) * cup * (1 - 0.45 * v)
      pos.push(x, yArch + yCup, zBase - zNotch)
      uvs.push(iu / su, v)
    }
  }
  const stride = su + 1
  for (let iv = 0; iv < sv; iv++) {
    for (let iu = 0; iu < su; iu++) {
      const a = iv * stride + iu
      const b = a + 1
      const c = a + stride
      const d = c + 1
      idx.push(a, c, b, b, c, d)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

/** Etkileşimli nesneler için imleç ve tıklama olayları. */
const onPointerOver = (e: ThreeEvent<PointerEvent>) => {
  e.stopPropagation()
  document.body.style.cursor = 'pointer'
}
const onPointerOut = (e: ThreeEvent<PointerEvent>) => {
  e.stopPropagation()
  document.body.style.cursor = 'auto'
}

interface SharedMats {
  walnut: THREE.MeshPhysicalMaterial
  walnutDark: THREE.MeshStandardMaterial
  brass: THREE.MeshPhysicalMaterial
  brassDull: THREE.MeshStandardMaterial
  steel: THREE.MeshStandardMaterial
  iron: THREE.MeshStandardMaterial
  rubber: THREE.MeshStandardMaterial
  terracotta: THREE.MeshStandardMaterial
  soil: THREE.MeshStandardMaterial
}

function useSharedMats(): SharedMats {
  return useMemo(() => {
    const wTex = wood('#573f34', '#22140e')
    wTex.repeat.set(1.2, 1.2)
    return {
      walnut: new THREE.MeshPhysicalMaterial({ map: wTex, roughness: 0.44, clearcoat: 0.48, clearcoatRoughness: 0.28 }),
      walnutDark: new THREE.MeshStandardMaterial({ map: wTex, color: '#9c806f', roughness: 0.56 }),
      brass: new THREE.MeshPhysicalMaterial({ color: '#d9a441', metalness: 1, roughness: 0.22, clearcoat: 0.3, clearcoatRoughness: 0.2 }),
      brassDull: new THREE.MeshStandardMaterial({ color: '#b98a3a', metalness: 1, roughness: 0.42 }),
      steel: new THREE.MeshStandardMaterial({ color: '#d2d9dc', metalness: 1, roughness: 0.18 }),
      iron: new THREE.MeshStandardMaterial({ color: '#394245', metalness: 0.85, roughness: 0.48 }),
      rubber: new THREE.MeshStandardMaterial({ color: '#1b1d1f', roughness: 0.86 }),
      terracotta: new THREE.MeshStandardMaterial({ color: '#b45c3e', roughness: 0.84 }),
      soil: new THREE.MeshStandardMaterial({ color: '#2b1f17', roughness: 0.96 }),
    }
  }, [])
}

/* -------------------------------------------------------------------------- */
/* 1. KARA TAHTA (3 dönüşümlü tebeşir içeriği)                                 */
/* -------------------------------------------------------------------------- */

function drawChalkboard(g: CanvasRenderingContext2D, mode: number) {
  const W = 1536, H = 960
  const r = rand(37 + mode * 97)

  // Arduvaz zemin ve yumuşak kenar gölgesi
  g.fillStyle = '#22292b'
  g.fillRect(0, 0, W, H)
  const vig = g.createRadialGradient(W * 0.5, H * 0.48, 120, W * 0.5, H * 0.5, W * 0.65)
  vig.addColorStop(0, 'rgba(225,235,232,0.06)')
  vig.addColorStop(1, 'rgba(8,12,14,0.34)')
  g.fillStyle = vig
  g.fillRect(0, 0, W, H)

  // Yumuşak tebeşir silgi lekeleri
  for (let i = 0; i < 38; i++) {
    const cx = r() * W, cy = r() * H, rad = 60 + r() * 190
    const gr = g.createRadialGradient(cx, cy, 4, cx, cy, rad)
    gr.addColorStop(0, `rgba(226,232,228,${0.014 + r() * 0.025})`)
    gr.addColorStop(1, 'rgba(226,232,228,0)')
    g.fillStyle = gr
    g.beginPath(); g.arc(cx, cy, rad, 0, Math.PI * 2); g.fill()
  }
  // Alt kenarda hafif tebeşir tozu
  const dust = g.createLinearGradient(0, H - 90, 0, H)
  dust.addColorStop(0, 'rgba(235,238,232,0)')
  dust.addColorStop(1, 'rgba(235,238,232,0.11)')
  g.fillStyle = dust
  g.fillRect(0, H - 90, W, 90)

  const chalkText = (txt: string, x: number, y: number, size: number, col = '#ecefe8', align: CanvasTextAlign = 'left') => {
    g.save()
    g.translate(x, y)
    g.rotate((r() - 0.5) * 0.032)
    g.font = `${size}px 'Segoe Print', 'Bradley Hand', cursive`
    g.textAlign = align
    g.textBaseline = 'middle'
    g.fillStyle = col
    g.globalAlpha = 0.25
    g.fillText(txt, 1.5, 1.5)
    g.globalAlpha = 0.9
    g.fillText(txt, 0, 0)
    g.restore()
  }

  const chalkLine = (x1: number, y1: number, x2: number, y2: number, lw = 4, col = '#e6eae2', dash: number[] = []) => {
    g.save()
    g.strokeStyle = col
    g.lineWidth = lw
    g.lineCap = 'round'
    g.globalAlpha = 0.86
    g.setLineDash(dash)
    const mx = (x1 + x2) * 0.5 + (r() - 0.5) * 4
    const my = (y1 + y2) * 0.5 + (r() - 0.5) * 4
    g.beginPath()
    g.moveTo(x1, y1)
    g.quadraticCurveTo(mx, my, x2, y2)
    g.stroke()
    g.restore()
  }

  const arrow = (x1: number, y1: number, x2: number, y2: number, col = '#f0dfa8', lw = 4.5) => {
    chalkLine(x1, y1, x2, y2, lw, col)
    const ang = Math.atan2(y2 - y1, x2 - x1)
    chalkLine(x2, y2, x2 - 22 * Math.cos(ang - 0.45), y2 - 22 * Math.sin(ang - 0.45), lw, col)
    chalkLine(x2, y2, x2 - 22 * Math.cos(ang + 0.45), y2 - 22 * Math.sin(ang + 0.45), lw, col)
  }

  if (mode === 0) {
    // (a) Araba-sarkaç taslağı ve hareket denklemi
    chalkText('Hareket Denklemi', 96, 95, 42, '#d8e3dc')
    chalkLine(92, 128, 455, 131, 3, '#c2d0c8')

    // Ray ve araba taslağı
    const rx1 = 155, rx2 = 665, ry = 485
    chalkLine(rx1, ry, rx2, ry, 5, '#cfd8d4')
    // Ray tarama çizgileri
    for (let x = rx1 + 18; x < rx2; x += 34) chalkLine(x, ry, x - 14, ry + 18, 2.5, '#9fb0ac')

    const cx = 395, cy = 415
    // Araba gövdesi
    chalkLine(cx - 82, cy - 42, cx + 82, cy - 42, 4.5)
    chalkLine(cx + 82, cy - 42, cx + 82, cy + 40, 4.5)
    chalkLine(cx + 82, cy + 40, cx - 82, cy + 40, 4.5)
    chalkLine(cx - 82, cy + 40, cx - 82, cy - 42, 4.5)
    chalkText('M', cx - 12, cy + 4, 46, '#ecefe8', 'center')

    // Tekerlekler
    g.strokeStyle = '#e6eae2'; g.lineWidth = 4; g.globalAlpha = 0.85
    for (const wx of [cx - 48, cx + 48]) {
      g.beginPath(); g.arc(wx, ry - 16, 16, 0, Math.PI * 2); g.stroke()
    }

    // Düşey referans ve sarkaç çubuğu
    chalkLine(cx, cy - 42, cx, cy - 285, 3, '#a9c0ba', [12, 12])
    const px = cx + 108, py = cy - 252
    chalkLine(cx, cy - 42, px, py, 6, '#f4e8c4')
    g.fillStyle = '#f4e8c4'; g.globalAlpha = 0.9
    g.beginPath(); g.arc(px, py, 19, 0, Math.PI * 2); g.fill()
    chalkText('m', px + 42, py - 8, 44, '#f4e8c4')
    chalkText('l', (cx + px) * 0.5 + 32, (cy - 42 + py) * 0.5 + 10, 42, '#f4e8c4')

    // Açı yayı θ
    g.save(); g.strokeStyle = '#9fd3e8'; g.lineWidth = 3.5; g.globalAlpha = 0.88
    g.beginPath(); g.arc(cx, cy - 42, 92, -Math.PI / 2, -Math.PI / 2 + 0.47); g.stroke(); g.restore()
    chalkText('θ', cx + 38, cy - 160, 44, '#9fd3e8')

    // Kuvvet F ve konum x
    arrow(cx + 88, cy, cx + 225, cy, '#f0b896', 5)
    chalkText('F', cx + 245, cy - 4, 48, '#f0b896')
    chalkLine(rx1 + 35, ry + 32, rx1 + 35, ry + 92, 3, '#a9c0ba', [8, 8])
    arrow(rx1 + 35, ry + 66, cx, ry + 66, '#b7dec2', 3.5)
    chalkText('x', (rx1 + 35 + cx) * 0.5, ry + 106, 42, '#b7dec2', 'center')

    // Sağ üstte parametre notları
    chalkText('g = 9.81 m/s²', 920, 210, 38, '#cad8d4')
    chalkText('b : ray sürtünmesi', 920, 285, 36, '#cad8d4')
    chalkText('θ = 0  (dik denge)', 920, 360, 36, '#d9e7c5')

    // Ana denklem
    chalkText('(M+m)ẍ + bẋ + mlθ̈cosθ − mlθ̇²sinθ = F', W * 0.5, 760, 54, '#f3f5ee', 'center')
    chalkLine(150, 816, W - 150, 818, 2.5, 'rgba(240,224,170,0.45)')
  } else if (mode === 1) {
    // (b) LQR denklemleri ve s-düzlemi kutup haritası
    chalkText('LQR Optimal Denetim', 96, 102, 46, '#d9e7d6')
    chalkLine(92, 138, 575, 141, 3, '#b8ccc0')

    chalkText('J = ∫(zᵀQz + RF²)dt', 110, 290, 56, '#f4f6ef')
    chalkText('AᵀP + PA − PBR⁻¹BᵀP + Q = 0', 110, 445, 52, '#f5e8c2')
    chalkText('F = −Kz', 110, 610, 64, '#b8e2ce')
    chalkLine(104, 654, 345, 657, 3.5, '#b8e2ce')
    chalkText('K = R⁻¹BᵀP', 120, 745, 42, '#c8d6d2')

    // Sağda küçük kutup haritası (s-düzlemi)
    const ox = 1235, oy = 520
    chalkText('s-düzlemi', ox, 215, 36, '#d0dcd8', 'center')
    // Sol yarı düzlem taraması
    for (let y = oy - 210; y <= oy + 210; y += 28) {
      chalkLine(ox - 220, y, ox - 8, y - 22, 1.8, 'rgba(155,215,175,0.28)')
    }
    arrow(ox - 240, oy, ox + 190, oy, '#dce4e0', 3.5)
    arrow(ox, oy + 235, ox, oy - 235, '#dce4e0', 3.5)
    chalkText('Re', ox + 178, oy + 36, 32, '#dce4e0', 'center')
    chalkText('Im', ox + 40, oy - 225, 32, '#dce4e0', 'center')

    const cross = (x: number, y: number, col: string) => {
      chalkLine(x - 14, y - 14, x + 14, y + 14, 4.5, col)
      chalkLine(x - 14, y + 14, x + 14, y - 14, 4.5, col)
    }
    // Açık çevrim kararsız kutup (sağ yarı düzlem)
    cross(ox + 95, oy, '#f09c8a')
    // Kapalı çevrim kararlı kutuplar (sol yarı düzlem)
    cross(ox - 115, oy - 85, '#9fe3b5')
    cross(ox - 115, oy + 85, '#9fe3b5')
    cross(ox - 68, oy, '#9fe3b5')

    // Kutup kaydırma yayı
    g.save(); g.strokeStyle = '#f2dca0'; g.lineWidth = 3.2; g.setLineDash([10, 10]); g.globalAlpha = 0.85
    g.beginPath(); g.moveTo(ox + 85, oy - 16); g.quadraticCurveTo(ox - 10, oy - 150, ox - 100, oy - 95); g.stroke(); g.restore()
    chalkText('kararlı bölge', ox - 135, oy + 180, 30, '#9fe3b5', 'center')
  } else {
    // (c) Araba üstünde dengede neşeli çöp adam ve özlü söz
    const cx = 530, ry = 675
    chalkLine(160, ry, 920, ry, 5, '#cfd8d4')
    // Küçük araba
    chalkLine(cx - 95, ry - 95, cx + 95, ry - 95, 5, '#f2e4bd')
    chalkLine(cx + 95, ry - 95, cx + 95, ry - 26, 5, '#f2e4bd')
    chalkLine(cx + 95, ry - 26, cx - 95, ry - 26, 5, '#f2e4bd')
    chalkLine(cx - 95, ry - 26, cx - 95, ry - 95, 5, '#f2e4bd')
    g.save(); g.strokeStyle = '#f2e4bd'; g.lineWidth = 5; g.globalAlpha = 0.9
    for (const wx of [cx - 58, cx + 58]) {
      g.beginPath(); g.arc(wx, ry - 14, 15, 0, Math.PI * 2); g.stroke()
    }
    g.restore()

    // Neşeli çöp adam (tek ayak veya iki ayak araba üstünde, kollar açık dengede)
    const hipY = ry - 235, shY = ry - 365, headY = ry - 432
    // Bacaklar
    chalkLine(cx - 6, hipY, cx - 34, ry - 98, 6.5, '#f2f5ee')
    chalkLine(cx + 6, hipY, cx + 38, ry - 98, 6.5, '#f2f5ee')
    // Gövde
    chalkLine(cx, hipY, cx + 6, shY, 7, '#f2f5ee')
    // Denge kuran açık kollar
    chalkLine(cx + 6, shY + 12, cx - 122, shY - 22, 6, '#f2f5ee')
    chalkLine(cx + 6, shY + 12, cx + 136, shY + 28, 6, '#f2f5ee')
    // Kafa ve gülen yüz
    g.save(); g.strokeStyle = '#f2f5ee'; g.lineWidth = 6; g.globalAlpha = 0.92
    g.beginPath(); g.arc(cx + 10, headY, 46, 0, Math.PI * 2); g.stroke()
    g.fillStyle = '#f2f5ee'
    g.beginPath(); g.arc(cx - 4, headY - 10, 5, 0, Math.PI * 2); g.fill()
    g.beginPath(); g.arc(cx + 24, headY - 10, 5, 0, Math.PI * 2); g.fill()
    g.lineWidth = 4.5
    g.beginPath(); g.arc(cx + 10, headY + 4, 22, 0.2, Math.PI - 0.2); g.stroke()
    g.restore()

    // Denge kıpırtısı yayları
    g.save(); g.strokeStyle = '#9fd8c4'; g.lineWidth = 3.5; g.globalAlpha = 0.78
    g.beginPath(); g.arc(cx - 146, shY - 24, 24, 2.2, 4.1); g.stroke()
    g.beginPath(); g.arc(cx + 160, shY + 30, 24, -0.9, 1.0); g.stroke()
    g.restore()

    // Özlü söz
    chalkText('Düşmek serbest,', 1090, 355, 58, '#f6efd8', 'center')
    chalkText('dengelenmek marifet.', 1090, 455, 58, '#bde6d2', 'center')
    chalkLine(835, 515, 1345, 518, 3, 'rgba(246,239,216,0.5)')
    chalkText('~ kontrol laboratuvarı', 1150, 585, 32, '#b6c7c2', 'center')
  }
}

function Chalkboard({ m, onSay }: { m: SharedMats; onSay: (t: string) => void }) {
  const [board, setBoard] = useState(0)

  const { tex, fGeo, chalkMat, chalkYel, feltMat } = useMemo(() => {
    const c = document.createElement('canvas')
    c.width = 1536
    c.height = 960
    drawChalkboard(c.getContext('2d')!, 0)
    const t = new THREE.CanvasTexture(c)
    t.anisotropy = 8
    t.colorSpace = THREE.SRGBColorSpace
    return {
      tex: t,
      fGeo: frameGeo(1.15, 0.72, 0.044, 0.026, 0.005),
      chalkMat: new THREE.MeshStandardMaterial({ color: '#ecebe4', roughness: 0.92 }),
      chalkYel: new THREE.MeshStandardMaterial({ color: '#e6dca8', roughness: 0.92 }),
      feltMat: new THREE.MeshStandardMaterial({ color: '#2b2d30', roughness: 0.95 }),
    }
  }, [])

  useEffect(() => {
    const c = tex.image as HTMLCanvasElement
    drawChalkboard(c.getContext('2d')!, board)
    tex.needsUpdate = true
  }, [board, tex])

  const onClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation()
    if (e.delta > 5) return
    const next = (board + 1) % 3
    setBoard(next)
    if (next === 2) onSay('Tahtadaki not: denge sabır ister.')
  }

  return (
    <group
      position={[-1.45, 1.28, WALL_Z]}
      onClick={onClick}
      onPointerOver={onPointerOver}
      onPointerOut={onPointerOut}
    >
      {/* Ceviz pahlı çerçeve */}
      <mesh geometry={fGeo} material={m.walnut} position={[0, 0, 0.005]} castShadow receiveShadow />
      {/* Yazı yüzeyi */}
      <mesh position={[0, 0, 0.015]} castShadow receiveShadow>
        <boxGeometry args={[1.072, 0.642, 0.01]} />
        <meshStandardMaterial map={tex} roughness={0.88} />
      </mesh>
      {/* Tebeşir rafı */}
      <RoundedBox args={[1.04, 0.018, 0.056]} radius={0.004} position={[0, -0.345, 0.046]} material={m.walnut} castShadow receiveShadow />
      {/* Üç tebeşir */}
      <mesh material={chalkMat} position={[-0.28, -0.331, 0.052]} rotation={[0, 0.12, Math.PI / 2]} castShadow receiveShadow>
        <cylinderGeometry args={[0.005, 0.005, 0.062, 12]} />
      </mesh>
      <mesh material={chalkYel} position={[-0.19, -0.331, 0.058]} rotation={[0, -0.18, Math.PI / 2]} castShadow receiveShadow>
        <cylinderGeometry args={[0.0048, 0.0048, 0.048, 12]} />
      </mesh>
      <mesh material={chalkMat} position={[-0.11, -0.331, 0.047]} rotation={[0, 0.25, Math.PI / 2]} castShadow receiveShadow>
        <cylinderGeometry args={[0.0048, 0.0048, 0.052, 12]} />
      </mesh>
      {/* Keçe silgi */}
      <RoundedBox args={[0.108, 0.013, 0.04]} radius={0.003} position={[0.26, -0.33, 0.05]} material={feltMat} castShadow receiveShadow />
      <RoundedBox args={[0.104, 0.02, 0.036]} radius={0.004} position={[0.26, -0.314, 0.05]} material={m.walnutDark} castShadow receiveShadow />
    </group>
  )
}

/* -------------------------------------------------------------------------- */
/* 2 & 3. DUVAR RAFLARI, KİTAPLAR, JİROSKOP, SARMAŞIK VE AY KÜRESİ            */
/* -------------------------------------------------------------------------- */

interface BookSpec {
  title: string
  color: string
  ink: string
  t: number
  h: number
  d: number
}

const UPPER_BOOKS: BookSpec[] = [
  { title: 'Sinyaller', color: '#6b232a', ink: '#ead9a4', t: 0.032, h: 0.232, d: 0.156 },
  { title: 'Kalman 1960', color: '#20364c', ink: '#e7ddc4', t: 0.028, h: 0.214, d: 0.148 },
  { title: 'Riccati', color: '#9e742b', ink: '#1d1914', t: 0.026, h: 0.226, d: 0.152 },
  { title: 'Fourier', color: '#cfc5ae', ink: '#26231e', t: 0.036, h: 0.242, d: 0.16 },
  { title: 'Lyapunov', color: '#4c6455', ink: '#ede4cc', t: 0.029, h: 0.208, d: 0.146 },
  { title: 'Laplace', color: '#4f2d45', ink: '#ebdcb4', t: 0.031, h: 0.222, d: 0.152 },
]

const LEAN_BOOK: BookSpec = { title: 'Kontrol', color: '#783c2a', ink: '#f0e2c0', t: 0.027, h: 0.206, d: 0.148 }

const LOWER_STACK: BookSpec[] = [
  { title: 'Mekanik', color: '#2a414d', ink: '#e8dab0', t: 0.028, h: 0.215, d: 0.152 },
  { title: 'Dinamik', color: '#7c3430', ink: '#efe4c8', t: 0.024, h: 0.195, d: 0.142 },
]

/** Kitap sırtı dokusu: başlık, yaldız şeritler ve yuvarlak sırt gölgesi. */
function bookSpineTex(title: string, bg: string, ink: string, seed: number) {
  return makeTex(128, 512, (g, r) => {
    g.fillStyle = bg
    g.fillRect(0, 0, 128, 512)
    // Bez cilt dokusu
    for (let i = 0; i < 650; i++) {
      g.fillStyle = r() > 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.04)'
      g.fillRect(r() * 128, r() * 512, 2 + r() * 8, 2)
    }
    // Kenar kavis gölgesi
    const grad = g.createLinearGradient(0, 0, 128, 0)
    grad.addColorStop(0, 'rgba(0,0,0,0.34)')
    grad.addColorStop(0.14, 'rgba(255,255,255,0.08)')
    grad.addColorStop(0.86, 'rgba(0,0,0,0.04)')
    grad.addColorStop(1, 'rgba(0,0,0,0.34)')
    g.fillStyle = grad
    g.fillRect(0, 0, 128, 512)

    // Yaldız sırt bantları
    g.fillStyle = ink
    g.globalAlpha = 0.65
    for (const y of [44, 58, 444, 458]) g.fillRect(14, y, 100, 4)

    // Başlık (yukarıdan aşağıya: yatay koyulunca soldan sağa okunur)
    g.save()
    g.globalAlpha = 0.94
    g.translate(64, 252)
    g.rotate(Math.PI / 2)
    g.font = '600 34px Georgia, serif'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText(title, 0, 0)
    g.restore()
  }, seed)
}

function makeBookMats(spec: BookSpec, pagesMat: THREE.MeshStandardMaterial, seed: number) {
  const cover = new THREE.MeshStandardMaterial({ color: spec.color, roughness: 0.78 })
  const spine = new THREE.MeshStandardMaterial({ map: bookSpineTex(spec.title, spec.color, spec.ink, seed), roughness: 0.72 })
  return [cover, cover, pagesMat, pagesMat, spine, pagesMat]
}

/** Ay küresi: kraterli doku + kabartma ve gece ışığı. */
function MoonGlobe({ m, moon, onMoon }: { m: SharedMats; moon: boolean; onMoon: () => void }) {
  const lightRef = useRef<THREE.PointLight>(null)
  const glowRef = useRef(moon ? 1 : 0)

  const { baseGeo, arcGeo, moonMat } = useMemo(() => {
    const w = 1024, h = 512
    const cMap = document.createElement('canvas'); cMap.width = w; cMap.height = h
    const cBump = document.createElement('canvas'); cBump.width = w; cBump.height = h
    const gm = cMap.getContext('2d')!
    const gb = cBump.getContext('2d')!
    const r = rand(409)

    gm.fillStyle = '#d0cbc0'; gm.fillRect(0, 0, w, h)
    gb.fillStyle = '#808080'; gb.fillRect(0, 0, w, h)

    // Ay denizleri (koyu bazalt düzlükler)
    for (let i = 0; i < 24; i++) {
      const x = r() * w, y = 70 + r() * (h - 140), rad = 36 + r() * 95
      const g1 = gm.createRadialGradient(x, y, rad * 0.1, x, y, rad)
      g1.addColorStop(0, `rgba(118,116,110,${0.32 + r() * 0.22})`)
      g1.addColorStop(1, 'rgba(118,116,110,0)')
      gm.fillStyle = g1
      gm.beginPath(); gm.arc(x, y, rad, 0, Math.PI * 2); gm.fill()

      const g2 = gb.createRadialGradient(x, y, rad * 0.1, x, y, rad)
      g2.addColorStop(0, 'rgba(95,95,95,0.35)')
      g2.addColorStop(1, 'rgba(128,128,128,0)')
      gb.fillStyle = g2
      gb.beginPath(); gb.arc(x, y, rad, 0, Math.PI * 2); gb.fill()
    }

    // Kraterler
    for (let i = 0; i < 170; i++) {
      const x = r() * w, y = 26 + r() * (h - 52)
      const rad = 3 + Math.pow(r(), 2.2) * 34
      // Dış parlak çeper
      gm.strokeStyle = `rgba(238,234,224,${0.2 + r() * 0.25})`
      gm.lineWidth = Math.max(1.2, rad * 0.14)
      gm.beginPath(); gm.arc(x, y, rad, 0, Math.PI * 2); gm.stroke()
      // Çukur gölgesi
      const cg = gm.createRadialGradient(x + rad * 0.15, y + rad * 0.15, rad * 0.1, x, y, rad * 0.92)
      cg.addColorStop(0, `rgba(98,96,90,${0.26 + r() * 0.24})`)
      cg.addColorStop(1, 'rgba(140,136,128,0)')
      gm.fillStyle = cg
      gm.beginPath(); gm.arc(x, y, rad * 0.92, 0, Math.PI * 2); gm.fill()

      // Kabartma haritası: yüksek kenar, çukur iç
      gb.strokeStyle = 'rgba(235,235,235,0.55)'
      gb.lineWidth = Math.max(1.5, rad * 0.18)
      gb.beginPath(); gb.arc(x, y, rad, 0, Math.PI * 2); gb.stroke()
      gb.fillStyle = 'rgba(35,35,35,0.45)'
      gb.beginPath(); gb.arc(x, y, rad * 0.82, 0, Math.PI * 2); gb.fill()
    }

    const map = new THREE.CanvasTexture(cMap)
    map.colorSpace = THREE.SRGBColorSpace
    map.anisotropy = 8
    const bump = new THREE.CanvasTexture(cBump)
    bump.anisotropy = 8

    return {
      baseGeo: lathe([[0, 0], [0.046, 0], [0.046, 0.005], [0.039, 0.01], [0.02, 0.015], [0.01, 0.026], [0, 0.026]], 36),
      arcGeo: new THREE.TorusGeometry(0.086, 0.0038, 12, 40, Math.PI),
      moonMat: new THREE.MeshStandardMaterial({
        map,
        bumpMap: bump,
        bumpScale: 0.006,
        roughness: 0.88,
        emissive: new THREE.Color('#ffe5b4'),
        emissiveMap: map,
        emissiveIntensity: 0,
      }),
    }
  }, [])

  useFrame((_, dt) => {
    const target = moon ? 1 : 0
    glowRef.current += (target - glowRef.current) * Math.min(1, dt * 6)
    moonMat.emissiveIntensity = glowRef.current * 0.95
    if (lightRef.current) lightRef.current.intensity = glowRef.current * 0.55
  })

  const onClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation()
    if (e.delta > 5) return
    onMoon()
  }

  return (
    <group position={[1.58, 1.133, -0.84]} onClick={onClick} onPointerOver={onPointerOver} onPointerOut={onPointerOut}>
      <mesh geometry={baseGeo} material={m.brass} castShadow receiveShadow />
      <mesh material={m.brass} position={[0, 0.032, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.0045, 0.006, 0.016, 16]} />
      </mesh>
      <group position={[0, 0.122, 0]} rotation={[0, -0.3, -0.35]}>
        <mesh geometry={arcGeo} material={m.brass} rotation={[0, 0, -Math.PI / 2]} castShadow receiveShadow />
        <mesh material={moonMat} castShadow receiveShadow>
          <sphereGeometry args={[0.075, 44, 32]} />
        </mesh>
      </group>
      <pointLight ref={lightRef} position={[0, 0.13, 0.06]} color="#ffe2aa" intensity={0} distance={1.5} decay={2} />
    </group>
  )
}

/** Duvar rafları, kitaplar, pirinç jiroskop ve sarkan sarmaşık. */
function WallShelves({ m, moon, onMoon }: { m: SharedMats; moon: boolean; onMoon: () => void }) {
  const pothosRef = useRef<THREE.InstancedMesh>(null)

  const assets = useMemo(() => {
    // Pirinç raf konsolu profili
    const bs = new THREE.Shape()
    bs.moveTo(0, 0); bs.lineTo(0.175, 0); bs.lineTo(0.175, -0.016)
    bs.quadraticCurveTo(0.055, -0.025, 0.018, -0.145)
    bs.lineTo(0, -0.145); bs.closePath()
    const bracketGeo = new THREE.ExtrudeGeometry(bs, {
      depth: 0.012, bevelEnabled: true, bevelSize: 0.002, bevelThickness: 0.002, bevelSegments: 3, curveSegments: 20,
    })
    bracketGeo.translate(0, 0, -0.006)
    bracketGeo.rotateY(-Math.PI / 2)

    // Sayfa kenarı malzemesi ve kitap materyalleri
    const pagesMat = new THREE.MeshStandardMaterial({ color: '#ece3cd', roughness: 0.9 })
    const upperMats = UPPER_BOOKS.map((b, i) => makeBookMats(b, pagesMat, 100 + i * 17))
    const leanMats = makeBookMats(LEAN_BOOK, pagesMat, 211)
    const lowerMats = LOWER_STACK.map((b, i) => makeBookMats(b, pagesMat, 260 + i * 23))

    // Üst raf dik kitapların x dizilimi
    let curX = 1.56
    const upperPos = UPPER_BOOKS.map((b) => {
      const x = curX + b.t / 2
      curX += b.t + 0.003
      return x
    })
    // Yaslanan kitabın tam temas konumu
    const leanA = 0.28
    const leanY = 1.513 + (LEAN_BOOK.t / 2) * Math.sin(leanA) + (LEAN_BOOK.h / 2) * Math.cos(leanA)
    const leanX = curX - 0.002 + (LEAN_BOOK.t / 2) * Math.cos(leanA) + (LEAN_BOOK.h / 2) * Math.sin(leanA)

    // Pirinç jiroskop parçaları
    const gyroBase = lathe([[0, 0], [0.036, 0], [0.035, 0.006], [0.026, 0.012], [0.014, 0.022], [0.007, 0.044], [0, 0.044]], 32)
    const gyroRotor = lathe([
      [0, -0.006], [0.01, -0.006], [0.012, -0.0025], [0.028, -0.0025],
      [0.031, -0.008], [0.038, -0.008], [0.039, 0], [0.038, 0.008],
      [0.031, 0.008], [0.028, 0.0025], [0.012, 0.0025], [0.01, 0.006], [0, 0.006],
    ], 36)

    // Terracotta saksı ve sarmaşık dalları
    const potGeo = lathe([
      [0, 0], [0.038, 0], [0.048, 0.088], [0.055, 0.092],
      [0.055, 0.106], [0.046, 0.106], [0.044, 0.086], [0.034, 0.012], [0, 0.012],
    ], 32)

    const vineCurves = [
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.092, 0.01),
        new THREE.Vector3(-0.02, 0.13, 0.06),
        new THREE.Vector3(-0.05, 0.06, 0.115),
        new THREE.Vector3(-0.04, -0.10, 0.125),
        new THREE.Vector3(-0.01, -0.26, 0.11),
      ]),
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.01, 0.092, 0),
        new THREE.Vector3(0.05, 0.125, 0.055),
        new THREE.Vector3(0.08, 0.04, 0.108),
        new THREE.Vector3(0.06, -0.14, 0.118),
        new THREE.Vector3(0.09, -0.29, 0.105),
      ]),
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.01, 0.092, -0.01),
        new THREE.Vector3(-0.05, 0.14, 0.025),
        new THREE.Vector3(-0.09, 0.07, 0.085),
        new THREE.Vector3(-0.10, -0.08, 0.095),
      ]),
    ]
    const vineGeos = vineCurves.map((c) => new THREE.TubeGeometry(c, 22, 0.0026, 6, false))
    const vineMat = new THREE.MeshStandardMaterial({ color: '#395a32', roughness: 0.78 })

    // Alacalı pothos yaprak dokusu ve geometrisi
    const pLeafTex = makeTex(256, 256, (g, r) => {
      g.fillStyle = '#366936'; g.fillRect(0, 0, 256, 256)
      for (let i = 0; i < 18; i++) {
        const x = 40 + r() * 176, y = 30 + r() * 196
        const gr = g.createRadialGradient(x, y, 4, x, y, 22 + r() * 44)
        gr.addColorStop(0, 'rgba(182,214,108,0.42)')
        gr.addColorStop(1, 'rgba(182,214,108,0)')
        g.fillStyle = gr
        g.beginPath(); g.arc(x, y, 60, 0, Math.PI * 2); g.fill()
      }
      g.strokeStyle = 'rgba(195,222,132,0.55)'; g.lineWidth = 4
      g.beginPath(); g.moveTo(128, 12); g.lineTo(128, 246); g.stroke()
    }, 521)
    const pLeafMat = new THREE.MeshPhysicalMaterial({
      map: pLeafTex, roughness: 0.34, clearcoat: 0.45, clearcoatRoughness: 0.25, side: THREE.DoubleSide,
    })
    const pLeafGeo = leafGeo(0.062, 0.048, 0.012, 0.007, true)

    // Yaprak örnek dönüşümleri
    const leafSamples: { pos: THREE.Vector3; rot: THREE.Euler; sc: number }[] = []
    const rng = rand(733)
    vineCurves.forEach((curve, ci) => {
      const count = ci === 2 ? 7 : 10
      for (let i = 1; i <= count; i++) {
        const t = i / (count + 0.5)
        const pt = curve.getPoint(t)
        const side = i % 2 === 0 ? 1 : -1
        const yaw = side * (0.45 + rng() * 0.7) + (rng() - 0.5) * 0.3
        const pitch = 0.25 + rng() * 0.55
        const roll = side * (0.15 + rng() * 0.35)
        leafSamples.push({
          pos: pt.clone(),
          rot: new THREE.Euler(pitch, yaw, roll),
          sc: 0.72 + rng() * 0.48,
        })
      }
    })

    return {
      bracketGeo, upperMats, leanMats, lowerMats, upperPos, leanA, leanX, leanY,
      gyroBase, gyroRotor, potGeo, vineGeos, vineMat, pLeafGeo, pLeafMat, leafSamples,
    }
  }, [])

  useEffect(() => {
    const mesh = pothosRef.current
    if (!mesh) return
    const o = new THREE.Object3D()
    assets.leafSamples.forEach((s, i) => {
      o.position.copy(s.pos)
      o.rotation.copy(s.rot)
      o.scale.setScalar(s.sc)
      o.updateMatrix()
      mesh.setMatrixAt(i, o.matrix)
    })
    mesh.instanceMatrix.needsUpdate = true
    mesh.computeBoundingSphere()
  }, [assets])

  return (
    <group>
      {/* İki ceviz raf ve dört pirinç konsol */}
      {[1.12, 1.5].map((y) => (
        <group key={y}>
          <RoundedBox args={[0.95, 0.026, 0.2]} radius={0.004} position={[1.62, y, -0.85]} material={m.walnut} castShadow receiveShadow />
          {[1.28, 1.96].map((x) => (
            <mesh key={x} geometry={assets.bracketGeo} material={m.brassDull} position={[x, y - 0.012, WALL_Z]} castShadow receiveShadow />
          ))}
        </group>
      ))}

      {/* Üst raf dik kitaplar */}
      {UPPER_BOOKS.map((b, i) => (
        <mesh
          key={b.title}
          material={assets.upperMats[i]}
          position={[assets.upperPos[i], 1.513 + b.h / 2, -0.845]}
          castShadow
          receiveShadow
        >
          <boxGeometry args={[b.t, b.h, b.d]} />
        </mesh>
      ))}

      {/* Üst rafta yaslanan kitap */}
      <mesh
        material={assets.leanMats}
        position={[assets.leanX, assets.leanY, -0.845]}
        rotation={[0, 0, assets.leanA]}
        castShadow
        receiveShadow
      >
        <boxGeometry args={[LEAN_BOOK.t, LEAN_BOOK.h, LEAN_BOOK.d]} />
      </mesh>

      {/* Üst raf sol: terracotta saksı ve sarkan pothos */}
      <group position={[1.25, 1.513, -0.84]}>
        <mesh geometry={assets.potGeo} material={m.terracotta} castShadow receiveShadow />
        <mesh material={m.soil} position={[0, 0.088, 0]} rotation={[-Math.PI / 2, 0, 0]} castShadow receiveShadow>
          <circleGeometry args={[0.044, 24]} />
        </mesh>
        {assets.vineGeos.map((vg, i) => (
          <mesh key={i} geometry={vg} material={assets.vineMat} castShadow receiveShadow />
        ))}
        <instancedMesh
          ref={pothosRef}
          args={[assets.pLeafGeo, assets.pLeafMat, assets.leafSamples.length]}
          castShadow
          receiveShadow
        />
      </group>

      {/* Alt raf sol: yatay istifli iki kitap */}
      <mesh
        material={assets.lowerMats[0]}
        position={[1.29, 1.133 + LOWER_STACK[0].t / 2, -0.845]}
        rotation={[0, 0.06, Math.PI / 2]}
        castShadow
        receiveShadow
      >
        <boxGeometry args={[LOWER_STACK[0].t, LOWER_STACK[0].h, LOWER_STACK[0].d]} />
      </mesh>
      <mesh
        material={assets.lowerMats[1]}
        position={[1.285, 1.133 + LOWER_STACK[0].t + LOWER_STACK[1].t / 2, -0.842]}
        rotation={[0, -0.09, Math.PI / 2]}
        castShadow
        receiveShadow
      >
        <boxGeometry args={[LOWER_STACK[1].t, LOWER_STACK[1].h, LOWER_STACK[1].d]} />
      </mesh>

      {/* Alt raf orta: küçük pirinç jiroskop */}
      <group position={[1.92, 1.133, -0.84]} rotation={[0, -0.25, 0]}>
        <mesh geometry={assets.gyroBase} material={m.brassDull} castShadow receiveShadow />
        <group position={[0, 0.102, 0]} rotation={[0.14, 0, -0.26]}>
          <mesh material={m.brass} castShadow receiveShadow>
            <torusGeometry args={[0.056, 0.0034, 12, 42]} />
          </mesh>
          <group rotation={[0, 0.65, 0]}>
            <mesh material={m.brassDull} castShadow receiveShadow>
              <torusGeometry args={[0.045, 0.0028, 12, 38]} />
            </mesh>
            <mesh geometry={assets.gyroRotor} material={m.brass} castShadow receiveShadow />
            <mesh material={m.steel} castShadow receiveShadow>
              <cylinderGeometry args={[0.0022, 0.0022, 0.092, 12]} />
            </mesh>
          </group>
        </group>
      </group>

      {/* Alt raf sağ: ay küresi */}
      <MoonGlobe m={m} moon={moon} onMoon={onMoon} />
    </group>
  )
}

/* -------------------------------------------------------------------------- */
/* 4. YUVARLAK DUVAR SAATİ (gerçek yerel saat, akıcı saniye kolu)             */
/* -------------------------------------------------------------------------- */

function WallClock({ m }: { m: SharedMats }) {
  const hrRef = useRef<THREE.Group>(null)
  const minRef = useRef<THREE.Group>(null)
  const secRef = useRef<THREE.Group>(null)

  // Yerel gece yarısı zaman damgası (useFrame içinde nesne üretmemek için)
  const midnightMs = useMemo(() => {
    const now = new Date()
    return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  }, [])

  const { rimGeo, faceMat, handMat, secMat } = useMemo(() => {
    const faceTex = makeTex(1024, 1024, (g) => {
      g.fillStyle = '#efe6cf'
      g.fillRect(0, 0, 1024, 1024)
      const grad = g.createRadialGradient(512, 512, 120, 512, 512, 512)
      grad.addColorStop(0, 'rgba(255,252,244,0.3)')
      grad.addColorStop(0.84, 'rgba(210,196,164,0.12)')
      grad.addColorStop(1, 'rgba(130,115,85,0.4)')
      g.fillStyle = grad
      g.fillRect(0, 0, 1024, 1024)

      g.translate(512, 512)
      // İç ince halka
      g.strokeStyle = '#3a352c'; g.lineWidth = 4
      g.beginPath(); g.arc(0, 0, 444, 0, Math.PI * 2); g.stroke()
      g.lineWidth = 2
      g.beginPath(); g.arc(0, 0, 424, 0, Math.PI * 2); g.stroke()

      // Dakika ve saat çizgileri
      for (let i = 0; i < 60; i++) {
        g.save()
        g.rotate((i * Math.PI) / 30)
        const major = i % 5 === 0
        g.fillStyle = '#1f2526'
        g.fillRect(major ? -5 : -2, -464, major ? 10 : 4, major ? 38 : 20)
        g.restore()
      }

      // Klasik rakamlar (1..12)
      g.fillStyle = '#1b2224'
      g.font = '600 76px Georgia, serif'
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      for (let n = 1; n <= 12; n++) {
        const ang = (n * Math.PI) / 6 - Math.PI / 2
        g.fillText(String(n), Math.cos(ang) * 352, Math.sin(ang) * 352)
      }
    }, 613)

    const rim = lathe([
      [0.12, 0], [0.132, 0], [0.134, 0.008], [0.132, 0.028],
      [0.126, 0.036], [0.119, 0.035], [0.117, 0.024], [0.12, 0.022],
    ], 56)
    rim.rotateX(Math.PI / 2)

    return {
      rimGeo: rim,
      faceMat: new THREE.MeshStandardMaterial({ map: faceTex, roughness: 0.52 }),
      handMat: new THREE.MeshStandardMaterial({ color: '#1b252e', metalness: 0.55, roughness: 0.35 }),
      secMat: new THREE.MeshStandardMaterial({ color: '#a51d35', roughness: 0.36 }),
    }
  }, [])

  useFrame(() => {
    const ms = (((Date.now() - midnightMs) % 86400000) + 86400000) % 86400000
    const sec = (ms / 1000) % 60
    const min = (ms / 60000) % 60
    const hr = (ms / 3600000) % 12
    if (secRef.current) secRef.current.rotation.z = -(sec / 60) * Math.PI * 2
    if (minRef.current) minRef.current.rotation.z = -(min / 60) * Math.PI * 2
    if (hrRef.current) hrRef.current.rotation.z = -(hr / 12) * Math.PI * 2
  })

  return (
    <group position={[0.9, 1.47, WALL_Z]}>
      {/* Pirinç çerçeve ve arka kasa */}
      <mesh geometry={rimGeo} material={m.brass} castShadow receiveShadow />
      <mesh material={m.brassDull} position={[0, 0, 0.011]} rotation={[Math.PI / 2, 0, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.124, 0.124, 0.02, 48]} />
      </mesh>
      {/* Kemik kadran */}
      <mesh material={faceMat} position={[0, 0, 0.022]} castShadow receiveShadow>
        <circleGeometry args={[0.12, 56]} />
      </mesh>
      {/* Akrep */}
      <group ref={hrRef} position={[0, 0, 0.0255]}>
        <mesh material={handMat} position={[0, 0.026, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.0085, 0.064, 0.002]} />
        </mesh>
      </group>
      {/* Yelkovan */}
      <group ref={minRef} position={[0, 0, 0.0285]}>
        <mesh material={handMat} position={[0, 0.04, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.006, 0.092, 0.002]} />
        </mesh>
      </group>
      {/* Saniye kolu */}
      <group ref={secRef} position={[0, 0, 0.031]}>
        <mesh material={secMat} position={[0, 0.038, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.0024, 0.112, 0.0016]} />
        </mesh>
      </group>
      {/* Merkez pirinç pim */}
      <mesh material={m.brass} position={[0, 0, 0.032]} rotation={[Math.PI / 2, 0, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.007, 0.008, 0.006, 20]} />
      </mesh>
    </group>
  )
}

/* -------------------------------------------------------------------------- */
/* 5. ESKİ OSİLOSKOP (canlı 20 Hz θ izi, 256×192 fosfor ekran)                */
/* -------------------------------------------------------------------------- */

function drawScope(g: CanvasRenderingContext2D, buf: Sample[], fallbackTh: number) {
  const W = 256, H = 192
  // Koyu fosfor ekran zemini
  g.fillStyle = '#09140e'
  g.fillRect(0, 0, W, H)

  // Izgara (8×6 bölme)
  g.strokeStyle = 'rgba(115,205,135,0.2)'
  g.lineWidth = 1
  for (let i = 1; i < 8; i++) {
    const x = (i * W) / 8 + 0.5
    g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke()
  }
  for (let j = 1; j < 6; j++) {
    const y = (j * H) / 6 + 0.5
    g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke()
  }
  // Merkez eksenler ve ince çentikler
  g.strokeStyle = 'rgba(135,220,150,0.34)'
  g.beginPath(); g.moveTo(0, H * 0.5 + 0.5); g.lineTo(W, H * 0.5 + 0.5); g.stroke()
  g.beginPath(); g.moveTo(W * 0.5 + 0.5, 0); g.lineTo(W * 0.5 + 0.5, H); g.stroke()
  for (let i = 1; i < 40; i++) {
    const x = (i * W) / 40
    g.beginPath(); g.moveTo(x, H * 0.5 - 2.5); g.lineTo(x, H * 0.5 + 2.5); g.stroke()
  }

  // Son 3 saniyelik pencereyi ayırmadan tara
  const n = buf.length
  const tEnd = n > 0 ? buf[n - 1].t : 0
  const tStart = tEnd - 3
  let start = n
  for (let i = n - 1; i >= 0; i--) {
    if (buf[i].t < tStart) break
    start = i
  }

  // Otomatik ölçek (en az ±5 derece)
  let maxDeg = 5
  for (let i = start; i < n; i++) {
    const d = Math.abs(buf[i].th * RAD2DEG)
    if (d > maxDeg) maxDeg = d
  }
  if (start >= n) {
    const d = Math.abs(fallbackTh * RAD2DEG)
    if (d > maxDeg) maxDeg = d
  }
  const span = maxDeg > 5 ? maxDeg * 1.15 : 5

  const tracePath = () => {
    g.beginPath()
    if (start < n - 1) {
      const spanT = Math.max(0.05, tEnd - buf[start].t)
      const xOff = (1 - Math.min(1, spanT / 3)) * (W - 16)
      for (let i = start; i < n; i++) {
        const s = buf[i]
        const px = 8 + xOff + ((s.t - buf[start].t) / 3) * (W - 16)
        const py = H * 0.5 - ((s.th * RAD2DEG) / span) * (H * 0.41)
        if (i === start) g.moveTo(px, py)
        else g.lineTo(px, py)
      }
    } else {
      const py = H * 0.5 - ((fallbackTh * RAD2DEG) / span) * (H * 0.41)
      g.moveTo(8, py); g.lineTo(W - 8, py)
    }
  }

  // Çok katmanlı kehribar-yeşil fosfor parıltısı
  g.lineJoin = 'round'; g.lineCap = 'round'
  g.strokeStyle = 'rgba(135,245,130,0.24)'; g.lineWidth = 6.5; tracePath(); g.stroke()
  g.strokeStyle = 'rgba(205,255,135,0.62)'; g.lineWidth = 2.8; tracePath(); g.stroke()
  g.strokeStyle = '#f2ffd4'; g.lineWidth = 1.3; tracePath(); g.stroke()

  // Uçtaki parlak elektron noktası
  const lastTh = n > 0 ? buf[n - 1].th : fallbackTh
  const tipY = H * 0.5 - ((lastTh * RAD2DEG) / span) * (H * 0.41)
  g.fillStyle = '#ffffe2'
  g.beginPath(); g.arc(W - 8, tipY, 2.6, 0, Math.PI * 2); g.fill()

  // Köşe ölçek bilgisi
  g.fillStyle = 'rgba(185,245,160,0.78)'
  g.font = '600 11px monospace'
  g.textAlign = 'left'; g.fillText(`θ ±${Math.round(span)}°`, 8, 15)
  g.textAlign = 'right'; g.fillText('3.0 s', W - 8, 15)
}

function Oscilloscope({ m }: { m: SharedMats }) {
  const knobsRef = useRef<THREE.InstancedMesh>(null)
  const capsRef = useRef<THREE.InstancedMesh>(null)
  const ventsRef = useRef<THREE.InstancedMesh>(null)
  const feetRef = useRef<THREE.InstancedMesh>(null)
  const accRef = useRef(0)

  const assets = useMemo(() => {
    const c = document.createElement('canvas')
    c.width = 256
    c.height = 192
    const ctx = c.getContext('2d')!
    drawScope(ctx, engine.buf, engine.sim.state[2])
    const tex = new THREE.CanvasTexture(c)
    tex.colorSpace = THREE.SRGBColorSpace
    tex.anisotropy = 4

    // Yuvarlak köşeli CRT ekran (UV'ler [0,1] aralığına çekilir)
    const sw = 0.146, sh = 0.112
    const screenGeo = new THREE.ShapeGeometry(roundRectShape(sw, sh, 0.015), 14)
    const uv = screenGeo.attributes.uv as THREE.BufferAttribute
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, (uv.getX(i) + sw / 2) / sw, (uv.getY(i) + sh / 2) / sh)
    }
    uv.needsUpdate = true

    // CRT çerçeve siperi
    const hoodOuter = roundRectShape(0.168, 0.132, 0.018)
    const hoodHole = roundRectShape(0.144, 0.11, 0.014)
    hoodOuter.holes.push(hoodHole)
    const hoodGeo = new THREE.ExtrudeGeometry(hoodOuter, {
      depth: 0.016, bevelEnabled: true, bevelSize: 0.003, bevelThickness: 0.003, bevelSegments: 3, curveSegments: 14,
    })

    // Üst taşıma kulpu
    const handleCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.088, 0, 0),
      new THREE.Vector3(-0.082, 0.028, 0),
      new THREE.Vector3(0, 0.032, 0),
      new THREE.Vector3(0.082, 0.028, 0),
      new THREE.Vector3(0.088, 0, 0),
    ])
    const handleGeo = new THREE.TubeGeometry(handleCurve, 24, 0.0055, 10, false)

    // Örneklenmiş parçalar: düğmeler, başlıklar, havalandırma yarıkları, ayaklar
    const knobGeo = lathe([[0, 0], [0.013, 0], [0.013, 0.004], [0.011, 0.015], [0, 0.015]], 18)
    knobGeo.rotateX(Math.PI / 2)
    const capGeo = new THREE.CylinderGeometry(0.006, 0.006, 0.003, 16)
    capGeo.rotateX(Math.PI / 2)
    const ventGeo = new THREE.BoxGeometry(0.004, 0.008, 0.13)
    const footGeo = new THREE.CylinderGeometry(0.016, 0.018, 0.012, 18)

    return {
      ctx,
      tex,
      screenGeo,
      hoodGeo,
      handleGeo,
      knobGeo,
      capGeo,
      ventGeo,
      footGeo,
      caseMat: new THREE.MeshPhysicalMaterial({ color: '#cbc8bc', roughness: 0.36, clearcoat: 0.45, clearcoatRoughness: 0.25 }),
      panelMat: new THREE.MeshStandardMaterial({ color: '#273236', roughness: 0.56, metalness: 0.25 }),
      hoodMat: new THREE.MeshStandardMaterial({ color: '#1b2022', roughness: 0.65 }),
      knobMat: new THREE.MeshStandardMaterial({ color: '#1f2326', roughness: 0.48 }),
      ledMat: new THREE.MeshStandardMaterial({ color: '#8dff9a', emissive: '#6aff80', emissiveIntensity: 1.5, toneMapped: false }),
      screenMat: new THREE.MeshStandardMaterial({
        map: tex,
        emissive: new THREE.Color('#ffffff'),
        emissiveMap: tex,
        emissiveIntensity: 1.15,
        roughness: 0.22,
        toneMapped: false,
      }),
    }
  }, [])

  useEffect(() => {
    const o = new THREE.Object3D()
    // 6 döner düğme (4 büyük sağ panelde, 2 küçük alt panelde)
    const knobPos: [number, number, number, number][] = [
      [0.088, 0.184, 0.132, 1.05],
      [0.088, 0.138, 0.132, 1.05],
      [0.088, 0.092, 0.132, 0.85],
      [0.122, 0.138, 0.132, 0.72],
      [-0.088, 0.056, 0.132, 0.68],
      [-0.044, 0.056, 0.132, 0.68],
    ]
    if (knobsRef.current && capsRef.current) {
      knobPos.forEach(([x, y, z, s], i) => {
        o.position.set(x, y, z); o.rotation.set(0, 0, 0); o.scale.setScalar(s); o.updateMatrix()
        knobsRef.current!.setMatrixAt(i, o.matrix)
        o.position.set(x, y, z + 0.0155 * s); o.scale.setScalar(s); o.updateMatrix()
        capsRef.current!.setMatrixAt(i, o.matrix)
      })
      knobsRef.current.instanceMatrix.needsUpdate = true
      capsRef.current.instanceMatrix.needsUpdate = true
    }
    // Yan havalandırma yarıkları (her iki yanda 5 adet)
    if (ventsRef.current) {
      let idx = 0
      for (const sx of [-0.15, 0.15]) {
        for (let k = 0; k < 5; k++) {
          o.position.set(sx, 0.075 + k * 0.024, -0.01)
          o.rotation.set(0, 0, 0); o.scale.setScalar(1); o.updateMatrix()
          ventsRef.current.setMatrixAt(idx++, o.matrix)
        }
      }
      ventsRef.current.instanceMatrix.needsUpdate = true
    }
    // 4 kauçuk ayak
    if (feetRef.current) {
      let idx = 0
      for (const fx of [-0.115, 0.115]) {
        for (const fz of [-0.095, 0.095]) {
          o.position.set(fx, 0.006, fz)
          o.rotation.set(0, 0, 0); o.scale.setScalar(1); o.updateMatrix()
          feetRef.current.setMatrixAt(idx++, o.matrix)
        }
      }
      feetRef.current.instanceMatrix.needsUpdate = true
    }
  }, [])

  useFrame((_, dt) => {
    accRef.current += dt
    if (accRef.current >= 0.05) {
      accRef.current = accRef.current % 0.05
      drawScope(assets.ctx, engine.buf, engine.sim.state[2])
      assets.tex.needsUpdate = true
    }
  })

  return (
    <group position={[1.42, 0, -0.24]} rotation={[0, -0.14, 0]}>
      {/* Ana krem-gri emaye gövde (0.30 × 0.24 × 0.26 m) */}
      <RoundedBox args={[0.3, 0.228, 0.26]} radius={0.014} position={[0, 0.126, 0]} material={assets.caseMat} castShadow receiveShadow />
      {/* Ön kontrol yüzü */}
      <RoundedBox args={[0.274, 0.198, 0.01]} radius={0.006} position={[0, 0.126, 0.127]} material={assets.panelMat} castShadow receiveShadow />
      {/* CRT ekran siperi ve canlı ekran */}
      <mesh geometry={assets.hoodGeo} material={assets.hoodMat} position={[-0.044, 0.144, 0.126]} castShadow receiveShadow />
      <mesh geometry={assets.screenGeo} material={assets.screenMat} position={[-0.044, 0.144, 0.134]} castShadow receiveShadow />
      {/* Döner düğmeler ve pirinç kapaklar */}
      <instancedMesh ref={knobsRef} args={[assets.knobGeo, assets.knobMat, 6]} castShadow receiveShadow />
      <instancedMesh ref={capsRef} args={[assets.capGeo, m.brass, 6]} castShadow receiveShadow />
      {/* Güç gösterge ışığı */}
      <mesh material={assets.ledMat} position={[0.112, 0.058, 0.133]} castShadow receiveShadow>
        <sphereGeometry args={[0.0048, 14, 12]} />
      </mesh>
      {/* Üst taşıma kulpu */}
      <mesh geometry={assets.handleGeo} material={m.iron} position={[0, 0.24, 0]} castShadow receiveShadow />
      {/* Yan havalandırma yarıkları ve kauçuk ayaklar */}
      <instancedMesh ref={ventsRef} args={[assets.ventGeo, m.iron, 10]} castShadow receiveShadow />
      <instancedMesh ref={feetRef} args={[assets.footGeo, m.rubber, 4]} castShadow receiveShadow />
    </group>
  )
}

/* -------------------------------------------------------------------------- */
/* 6. TEZGAH EŞYALARI (kahve kupası, açık defter + kalem, küçük tornavida)    */
/* -------------------------------------------------------------------------- */

function BenchClutter({ m }: { m: SharedMats }) {
  const assets = useMemo(() => {
    // Kahve kupası (yükseklik 0.088 m <= 0.10 m)
    const mugGeo = lathe([
      [0, 0], [0.032, 0], [0.036, 0.005], [0.038, 0.025], [0.038, 0.084],
      [0.036, 0.088], [0.0325, 0.088], [0.032, 0.082], [0.031, 0.012], [0, 0.012],
    ], 36)
    const mugHandle = new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.036, 0.07, 0),
        new THREE.Vector3(0.058, 0.064, 0),
        new THREE.Vector3(0.06, 0.036, 0),
        new THREE.Vector3(0.036, 0.024, 0),
      ]),
      18,
      0.0046,
      10,
      false,
    )
    const mugMat = new THREE.MeshPhysicalMaterial({ color: '#e3dac8', roughness: 0.26, clearcoat: 0.72, clearcoatRoughness: 0.16 })
    const coffeeMat = new THREE.MeshPhysicalMaterial({ color: '#24140c', roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.06 })

    // Açık defter kavisli sayfa bloğu ve kareli kağıt + sinüs çizimi
    const pageGeo = new THREE.BoxGeometry(0.24, 0.01, 0.17, 24, 1, 1)
    const pAttr = pageGeo.attributes.position as THREE.BufferAttribute
    for (let i = 0; i < pAttr.count; i++) {
      if (pAttr.getY(i) > 0) {
        const nx = Math.abs(pAttr.getX(i)) / 0.12
        const arch = 0.0075 * Math.sin(Math.pow(nx, 0.75) * Math.PI) * (1 - 0.18 * nx) - 0.0028 * (1 - nx) * (1 - nx)
        pAttr.setY(i, 0.005 + arch)
      }
    }
    pageGeo.computeVertexNormals()

    const pageTex = makeTex(1024, 768, (g) => {
      g.fillStyle = '#f2ead7'; g.fillRect(0, 0, 1024, 768)
      // Kareli kağıt çizgileri
      g.strokeStyle = 'rgba(72,135,148,0.22)'; g.lineWidth = 1.2
      for (let x = 24; x < 1000; x += 22) { g.beginPath(); g.moveTo(x, 24); g.lineTo(x, 744); g.stroke() }
      for (let y = 24; y < 744; y += 22) { g.beginPath(); g.moveTo(24, y); g.lineTo(1000, y); g.stroke() }
      // Orta sırt gölgesi
      const sg = g.createLinearGradient(474, 0, 550, 0)
      sg.addColorStop(0, 'rgba(70,56,40,0)')
      sg.addColorStop(0.5, 'rgba(65,50,35,0.26)')
      sg.addColorStop(1, 'rgba(70,56,40,0)')
      g.fillStyle = sg; g.fillRect(474, 0, 76, 768)

      // Sol sayfa: eksenler ve sönümlü sinüs eğrisi
      g.strokeStyle = '#2d373d'; g.lineWidth = 2.6
      g.beginPath(); g.moveTo(76, 384); g.lineTo(462, 384); g.moveTo(106, 560); g.lineTo(106, 196); g.stroke()
      g.strokeStyle = '#1d4f78'; g.lineWidth = 3.2
      g.beginPath()
      for (let i = 0; i <= 180; i++) {
        const u = i / 180
        const x = 106 + u * 340
        const y = 384 - Math.exp(-u * 2.4) * Math.sin(u * Math.PI * 5.5) * 145
        if (i === 0) g.moveTo(x, y); else g.lineTo(x, y)
      }
      g.stroke()
      g.fillStyle = '#333b3e'; g.font = 'italic 24px Georgia, serif'
      g.fillText('θ(t) — sönümlü salınım', 92, 136)
      g.fillText('t', 452, 412)

      // Sağ sayfa: faz düzlemi spirali ve not satırları
      g.strokeStyle = '#2d373d'; g.lineWidth = 2.2
      g.beginPath(); g.moveTo(610, 340); g.lineTo(905, 340); g.moveTo(758, 470); g.lineTo(758, 210); g.stroke()
      g.strokeStyle = '#8b2f38'; g.lineWidth = 2.8
      g.beginPath()
      for (let i = 0; i <= 160; i++) {
        const a = i * 0.14
        const rad = 115 * Math.exp(-a * 0.14)
        const x = 758 + Math.cos(a) * rad
        const y = 340 + Math.sin(a) * rad * 0.85
        if (i === 0) g.moveTo(x, y); else g.lineTo(x, y)
      }
      g.stroke()
      g.fillStyle = '#3b4346'; g.font = 'italic 22px Georgia, serif'
      g.fillText('faz yörüngesi (θ, θ̇)', 625, 146)
      g.fillText('Q = diag(20, 1, 50, 1)', 615, 585)
      g.fillText('R = 0.1', 615, 628)
    }, 811)

    const sideMat = new THREE.MeshStandardMaterial({ color: '#e5dcc5', roughness: 0.9 })
    const topMat = new THREE.MeshStandardMaterial({ map: pageTex, roughness: 0.86 })
    const pageMats = [sideMat, sideMat, topMat, sideMat, sideMat, sideMat]
    const coverMat = new THREE.MeshStandardMaterial({ color: '#5c262a', roughness: 0.72 })

    // Kalem parçaları
    const tipGeo = lathe([[0, 0.022], [0.001, 0.017], [0.0038, 0], [0, 0]], 12)
    const pencilMat = new THREE.MeshStandardMaterial({ color: '#d4a030', roughness: 0.45 })
    const woodTipMat = new THREE.MeshStandardMaterial({ color: '#d8ba8c', roughness: 0.82 })
    const eraserMat = new THREE.MeshStandardMaterial({ color: '#cc7b78', roughness: 0.85 })

    // Küçük tornavida sapı (torna profili)
    const driverHandle = lathe([
      [0, 0], [0.007, 0.002], [0.0105, 0.014], [0.011, 0.044],
      [0.0082, 0.056], [0.0102, 0.068], [0.006, 0.078], [0, 0.078],
    ], 16)
    const handleMat = new THREE.MeshPhysicalMaterial({ color: '#9c2c24', roughness: 0.28, clearcoat: 0.78, clearcoatRoughness: 0.16 })

    return {
      mugGeo, mugHandle, mugMat, coffeeMat,
      pageGeo, pageMats, coverMat,
      tipGeo, pencilMat, woodTipMat, eraserMat,
      driverHandle, handleMat,
    }
  }, [])

  return (
    <group>
      {/* Kahve kupası */}
      <group position={[-1.35, 0, 0.28]} rotation={[0, 0.75, 0]}>
        <mesh geometry={assets.mugGeo} material={assets.mugMat} castShadow receiveShadow />
        <mesh geometry={assets.mugHandle} material={assets.mugMat} castShadow receiveShadow />
        <mesh material={assets.coffeeMat} position={[0, 0.072, 0]} rotation={[-Math.PI / 2, 0, 0]} castShadow receiveShadow>
          <circleGeometry args={[0.032, 28]} />
        </mesh>
      </group>

      {/* Açık defter ve kurşun kalem */}
      <group position={[-0.55, 0, 0.3]} rotation={[0, 0.16, 0]}>
        <RoundedBox args={[0.254, 0.004, 0.182]} radius={0.0015} position={[0, 0.002, 0]} material={assets.coverMat} castShadow receiveShadow />
        <mesh geometry={assets.pageGeo} material={assets.pageMats} position={[0, 0.009, 0]} castShadow receiveShadow />
        {/* Kalem */}
        <group position={[0.052, 0.02, 0.01]} rotation={[0, 0.42, Math.PI / 2]}>
          <mesh material={assets.pencilMat} castShadow receiveShadow>
            <cylinderGeometry args={[0.0038, 0.0038, 0.135, 6]} />
          </mesh>
          <mesh geometry={assets.tipGeo} material={assets.woodTipMat} position={[0, 0.0675, 0]} castShadow receiveShadow />
          <mesh material={assets.eraserMat} position={[0, -0.072, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.0036, 0.0036, 0.01, 12]} />
          </mesh>
        </group>
      </group>

      {/* Küçük tornavida */}
      <group position={[0.45, 0.011, 0.34]} rotation={[0, -0.52, Math.PI / 2]}>
        <mesh geometry={assets.driverHandle} material={assets.handleMat} position={[0, -0.078, 0]} castShadow receiveShadow />
        <mesh material={m.steel} position={[0, 0.044, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[0.0022, 0.0022, 0.088, 12]} />
        </mesh>
        <mesh material={m.steel} position={[0, 0.091, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.0044, 0.009, 0.0012]} />
        </mesh>
      </group>
    </group>
  )
}

/* -------------------------------------------------------------------------- */
/* 7. SARI PLASTİK ÖRDEK (tıklayınca zıplama ve esneme, dönen replikler)      */
/* -------------------------------------------------------------------------- */

const DUCK_LINES = [
  'Vak! Kutuplar sol yarı düzlemde, içim rahat.',
  'Vak! Hata ayıklamada benden iyisi yok.',
  'Vak! Integrali sarma, bana sarıl.',
] as const

function RubberDuck({ onSay }: { onSay: (t: string) => void }) {
  const duckRef = useRef<THREE.Group>(null)
  const animRef = useRef({ active: false, t: 0 })
  const lineIdx = useRef(0)

  const assets = useMemo(() => {
    const bodyGeo = lathe([
      [0, 0], [0.022, 0.0005], [0.03, 0.006], [0.033, 0.016],
      [0.032, 0.028], [0.026, 0.039], [0.016, 0.046], [0, 0.048],
    ], 32)
    const tailGeo = lathe([
      [0, 0], [0.014, 0.001], [0.011, 0.01], [0.0055, 0.019], [0, 0.023],
    ], 20)
    const billGeo = lathe([
      [0, 0], [0.0115, 0.001], [0.011, 0.009], [0.009, 0.017], [0.0045, 0.021], [0, 0.0215],
    ], 24)
    return {
      bodyGeo,
      tailGeo,
      billGeo,
      yellow: new THREE.MeshPhysicalMaterial({ color: '#f3c41c', roughness: 0.34, clearcoat: 0.45, clearcoatRoughness: 0.22 }),
      orange: new THREE.MeshPhysicalMaterial({ color: '#e8621c', roughness: 0.36, clearcoat: 0.42, clearcoatRoughness: 0.24 }),
      eye: new THREE.MeshPhysicalMaterial({ color: '#141517', roughness: 0.12, clearcoat: 1 }),
    }
  }, [])

  useFrame((_, dt) => {
    const a = animRef.current
    const g = duckRef.current
    if (!a.active || !g) return
    a.t += dt
    const dur = 0.6
    if (a.t >= dur) {
      a.active = false
      a.t = 0
      g.position.y = 0
      g.scale.set(1, 1, 1)
      g.rotation.z = 0
      return
    }
    const u = a.t / dur
    let y = 0, sy = 1, sxz = 1, rz = 0
    if (u < 0.2) {
      // Sıçrama öncesi ezilme
      const k = Math.sin((u / 0.2) * Math.PI)
      sy = 1 - 0.22 * k
      sxz = 1 + 0.14 * k
    } else if (u < 0.74) {
      // Zıplama yayı (tepe yüksekliği 0.028 m: toplam < 0.12 m)
      const p = (u - 0.2) / 0.54
      const hop = Math.sin(p * Math.PI)
      y = 0.028 * hop
      sy = 1 + 0.16 * hop
      sxz = 1 - 0.08 * hop
      rz = Math.sin(p * Math.PI * 2) * 0.14
    } else {
      // İniş ezilmesi ve toparlanma
      const k = Math.sin(((u - 0.74) / 0.26) * Math.PI)
      sy = 1 - 0.17 * k
      sxz = 1 + 0.1 * k
    }
    g.position.y = y
    g.scale.set(sxz, sy, sxz)
    g.rotation.z = rz
  })

  const onClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation()
    if (e.delta > 5) return
    animRef.current.active = true
    animRef.current.t = 0
    onSay(DUCK_LINES[lineIdx.current % DUCK_LINES.length])
    lineIdx.current++
  }

  return (
    <group position={[1.45, 0, 0.22]} rotation={[0, -0.65, 0]} onClick={onClick} onPointerOver={onPointerOver} onPointerOut={onPointerOut}>
      <group ref={duckRef}>
        {/* Gövde */}
        <mesh geometry={assets.bodyGeo} material={assets.yellow} scale={[0.92, 1, 1.24]} castShadow receiveShadow />
        {/* Yukarı kıvrık kuyruk */}
        <mesh geometry={assets.tailGeo} material={assets.yellow} position={[0, 0.03, -0.036]} rotation={[-0.95, 0, 0]} castShadow receiveShadow />
        {/* Kanatlar */}
        <mesh material={assets.yellow} position={[-0.028, 0.025, -0.004]} rotation={[0.14, 0.12, 0.18]} scale={[0.32, 0.62, 1.12]} castShadow receiveShadow>
          <sphereGeometry args={[0.022, 18, 14]} />
        </mesh>
        <mesh material={assets.yellow} position={[0.028, 0.025, -0.004]} rotation={[0.14, -0.12, -0.18]} scale={[0.32, 0.62, 1.12]} castShadow receiveShadow>
          <sphereGeometry args={[0.022, 18, 14]} />
        </mesh>
        {/* Kafa */}
        <mesh material={assets.yellow} position={[0, 0.065, 0.021]} castShadow receiveShadow>
          <sphereGeometry args={[0.0235, 26, 20]} />
        </mesh>
        {/* Turuncu gaga */}
        <mesh
          geometry={assets.billGeo}
          material={assets.orange}
          position={[0, 0.059, 0.039]}
          rotation={[Math.PI / 2 - 0.08, 0, 0]}
          scale={[1.05, 1, 0.52]}
          castShadow
          receiveShadow
        />
        {/* Gözler */}
        <mesh material={assets.eye} position={[-0.0142, 0.07, 0.038]} castShadow receiveShadow>
          <sphereGeometry args={[0.0035, 14, 10]} />
        </mesh>
        <mesh material={assets.eye} position={[0.0142, 0.07, 0.038]} castShadow receiveShadow>
          <sphereGeometry args={[0.0035, 14, 10]} />
        </mesh>
      </group>
    </group>
  )
}

/* -------------------------------------------------------------------------- */
/* 8. SALON BİTKİSİ (KAUÇUK), AHŞAP TABURE VE ÇERÇEVELİ MAVİ KOPYA            */
/* -------------------------------------------------------------------------- */

function FloorAndWallDecor({ m }: { m: SharedMats }) {
  const figLeavesRef = useRef<THREE.InstancedMesh>(null)

  const assets = useMemo(() => {
    // Seramik saksı ve altlık (kauçuk bitkisi)
    const potGeo = lathe([
      [0, 0.015], [0.125, 0.015], [0.165, 0.14], [0.182, 0.27],
      [0.172, 0.365], [0.168, 0.38], [0.15, 0.38], [0.146, 0.33], [0.115, 0.05], [0, 0.05],
    ], 36)
    const saucerGeo = lathe([
      [0, 0], [0.142, 0], [0.155, 0.026], [0.148, 0.028], [0.136, 0.012], [0, 0.012],
    ], 36)
    const potMat = new THREE.MeshPhysicalMaterial({ color: '#dad2c2', roughness: 0.34, clearcoat: 0.52, clearcoatRoughness: 0.2 })

    // Gövde ve 3 yükselen dal (toplam yükseklik ~1.7 m)
    const barkMat = new THREE.MeshStandardMaterial({ color: '#4c392b', roughness: 0.88 })
    const stemCurves = [
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.33, 0),
        new THREE.Vector3(-0.02, 0.72, 0.01),
        new THREE.Vector3(0.03, 1.16, -0.02),
        new THREE.Vector3(0.01, 1.56, 0.02),
      ]),
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.02, 0.34, 0.01),
        new THREE.Vector3(0.1, 0.76, 0.06),
        new THREE.Vector3(0.15, 1.18, 0.09),
        new THREE.Vector3(0.17, 1.44, 0.07),
      ]),
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.02, 0.34, -0.01),
        new THREE.Vector3(-0.11, 0.74, -0.05),
        new THREE.Vector3(-0.16, 1.12, 0.04),
        new THREE.Vector3(-0.18, 1.38, 0.06),
      ]),
    ]
    const stemGeos = stemCurves.map((c, i) => new THREE.TubeGeometry(c, 22, i === 0 ? 0.018 : 0.013, 10, false))

    // Parlak geniş kauçuk yaprağı dokusu ve geometrisi
    const figTex = makeTex(256, 512, (g) => {
      const grad = g.createLinearGradient(0, 0, 0, 512)
      grad.addColorStop(0, '#163524')
      grad.addColorStop(0.6, '#1f4932')
      grad.addColorStop(1, '#28573b')
      g.fillStyle = grad
      g.fillRect(0, 0, 256, 512)
      // Orta ana damar (açık krem-yeşil)
      g.strokeStyle = 'rgba(202,216,170,0.68)'; g.lineWidth = 7
      g.beginPath(); g.moveTo(128, 8); g.lineTo(128, 494); g.stroke()
      // Paralel yan damarlar
      g.strokeStyle = 'rgba(176,198,154,0.22)'; g.lineWidth = 2.4
      for (let y = 44; y < 460; y += 26) {
        g.beginPath(); g.moveTo(128, y); g.lineTo(12, y + 36); g.stroke()
        g.beginPath(); g.moveTo(128, y); g.lineTo(244, y + 36); g.stroke()
      }
    }, 907)
    const figLeafMat = new THREE.MeshPhysicalMaterial({
      map: figTex, roughness: 0.26, clearcoat: 0.72, clearcoatRoughness: 0.16, side: THREE.DoubleSide,
    })
    const figLeafGeo = leafGeo(0.22, 0.115, 0.036, 0.014, false)

    const figLeaves: { pos: THREE.Vector3; rot: THREE.Euler; sc: number }[] = []
    const rng = rand(941)
    stemCurves.forEach((curve, ci) => {
      const count = ci === 0 ? 12 : 8
      for (let i = 0; i < count; i++) {
        const t = 0.24 + (i / (count - 1)) * 0.76
        const pt = curve.getPoint(t)
        const yaw = i * 2.39996 + ci * 1.4 // altın açı dizilimi
        const pitch = -0.35 + (1 - t) * 0.55 + (rng() - 0.5) * 0.22
        const roll = (rng() - 0.5) * 0.28
        figLeaves.push({
          pos: pt.clone(),
          rot: new THREE.Euler(pitch, yaw, roll),
          sc: 0.78 + (1 - t * 0.35) * 0.38 + rng() * 0.12,
        })
      }
    })

    // Ahşap tabure oturak profili
    const seatGeo = lathe([
      [0, 0.544], [0.166, 0.544], [0.175, 0.552], [0.176, 0.572], [0.168, 0.58], [0, 0.58],
    ], 44)

    // Çerçeveli sarkaç teknik mavi kopya (0.40 × 0.55 m)
    const bpFrame = frameGeo(0.4, 0.55, 0.022, 0.018, 0.003)
    const bpTex = makeTex(1024, 1408, (g) => {
      // Kemik paspartu kenarlık
      g.fillStyle = '#ece4d2'; g.fillRect(0, 0, 1024, 1408)
      // Prusya mavisi teknik çizim alanı
      const bx = 76, by = 78, bw = 872, bh = 1252
      g.fillStyle = '#173a5e'; g.fillRect(bx, by, bw, bh)
      // İnce beyaz teknik ızgara
      g.strokeStyle = 'rgba(220,238,255,0.12)'; g.lineWidth = 1.2
      for (let x = bx; x <= bx + bw; x += 36) { g.beginPath(); g.moveTo(x, by); g.lineTo(x, by + bh); g.stroke() }
      for (let y = by; y <= by + bh; y += 36) { g.beginPath(); g.moveTo(bx, y); g.lineTo(bx + bw, y); g.stroke() }
      // Çift teknik çerçeve
      g.strokeStyle = 'rgba(235,246,255,0.84)'; g.lineWidth = 3.2
      g.strokeRect(bx + 24, by + 24, bw - 48, bh - 48)
      g.lineWidth = 1.4
      g.strokeRect(bx + 34, by + 34, bw - 68, bh - 68)

      // Sarkaç ön görünüş teknik çizimi
      const cx = 512, py = 740
      // Eksen çizgileri
      g.save(); g.strokeStyle = 'rgba(215,236,255,0.6)'; g.lineWidth = 1.8; g.setLineDash([18, 8, 4, 8])
      g.beginPath(); g.moveTo(cx, 210); g.lineTo(cx, 1010); g.stroke()
      g.beginPath(); g.moveTo(210, py); g.lineTo(814, py); g.stroke()
      g.restore()

      // Ray ve araba kesiti
      g.strokeStyle = '#eef6ff'; g.lineWidth = 3.2
      g.strokeRect(230, py + 72, 564, 24)
      g.strokeRect(cx - 115, py - 24, 230, 88)
      // Tekerlekler
      for (const wx of [cx - 72, cx + 72]) {
        g.beginPath(); g.arc(wx, py + 64, 18, 0, Math.PI * 2); g.stroke()
      }
      // Mafsal kadranı ve eğik sarkaç çubuğu
      g.beginPath(); g.arc(cx, py, 58, 0, Math.PI * 2); g.stroke()
      g.lineWidth = 1.6
      g.beginPath(); g.arc(cx, py, 148, -Math.PI * 0.72, -Math.PI * 0.28); g.stroke()

      const ang = 0.24
      const tx = cx + Math.sin(ang) * 410, ty = py - Math.cos(ang) * 410
      g.lineWidth = 7
      g.beginPath(); g.moveTo(cx, py); g.lineTo(tx, ty); g.stroke()
      g.lineWidth = 3.2
      g.beginPath(); g.arc(tx, ty, 22, 0, Math.PI * 2); g.stroke()
      g.beginPath(); g.arc(cx, py, 14, 0, Math.PI * 2); g.stroke()

      // Ölçü çizgileri
      g.strokeStyle = 'rgba(224,242,255,0.78)'; g.lineWidth = 1.8
      g.beginPath(); g.moveTo(cx + 150, py); g.lineTo(cx + 150, ty); g.stroke()
      g.beginPath(); g.moveTo(tx + 34, ty); g.lineTo(cx + 168, ty); g.stroke()
      g.fillStyle = '#edf6ff'; g.font = '600 28px monospace'; g.textAlign = 'center'
      g.fillText('2l', cx + 180, (py + ty) * 0.5)
      g.fillText('θ', cx + 44, py - 166)
      g.fillText('M', cx, py + 42)
      g.fillText('m', tx + 46, ty + 6)

      // Sağ alt başlık anteti
      const ax = bx + bw - 350, ay = by + bh - 160
      g.strokeStyle = 'rgba(235,246,255,0.82)'; g.lineWidth = 2.2
      g.strokeRect(ax, ay, 316, 126)
      g.beginPath(); g.moveTo(ax, ay + 54); g.lineTo(ax + 316, ay + 54); g.stroke()
      g.beginPath(); g.moveTo(ax + 158, ay + 54); g.lineTo(ax + 158, ay + 126); g.stroke()
      g.textAlign = 'left'; g.font = '600 24px monospace'
      g.fillText('TERS SARKAÇ', ax + 18, ay + 36)
      g.font = '20px monospace'
      g.fillText('ÖLÇEK 1:5', ax + 16, ay + 96)
      g.fillText('NO. 04-A', ax + 174, ay + 96)
    }, 977)

    return {
      potGeo, saucerGeo, potMat, barkMat, stemGeos, figLeafGeo, figLeafMat, figLeaves,
      seatGeo, bpFrame, bpMat: new THREE.MeshStandardMaterial({ map: bpTex, roughness: 0.62 }),
    }
  }, [])

  useEffect(() => {
    const mesh = figLeavesRef.current
    if (!mesh) return
    const o = new THREE.Object3D()
    assets.figLeaves.forEach((s, i) => {
      o.position.copy(s.pos)
      o.rotation.copy(s.rot)
      o.scale.setScalar(s.sc)
      o.updateMatrix()
      mesh.setMatrixAt(i, o.matrix)
    })
    mesh.instanceMatrix.needsUpdate = true
    mesh.computeBoundingSphere()
  }, [assets])

  return (
    <group>
      {/* Uzun salon bitkisi: kauçuk (Ficus elastica), yükseklik ~1.7 m */}
      <group position={[-2.35, -0.86, -0.45]}>
        <mesh geometry={assets.saucerGeo} material={m.terracotta} castShadow receiveShadow />
        <mesh geometry={assets.potGeo} material={assets.potMat} castShadow receiveShadow />
        <mesh material={m.soil} position={[0, 0.34, 0]} rotation={[-Math.PI / 2, 0, 0]} castShadow receiveShadow>
          <circleGeometry args={[0.146, 28]} />
        </mesh>
        {assets.stemGeos.map((sg, i) => (
          <mesh key={i} geometry={sg} material={assets.barkMat} castShadow receiveShadow />
        ))}
        <instancedMesh
          ref={figLeavesRef}
          args={[assets.figLeafGeo, assets.figLeafMat, assets.figLeaves.length]}
          castShadow
          receiveShadow
        />
      </group>

      {/* Ahşap atölye taburesi */}
      <group position={[2.25, -0.86, 0.35]}>
        <mesh geometry={assets.seatGeo} material={m.walnut} castShadow receiveShadow />
        {[0, 1, 2, 3].map((k) => (
          <group key={k} rotation={[0, (k * Math.PI) / 2 + Math.PI / 4, 0]}>
            <mesh material={m.walnutDark} position={[0.145, 0.275, 0]} rotation={[0, 0, 0.1086]} castShadow receiveShadow>
              <cylinderGeometry args={[0.015, 0.012, 0.553, 16]} />
            </mesh>
          </group>
        ))}
        <mesh material={m.walnutDark} position={[0, 0.19, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow receiveShadow>
          <torusGeometry args={[0.154, 0.01, 12, 40]} />
        </mesh>
      </group>

      {/* Çerçeveli sarkaç mavi kopya baskısı */}
      <group position={[2.5, 1.35, WALL_Z]}>
        <mesh geometry={assets.bpFrame} material={m.walnut} position={[0, 0, 0.003]} castShadow receiveShadow />
        <mesh material={assets.bpMat} position={[0, 0, 0.01]} castShadow receiveShadow>
          <boxGeometry args={[0.362, 0.512, 0.008]} />
        </mesh>
      </group>
    </group>
  )
}

/* -------------------------------------------------------------------------- */
/* ANA BİLEŞEN                                                                */
/* -------------------------------------------------------------------------- */

export function Props(p: { moon: boolean; onMoon: () => void; onSay: (text: string) => void }) {
  const m = useSharedMats()

  // Bileşen kaldırıldığında imleci sıfırla
  useEffect(() => () => { document.body.style.cursor = 'auto' }, [])

  return (
    <group>
      <Chalkboard m={m} onSay={p.onSay} />
      <WallShelves m={m} moon={p.moon} onMoon={p.onMoon} />
      <WallClock m={m} />
      <Oscilloscope m={m} />
      <BenchClutter m={m} />
      <RubberDuck onSay={p.onSay} />
      <FloorAndWallDecor m={m} />
    </group>
  )
}
