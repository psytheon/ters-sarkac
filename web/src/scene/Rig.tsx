import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { RoundedBox } from '@react-three/drei'
import * as THREE from 'three'
import { engine } from '../engine'
import { RAIL } from '../core/sim'
import { dial, ruler } from './textures'

export const RAIL_Y = 0.78
export const PIVOT_Y = 0.875
export const SWING_Z = 0.165
const END = RAIL + 0.17

function useMaterials() {
  return useMemo(() => ({
    enamel: new THREE.MeshPhysicalMaterial({ color: '#a51d35', roughness: 0.34, clearcoat: 1, clearcoatRoughness: 0.07 }),
    petrol: new THREE.MeshPhysicalMaterial({ color: '#124455', roughness: 0.42, clearcoat: 0.7, clearcoatRoughness: 0.16 }),
    brass: new THREE.MeshPhysicalMaterial({ color: '#d9a441', metalness: 1, roughness: 0.2, clearcoat: 0.3, clearcoatRoughness: 0.2 }),
    brassDull: new THREE.MeshStandardMaterial({ color: '#b98a3a', metalness: 1, roughness: 0.42 }),
    steel: new THREE.MeshStandardMaterial({ color: '#d5dcde', metalness: 1, roughness: 0.16 }),
    iron: new THREE.MeshStandardMaterial({ color: '#4a5355', metalness: 0.9, roughness: 0.48 }),
    rubber: new THREE.MeshStandardMaterial({ color: '#191b1c', roughness: 0.85 }),
  }), [])
}

const lathe = (pts: [number, number][], seg = 64) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg)

function Bolt({ m, p, r = 0.007 }: { m: THREE.Material; p: [number, number, number]; r?: number }) {
  return <mesh material={m} position={p} rotation={[Math.PI / 2, 0, 0]} castShadow><cylinderGeometry args={[r, r, 0.007, 6]} /></mesh>
}

/** Uç noktanın yörüngesini sönümlenen bir şerit olarak çizer. */
function Trail() {
  const N = 140
  const pts = useRef<[number, number][]>([])
  const version = useRef(-1)
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 6), 3))
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(N * 8), 4))
    const idx: number[] = []
    for (let i = 0; i < N - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2) }
    g.setIndex(idx)
    return g
  }, [])
  useFrame(() => {
    if (version.current !== engine.version) { pts.current = []; version.current = engine.version }
    const { state: s, p } = engine.sim
    if (engine.running) pts.current.push([s[0] + 2 * p.l * Math.sin(s[2]), PIVOT_Y + 2 * p.l * Math.cos(s[2])])
    const q = pts.current
    if (q.length > N) q.splice(0, q.length - N)
    const pos = geo.attributes.position as THREE.BufferAttribute, col = geo.attributes.color as THREE.BufferAttribute
    for (let i = 0; i < q.length; i++) {
      const a = q[Math.max(0, i - 1)], b = q[Math.min(q.length - 1, i + 1)]
      const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy)
      const k = i / N, w = L > 1e-6 ? (0.0065 * k) / L : 0
      pos.setXYZ(i * 2, q[i][0] - dy * w, q[i][1] + dx * w, SWING_Z - 0.012)
      pos.setXYZ(i * 2 + 1, q[i][0] + dy * w, q[i][1] - dx * w, SWING_Z - 0.012)
      const al = k * k * Math.min(1, L * 40)
      col.setXYZW(i * 2, 1, 0.72, 0.3, al); col.setXYZW(i * 2 + 1, 1, 0.72, 0.3, al)
    }
    geo.setDrawRange(0, Math.max(0, (q.length - 1) * 6))
    pos.needsUpdate = col.needsUpdate = true
  })
  return <mesh geometry={geo} frustumCulled={false}><meshBasicMaterial vertexColors transparent depthWrite={false} side={THREE.DoubleSide} toneMapped={false} /></mesh>
}

