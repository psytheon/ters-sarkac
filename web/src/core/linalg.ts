export type Mat = number[][]
export interface Cx { re: number; im: number }

export const eye = (n: number): Mat => Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => +(i === j)))
export const mul = (a: Mat, b: Mat): Mat => a.map((r) => b[0].map((_, j) => r.reduce((s, v, k) => s + v * b[k][j], 0)))
export const add = (a: Mat, b: Mat, k = 1): Mat => a.map((r, i) => r.map((v, j) => v + k * b[i][j]))
export const scale = (a: Mat, k: number): Mat => a.map((r) => r.map((v) => v * k))
export const transpose = (a: Mat): Mat => a[0].map((_, j) => a.map((r) => r[j]))
export const trace = (a: Mat): number => a.reduce((s, r, i) => s + r[i], 0)

/** Kısmi pivotlu Gauss-Jordan ile ters matris ve determinant. */
export function inverse(a: Mat): { inv: Mat; det: number } {
  const n = a.length
  const m = a.map((r, i) => [...r, ...eye(n)[i]])
  let det = 1
  for (let c = 0; c < n; c++) {
    let p = c
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r
    if (Math.abs(m[p][c]) < 1e-14) throw new Error('Tekil matris')
    if (p !== c) { [m[p], m[c]] = [m[c], m[p]]; det = -det }
    const d = m[c][c]
    det *= d
    for (let j = 0; j < 2 * n; j++) m[c][j] /= d
    for (let r = 0; r < n; r++) {
      if (r === c) continue
      const f = m[r][c]
      if (f !== 0) for (let j = 0; j < 2 * n; j++) m[r][j] -= f * m[c][j]
    }
  }
  return { inv: m.map((r) => r.slice(n)), det }
}

export const cx = (re: number, im = 0): Cx => ({ re, im })
export const cmul = (a: Cx, b: Cx): Cx => cx(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re)
export const csub = (a: Cx, b: Cx): Cx => cx(a.re - b.re, a.im - b.im)
export const cdiv = (a: Cx, b: Cx): Cx => {
  const d = b.re * b.re + b.im * b.im
  return cx((a.re * b.re + a.im * b.im) / d, (a.im * b.re - a.re * b.im) / d)
}
export const cabs = (a: Cx): number => Math.hypot(a.re, a.im)

/** Horner; katsayılar azalan dereceli. */
export const polyval = (p: number[], s: Cx): Cx =>
  p.reduce<Cx>((acc, c) => { const t = cmul(acc, s); return cx(t.re + c, t.im) }, cx(0))

/** Baştaki (yüksek dereceli) sıfıra yakın katsayıları atar. */
export function trimPoly(p: number[]): number[] {
  const m = Math.max(...p.map(Math.abs), 1e-300)
  let i = 0
  while (i < p.length - 1 && Math.abs(p[i]) < 1e-10 * m) i++
  return p.slice(i)
}

/** Durand-Kerner ile polinom kökleri. */
export function roots(poly: number[]): Cx[] {
  let p = trimPoly(poly)
  const m = Math.max(...p.map(Math.abs))
  const out: Cx[] = []
  while (p.length > 1 && Math.abs(p[p.length - 1]) < 1e-10 * m) { out.push(cx(0)); p = p.slice(0, -1) }
  const n = p.length - 1
  if (n < 1) return out
  p = p.map((c) => c / p[0])
  const R = 1 + Math.max(...p.slice(1).map(Math.abs))
  const r0 = Math.min(R, Math.max(1, Math.abs(p[n]) ** (1 / n)))
  const z = Array.from({ length: n }, (_, k) => {
    const a = (2 * Math.PI * k) / n + 0.4
    return cx(r0 * Math.cos(a), r0 * Math.sin(a))
  })
  for (let it = 0; it < 800; it++) {
    let delta = 0
    for (let i = 0; i < n; i++) {
      let d = cx(1)
      for (let j = 0; j < n; j++) if (j !== i) d = cmul(d, csub(z[i], z[j]))
      const step = cdiv(polyval(p, z[i]), d)
      z[i] = csub(z[i], step)
      delta = Math.max(delta, cabs(step))
    }
    if (delta < 1e-12 * r0) break
  }
  for (const v of z) out.push(Math.abs(v.im) < 1e-7 * (1 + cabs(v)) ? cx(v.re) : v)
  return out.sort((a, b) => b.re - a.re || b.im - a.im)
}

/** Faddeev-LeVerrier: C(sI-A)^-1 B transfer fonksiyonu. C satır, B sütun vektörüdür. */
export function ss2tf(A: Mat, B: number[], C: number[]): { num: number[]; den: number[] } {
  const n = A.length
  const den = [1]
  const num: number[] = []
  let M = eye(n)
  for (let k = 1; k <= n; k++) {
    num.push(C.reduce((s, c, i) => s + c * M[i].reduce((t, v, j) => t + v * B[j], 0), 0))
    const AM = mul(A, M)
    const c = -trace(AM) / k
    den.push(c)
    M = add(AM, scale(eye(n), c))
  }
  return { num, den }
}

/** Sürekli zamanlı LQR: Hamilton matrisinin işaret fonksiyonu ile Riccati çözümü. */
export function lqr(A: Mat, B: number[], q: number[], r: number): { K: number[]; P: Mat } {
  const n = A.length
  const H: Mat = Array.from({ length: 2 * n }, (_, i) => Array.from({ length: 2 * n }, (_, j) => {
    if (i < n) return j < n ? A[i][j] : (-B[i] * B[j - n]) / r
    return j < n ? (i - n === j ? -q[j] : 0) : -A[j - n][i - n]
  }))
  let Z = H
  for (let it = 0; it < 100; it++) {
    const { inv, det } = inverse(Z)
    const c = Math.abs(det) ** (-1 / (2 * n))
    const next = scale(add(scale(Z, c), scale(inv, 1 / c)), 0.5)
    const diff = Math.max(...next.flatMap((row, i) => row.map((v, j) => Math.abs(v - Z[i][j]))))
    const size = Math.max(...next.flat().map(Math.abs))
    Z = next
    if (diff < 1e-12 * size) break
  }
  const I = eye(n)
  const top = Z.slice(0, n).map((row, i) => row.map((v, j) => v + (j < n ? I[i][j] : 0)))
  const bot = Z.slice(n).map((row, i) => row.map((v, j) => v + (j >= n ? I[i][j - n] : 0)))
  const L = [...top, ...bot].map((row) => row.slice(n))
  const Rhs = [...top, ...bot].map((row) => row.slice(0, n).map((v) => -v))
  const Lt = transpose(L)
  const P0 = mul(inverse(mul(Lt, L)).inv, mul(Lt, Rhs))
  const P = scale(add(P0, transpose(P0)), 0.5)
  return { P, K: P[0].map((_, j) => B.reduce((s, b, i) => s + b * P[i][j], 0) / r) }
}
