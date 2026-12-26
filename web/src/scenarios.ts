import { DEFAULT_CONFIG as C, type Config } from './core/sim'

export interface Scenario { id: string; name: string; note: string; cfg: Partial<Config>; th0: number }
export const SCENARIOS: Scenario[] = [
  { id: 'lqr', name: 'LQR ile denge', note: 'Sarkaç 10° eğik başlar. LQR açıyı ve araba konumunu birlikte sıfıra getirir.', cfg: { mode: 'lqr' }, th0: 10 },
  { id: 'pid', name: 'PID ile denge', note: 'İç döngü açıyı, dış döngü araba konumunu düzeltir. LQR ile aynı başlangıçtan karşılaştırın.', cfg: { mode: 'pid' }, th0: 10 },
  { id: 'surukleme', name: 'Yalnız açı PID', note: 'Konum döngüsü kapalıdır. Sarkaç dik kalır, ancak araba merkeze dönmez ve kaydığı yerde durur.', cfg: { mode: 'pid', pid: { ...C.pid, kpx: 0, kdx: 0 } }, th0: 5 },
  { id: 'kaldirma', name: 'Aşağıdan kaldırma', note: 'Sarkaç asılı başlar. Enerji denetimi onu yükseltir, dik konuma yaklaşınca LQR yakalar.', cfg: { mode: 'swing' }, th0: 180 },
  { id: 'gurultu', name: 'Gürültülü sensör', note: 'Ölçümlere gürültü eklenir, hızlar alçak geçiren filtreyle kestirilir. Spektrumu Analiz sekmesinde görün.', cfg: { mode: 'lqr', sensor: { ...C.sensor, enabled: true } }, th0: 10 },
  { id: 'kontrolsuz', name: 'Kontrolsüz', note: 'Kuvvet uygulanmaz. Dik denge kararsız olduğu için küçük bir eğim devrilmeye yeter.', cfg: { mode: 'none' }, th0: 2 },
]
export type LightId = 'aksam' | 'sabah' | 'gece'
export type CamId = 'genel' | 'on' | 'mafsal' | 'takip' | 'alcak'
export const CAMS: { id: CamId; name: string }[] = [
  { id: 'genel', name: 'Genel' }, { id: 'on', name: 'Karşıdan' }, { id: 'mafsal', name: 'Mafsal' },
  { id: 'takip', name: 'Takip' }, { id: 'alcak', name: 'Alçak açı' },
]
export interface LightSetup {
  name: string; sun: string; sunI: number; az: number; el: number
  sky: string; ground: string; hemi: number; env: number; lamp: number; rim: string; rimI: number; exposure: number
}
/** az: pencerenin yatay açısı, el: güneşin yüksekliği (derece). */
export const LIGHTS: Record<LightId, LightSetup> = {
  aksam: { name: 'Akşamüstü', sun: '#ffc489', sunI: 5.6, az: -36, el: 25, sky: '#5fa3b5', ground: '#5b4a78', hemi: 1.15, env: 0.55, lamp: 0, rim: '#7fc4d6', rimI: 1.4, exposure: 1 },
  sabah: { name: 'Sabah', sun: '#fff0d6', sunI: 4.2, az: 34, el: 42, sky: '#cfe4ea', ground: '#7a6a58', hemi: 1.25, env: 0.85, lamp: 0, rim: '#dcecf2', rimI: 0.8, exposure: 1 },
  gece: { name: 'Gece', sun: '#7ea2e0', sunI: 0.9, az: -46, el: 34, sky: '#2b4a63', ground: '#2c2350', hemi: 0.7, env: 0.26, lamp: 40, rim: '#5f8fd8', rimI: 2.2, exposure: 1.1 },
}