function ForceArrow() {
  const g = useRef<THREE.Group>(null), shaft = useRef<THREE.Mesh>(null), tip = useRef<THREE.Mesh>(null)
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#2f86d0', emissive: '#1f6fb0', emissiveIntensity: 0.7, roughness: 0.5 }), [])
  const shown = useRef(0)
  useFrame((_, dt) => {
    const { sim } = engine
    shown.current += (sim.u - shown.current) * Math.min(1, dt * 18)
    const L = Math.min(0.42, Math.abs(shown.current) * 0.04), d = Math.sign(shown.current) || 1
    if (!g.current || !shaft.current || !tip.current) return
    g.current.visible = L > 0.012
    g.current.position.set(sim.state[0] + d * 0.15, RAIL_Y + 0.045, 0.1)
    g.current.scale.x = d
    shaft.current.scale.y = L; shaft.current.position.x = L / 2
    tip.current.position.x = L + 0.02
  })
  return (
    <group ref={g}>
      <mesh ref={shaft} material={mat} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.007, 0.007, 1, 16]} /></mesh>
      <mesh ref={tip} material={mat} rotation={[0, 0, -Math.PI / 2]}><coneGeometry args={[0.02, 0.045, 24]} /></mesh>
    </group>
  )
}

export function Rig() {
  const m = useMaterials()
  const cart = useRef<THREE.Group>(null), pend = useRef<THREE.Group>(null), rod = useRef<THREE.Group>(null)
  const wheels = useRef<THREE.Group[]>([]), pulley = useRef<THREE.Group>(null), idler = useRef<THREE.Group>(null)
  const rulerTex = useMemo(() => ruler(RAIL), [])
  const dialMat = useMemo(() => new THREE.MeshStandardMaterial({ map: dial(), roughness: 0.5 }), [])
  const geo = useMemo(() => {
    const body = new THREE.Shape()
    const w = 0.135, h = 0.05
    body.moveTo(-w, -h); body.lineTo(w, -h); body.quadraticCurveTo(w + 0.012, -h, w + 0.012, -h + 0.014)
    body.lineTo(w + 0.004, 0.012); body.quadraticCurveTo(w, 0.034, w - 0.03, 0.036)
    body.lineTo(0.078, 0.038); body.quadraticCurveTo(0.055, 0.04, 0.05, 0.075)
    body.absarc(0, 0.095, 0.05, 0, Math.PI, false)
    body.quadraticCurveTo(-0.055, 0.04, -0.078, 0.038); body.lineTo(-w + 0.03, 0.036)
    body.quadraticCurveTo(-w, 0.034, -w - 0.004, 0.012); body.lineTo(-w - 0.012, -h + 0.014)
    body.quadraticCurveTo(-w - 0.012, -h, -w, -h)
    const foot = new THREE.Shape()
    foot.moveTo(-0.13, 0); foot.lineTo(0.13, 0); foot.lineTo(0.125, 0.025)
    foot.quadraticCurveTo(0.035, 0.05, 0.032, 0.2); foot.lineTo(0.032, 0.56)
    foot.quadraticCurveTo(0.036, 0.66, 0.085, 0.7); foot.lineTo(-0.085, 0.7)
    foot.quadraticCurveTo(-0.036, 0.66, -0.032, 0.56); foot.lineTo(-0.032, 0.2)
    foot.quadraticCurveTo(-0.035, 0.05, -0.125, 0.025); foot.closePath()
    const ex = (s: THREE.Shape, depth: number, b: number) => {
      const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelSegments: 5, curveSegments: 28 })
      g.translate(0, 0, -depth / 2)
      return g
    }
    return {
      body: ex(body, 0.13, 0.006), foot: ex(foot, 0.075, 0.006),
      wheel: lathe([[0, -0.012], [0.022, -0.012], [0.024, -0.01], [0.024, -0.005], [0.018, 0], [0.024, 0.005], [0.024, 0.01], [0.022, 0.012], [0, 0.012]], 40),
      hub: lathe([[0, 0], [0.034, 0], [0.037, 0.003], [0.037, 0.012], [0.03, 0.018], [0.02, 0.02], [0.018, 0.03], [0.012, 0.034], [0, 0.035]]),
      cap: lathe([[0, 0.016], [0.007, 0.015], [0.013, 0.01], [0.0145, 0.003], [0.0145, -0.012], [0.0125, -0.015], [0, -0.015]]),
      pulley: lathe([[0, -0.016], [0.04, -0.016], [0.04, -0.012], [0.034, -0.01], [0.034, 0.01], [0.04, 0.012], [0.04, 0.016], [0, 0.016]]),
    }
  }, [])

  useFrame(() => {
    const { state: s, p } = engine.sim
    if (cart.current) cart.current.position.x = s[0]
    if (pend.current) pend.current.rotation.z = -s[2]
    if (rod.current) {
      rod.current.children[0].scale.y = 2 * p.l - 0.02
      rod.current.children[0].position.y = p.l
      rod.current.children[1].position.y = 2 * p.l - 0.016
      rod.current.children[2].position.y = p.l
      const r = Math.sqrt(p.m / 0.2)
      rod.current.children[0].scale.x = rod.current.children[0].scale.z = r
    }
    for (const w of wheels.current) if (w) w.rotation.z = -s[0] / 0.022
    if (pulley.current) pulley.current.rotation.z = -s[0] / 0.034
    if (idler.current) idler.current.rotation.z = -s[0] / 0.034
  })

  return (
    <group>
      {[-0.98, 0.98].map((x) => (
        <group key={x} position={[x, 0, -0.02]}>
          <mesh geometry={geo.foot} material={m.petrol} castShadow receiveShadow />
          <Bolt m={m.brass} p={[-0.095, 0.034, 0.03]} /><Bolt m={m.brass} p={[0.095, 0.034, 0.03]} />
          <mesh material={m.brassDull} position={[0, 0.36, 0.046]}><boxGeometry args={[0.044, 0.09, 0.004]} /></mesh>
          <Bolt m={m.steel} p={[0, 0.39, 0.05]} r={0.004} /><Bolt m={m.steel} p={[0, 0.33, 0.05]} r={0.004} />
        </group>
      ))}
      <RoundedBox args={[END * 2, 0.034, 0.1]} radius={0.006} position={[0, RAIL_Y - 0.062, -0.01]} castShadow receiveShadow material={m.iron} />
      <mesh position={[0, RAIL_Y - 0.062, 0.0415]} receiveShadow>
        <planeGeometry args={[RAIL * 2.018, 0.03]} />
        <meshStandardMaterial map={rulerTex} metalness={0.45} roughness={0.42} />
      </mesh>
      {[-0.045, 0.03].map((z) => (
        <mesh key={z} material={m.steel} position={[0, RAIL_Y - 0.026, z]} rotation={[0, 0, Math.PI / 2]} castShadow receiveShadow>
          <cylinderGeometry args={[0.0105, 0.0105, END * 2 - 0.02, 28]} />
        </mesh>
      ))}
      {[-1, 1].map((d) => (
        <group key={d} position={[d * (END - 0.012), RAIL_Y - 0.01, -0.008]}>
          <RoundedBox args={[0.03, 0.085, 0.125]} radius={0.007} castShadow material={m.petrol} />
          <mesh material={m.rubber} position={[-d * 0.021, 0.006, 0]} rotation={[0, 0, Math.PI / 2]} castShadow><cylinderGeometry args={[0.016, 0.019, 0.016, 28]} /></mesh>
          <Bolt m={m.brass} p={[0, 0.022, 0.065]} r={0.006} /><Bolt m={m.brass} p={[0, -0.022, 0.065]} r={0.006} />
        </group>
      ))}
      {/* Motor, kasnak ve kayış */}
      <group position={[-(END + 0.065), RAIL_Y - 0.008, -0.09]}>
        <group ref={pulley}>
          <mesh geometry={geo.pulley} material={m.brass} rotation={[Math.PI / 2, 0, 0]} castShadow />
          {[0, 1, 2].map((i) => <Bolt key={i} m={m.steel} p={[0.02 * Math.cos(i * 2.09), 0.02 * Math.sin(i * 2.09), 0.017]} r={0.004} />)}
        </group>
        <mesh material={m.petrol} position={[0, 0, -0.1]} rotation={[Math.PI / 2, 0, 0]} castShadow><cylinderGeometry args={[0.062, 0.062, 0.15, 48]} /></mesh>
        {[-0.05, -0.085, -0.12, -0.155].map((z) => <mesh key={z} material={m.iron} position={[0, 0, z]} castShadow><torusGeometry args={[0.062, 0.004, 10, 48]} /></mesh>)}
        <mesh material={m.iron} position={[0.03, -0.055, -0.1]} castShadow><boxGeometry args={[0.15, 0.02, 0.12]} /></mesh>
      </group>
      <group position={[END + 0.065, RAIL_Y - 0.008, -0.09]}>
        <group ref={idler}>
          <mesh geometry={geo.pulley} material={m.brass} rotation={[Math.PI / 2, 0, 0]} castShadow />
          {[0, 1, 2].map((i) => <Bolt key={i} m={m.steel} p={[0.02 * Math.cos(i * 2.09), 0.02 * Math.sin(i * 2.09), 0.017]} r={0.004} />)}
        </group>
        <mesh material={m.iron} position={[-0.03, -0.045, -0.035]} castShadow><boxGeometry args={[0.13, 0.026, 0.03]} /></mesh>
      </group>
      {[-1, 1].map((d) => (
        <mesh key={d} material={m.rubber} position={[0, RAIL_Y - 0.008 + d * 0.0345, -0.09]} castShadow><boxGeometry args={[(END + 0.065) * 2, 0.0035, 0.016]} /></mesh>
      ))}

      <group ref={cart}>
        <group position={[0, RAIL_Y, 0]}>
          <mesh geometry={geo.body} material={m.enamel} position={[0, 0.038, -0.008]} castShadow receiveShadow />
          {[-0.092, 0.092].map((x, i) => [-0.045, 0.03].map((z, j) => (
            <group key={x + '_' + z} position={[x, 0.0, z]} ref={(q) => { if (q) wheels.current[i * 2 + j] = q }}>
              <mesh geometry={geo.wheel} material={m.steel} rotation={[Math.PI / 2, 0, 0]} castShadow />
            </group>
          )))}
          {[-0.115, 0.115].map((x) => <Bolt key={x} m={m.brass} p={[x, 0.02, 0.068]} />)}
          <mesh material={m.iron} position={[0, 0.012, -0.08]} castShadow><boxGeometry args={[0.07, 0.03, 0.03]} /></mesh>
        </group>
        {/* Kadran */}
        <group position={[0, PIVOT_Y, 0.0]}>
          <mesh material={m.brass} position={[0, 0, 0.078]} rotation={[Math.PI / 2, 0, 0]} castShadow><cylinderGeometry args={[0.079, 0.079, 0.012, 96]} /></mesh>
          <mesh material={dialMat} position={[0, 0, 0.0846]} receiveShadow><circleGeometry args={[0.073, 96]} /></mesh>
          <mesh material={m.steel} position={[0, 0, 0.12]} rotation={[Math.PI / 2, 0, 0]} castShadow><cylinderGeometry args={[0.011, 0.011, 0.08, 32]} /></mesh>
        </group>
        <group ref={pend} position={[0, PIVOT_Y, SWING_Z]}>
          <mesh geometry={geo.hub} material={m.brass} rotation={[Math.PI / 2, 0, 0]} position={[0, 0, -0.012]} castShadow />
          <group ref={rod}>
            <mesh material={m.brass} castShadow receiveShadow><cylinderGeometry args={[0.0105, 0.0105, 1, 40]} /></mesh>
            <mesh geometry={geo.cap} material={m.steel} castShadow />
            <mesh material={m.enamel} castShadow><cylinderGeometry args={[0.0165, 0.0165, 0.018, 40]} /></mesh>
          </group>
        </group>
      </group>
      <ForceArrow />
      <Trail />
    </group>
  )
}
