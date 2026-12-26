import type { Mat } from './linalg'

/** theta = 0 dik konum; pozitif açı +x yönüne devrilmedir. */
export interface Params {
  M: number // araba kütlesi [kg]
  m: number // sarkaç kütlesi [kg]
  l: number // mafsal - ağırlık merkezi uzaklığı [m]
  b: number // araba sürtünmesi [N s/m]
  c: number // mafsal sürtünmesi [N m s/rad]
  g: number
}
/** [x, x', theta, theta'] */
export type State = [number, number, number, number]

export const DEFAULT_PARAMS: Params = { M: 0.5, m: 0.2, l: 0.3, b: 0.1, c: 0.001, g: 9.81 }

/** Boyu 2l olan homojen çubuğun ağırlık merkezine göre ataleti. */
export const inertia = (p: Params) => (p.m * p.l * p.l) / 3

/** Doğrusal olmayan hareket denklemleri. Fd: sarkaç ucuna yatay bozucu kuvvet. */
export function derivatives(s: State, F: number, Fd: number, p: Params, locked = false): State {
  const [, v, th, w] = s
  const sn = Math.sin(th), cs = Math.cos(th)
  const ml = p.m * p.l
  const J = inertia(p) + ml * p.l
  const Mt = p.M + p.m
  const f1 = F + Fd - p.b * v + ml * w * w * sn
  const f2 = ml * p.g * sn - p.c * w + Fd * 2 * p.l * cs
  if (locked) return [0, 0, w, f2 / J] // araba ray sonuna dayalı, yalnız sarkaç hareket eder
  const D = Mt * J - ml * ml * cs * cs
  return [v, (J * f1 - ml * cs * f2) / D, w, (Mt * f2 - ml * cs * f1) / D]
}

export function rk4(s: State, F: number, Fd: number, p: Params, h: number, locked = false): State {
  const at = (k: State, a: number) => s.map((v, i) => v + a * k[i]) as State
  const k1 = derivatives(s, F, Fd, p, locked)
  const k2 = derivatives(at(k1, h / 2), F, Fd, p, locked)
  const k3 = derivatives(at(k2, h / 2), F, Fd, p, locked)
  const k4 = derivatives(at(k3, h), F, Fd, p, locked)
  return s.map((v, i) => v + (h / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i])) as State
}

/** Dik denge noktası etrafında doğrusallaştırılmış durum uzayı. */
export function linearize(p: Params): { A: Mat; B: number[] } {
  const ml = p.m * p.l
  const J = inertia(p) + ml * p.l
  const Mt = p.M + p.m
  const D = Mt * J - ml * ml
  return {
    A: [
      [0, 1, 0, 0],
      [0, (-J * p.b) / D, (-ml * ml * p.g) / D, (ml * p.c) / D],
      [0, 0, 0, 1],
      [0, (ml * p.b) / D, (Mt * ml * p.g) / D, (-Mt * p.c) / D],
    ],
    B: [0, J / D, 0, -ml / D],
  }
}

/** Sarkacın mafsala göre enerjisi; dik ve durağan konumda sıfırdır. */
export const energy = (s: State, p: Params) =>
  0.5 * (inertia(p) + p.m * p.l * p.l) * s[3] ** 2 + p.m * p.g * p.l * (Math.cos(s[2]) - 1)

export const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
