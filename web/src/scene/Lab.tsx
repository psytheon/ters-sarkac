import { type ReactNode, Suspense, useEffect, useMemo, useRef } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Environment, Lightformer, OrbitControls, PerformanceMonitor } from '@react-three/drei'
import * as THREE from 'three'
import type { OrbitControls as Controls } from 'three-stdlib'
import { engine } from '../engine'
import { LIGHTS, type CamId, type LightId } from '../scenarios'
import { PIVOT_Y, Rig } from './Rig'
import { plaster, wood } from './textures'

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
const TARGET = V(0, 0.72, 0)

/** Kameraya görünmeyen, yalnız gölge düşüren pencere kasası. */
function useWindow() {
  return useMemo(() => {
    const s = new THREE.Shape()
    s.moveTo(-6, -6); s.lineTo(6, -6); s.lineTo(6, 6); s.lineTo(-6, 6); s.closePath()
    const cols = 4, rows = 3, pw = 0.86, ph = 0.74, gap = 0.075
    const W = cols * pw + (cols - 1) * gap, Hh = rows * ph + (rows - 1) * gap
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      const x = -W / 2 + i * (pw + gap), y = -Hh / 2 + j * (ph + gap) + 0.12
      const h = new THREE.Path()
      h.moveTo(x, y); h.lineTo(x, y + ph); h.lineTo(x + pw, y + ph); h.lineTo(x + pw, y); h.closePath()
      s.holes.push(h)
    }
    return new THREE.ShapeGeometry(s)
  }, [])
}

function Lighting({ onLamp, id, az, el, power }: { onLamp: () => void; id: LightId; az: number; el: number; power: number }) {
  const sun = useRef<THREE.DirectionalLight>(null), hemi = useRef<THREE.HemisphereLight>(null)
  const rim = useRef<THREE.DirectionalLight>(null), lamp = useRef<THREE.SpotLight>(null)
  const frame = useRef<THREE.Mesh>(null), bulb = useRef<THREE.MeshBasicMaterial>(null)
  const windowGeo = useWindow()
  const { scene, gl } = useThree()
  const cur = useRef({ az, el, sunI: LIGHTS[id].sunI, hemi: LIGHTS[id].hemi, env: LIGHTS[id].env, lamp: LIGHTS[id].lamp, rimI: LIGHTS[id].rimI, exposure: LIGHTS[id].exposure })
  const target = useMemo(() => { const o = new THREE.Object3D(); o.position.copy(TARGET); return o }, [])
  const lampTarget = useMemo(() => { const o = new THREE.Object3D(); o.position.set(0, 0.5, 0); return o }, [])
  const tmp = useMemo(() => new THREE.Color(), [])
  useFrame((_, dt) => {
    const L = LIGHTS[id], c = cur.current, k = 1 - Math.exp(-dt * 4)
    const go = (key: keyof typeof c, v: number) => { c[key] += (v - c[key]) * k }
    go('az', az); go('el', el); go('sunI', L.sunI * power); go('hemi', L.hemi); go('env', L.env)
    go('lamp', L.lamp * power); go('rimI', L.rimI); go('exposure', L.exposure)
    const a = (c.az * Math.PI) / 180, e = (c.el * Math.PI) / 180
    const dir = V(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e))
    if (sun.current && frame.current) {
      sun.current.position.copy(TARGET).addScaledVector(dir, 6)
      sun.current.intensity = c.sunI
      sun.current.color.lerp(tmp.set(L.sun), k)
      frame.current.position.copy(TARGET).addScaledVector(dir, 4.6)
      frame.current.lookAt(TARGET)
    }
    if (hemi.current) { hemi.current.intensity = c.hemi; hemi.current.color.lerp(tmp.set(L.sky), k); hemi.current.groundColor.lerp(tmp.set(L.ground), k) }
    if (rim.current) { rim.current.intensity = c.rimI; rim.current.color.lerp(tmp.set(L.rim), k) }
    if (lamp.current) { lamp.current.intensity = c.lamp; lamp.current.visible = c.lamp > 0.2 } // sönükken gölge haritası da çizilmez
    bulb.current?.color.set('#ffd9a0').multiplyScalar(0.12 + c.lamp / 12)
    scene.environmentIntensity = c.env
    gl.toneMappingExposure = c.exposure
  })
  return (
    <>
      <primitive object={target} /><primitive object={lampTarget} />
      <directionalLight ref={sun} target={target} castShadow shadow-mapSize={[3072, 3072]} shadow-bias={-0.0002} shadow-normalBias={0.012} shadow-radius={3.5}>
        <orthographicCamera attach="shadow-camera" args={[-3.4, 3.4, 2.6, -2.6, 0.2, 12]} />
      </directionalLight>
      <mesh ref={frame} geometry={windowGeo} castShadow>
        <meshBasicMaterial colorWrite={false} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      <hemisphereLight ref={hemi} />
      <directionalLight ref={rim} position={[2.6, 2.6, -1.0]} />
      <spotLight ref={lamp} target={lampTarget} position={[0, 2.3, 0.35]} angle={0.72} penumbra={0.75} decay={2} color="#ffbe78" castShadow shadow-mapSize={[1024, 1024]} shadow-bias={-0.0004} shadow-normalBias={0.01} shadow-radius={5} />
      <group position={[0, 2.36, 0.35]} onClick={(e) => { e.stopPropagation(); if (e.delta < 5) onLamp() }} onPointerOver={() => { document.body.style.cursor = 'pointer' }} onPointerOut={() => { document.body.style.cursor = '' }}>
        <mesh><cylinderGeometry args={[0.05, 0.27, 0.17, 64, 1, true]} /><meshPhysicalMaterial color="#0d4248" side={THREE.DoubleSide} clearcoat={1} roughness={0.35} /></mesh>
        <mesh position={[0, -0.05, 0]}><sphereGeometry args={[0.055, 32, 24]} /><meshBasicMaterial ref={bulb} /></mesh>
        <mesh position={[0, 0.6, 0]}><cylinderGeometry args={[0.005, 0.005, 1.1, 10]} /><meshStandardMaterial color="#b98a3a" metalness={1} roughness={0.4} /></mesh>
      </group>
      {/* Duvardaki ışık anahtarı: lamba kadraj dışında kaldığı için aynı işi görür. */}
      <group position={[1.42, 0.39, -0.945]} onClick={(e) => { e.stopPropagation(); if (e.delta < 5) onLamp() }} onPointerOver={() => { document.body.style.cursor = 'pointer' }} onPointerOut={() => { document.body.style.cursor = '' }}>
        <mesh receiveShadow><boxGeometry args={[0.1, 0.15, 0.012]} /><meshStandardMaterial color="#d9a441" metalness={0.75} roughness={0.35} /></mesh>
        <mesh position={[0, 0, 0.008]}><boxGeometry args={[0.03, 0.06, 0.006]} /><meshStandardMaterial color="#1b1722" roughness={0.6} /></mesh>
        <mesh position={[0, id === 'gece' ? 0.012 : -0.012, 0.018]} rotation-x={id === 'gece' ? -0.6 : 0.6} castShadow><boxGeometry args={[0.018, 0.026, 0.034]} /><meshStandardMaterial color="#f1e7d2" roughness={0.4} /></mesh>
      </group>
      <Environment resolution={256} frames={1}>
        <color attach="background" args={['#1c2740']} />
        <Lightformer form="rect" intensity={5} color="#ffd2a0" position={[-4, 2.5, 4]} scale={[2.6, 3.4, 1]} target={[0, 0, 0]} />
        <Lightformer form="rect" intensity={2.2} color="#a8d4e0" position={[4.5, 2, 1.5]} scale={[1.2, 4, 1]} target={[0, 0, 0]} />
        <Lightformer form="rect" intensity={1.6} color="#e8f2f2" position={[0, 5, 0]} rotation-x={Math.PI / 2} scale={[7, 1.4, 1]} />
        <Lightformer form="rect" intensity={0.7} color="#8a4b2c" position={[0, -3, 1]} rotation-x={-Math.PI / 2} scale={[8, 4, 1]} />
      </Environment>
    </>
  )
}

function Room() {
  const t = useMemo(() => {
    const walnut = wood('#573f34', '#22140e'); walnut.repeat.set(1, 1)
    const floor = wood('#46372f', '#1a110c', 6); floor.repeat.set(2, 2.4)
    const wains = wood('#1d4453', '#0c2632', 1); wains.repeat.set(1.4, 0.4)
    const bump = plaster(); bump.repeat.set(3, 1.6)
    return { walnut, floor, wains, bump }
  }, [])
  return (
    <group>
      <mesh position={[0, 1.4, -0.95]} receiveShadow>
        <planeGeometry args={[14, 5.4]} />
        <meshStandardMaterial color="#a9bab4" bumpMap={t.bump} bumpScale={1.6} roughness={0.92} />
      </mesh>
      <mesh position={[0, -0.35, -0.93]} receiveShadow castShadow><boxGeometry args={[14, 1.05, 0.03]} /><meshStandardMaterial map={t.wains} roughness={0.55} /></mesh>
      <mesh position={[0, 0.19, -0.915]} receiveShadow castShadow><boxGeometry args={[14, 0.045, 0.06]} /><meshStandardMaterial color="#1a4150" roughness={0.4} /></mesh>
      <mesh position={[0, -0.86, 1.5]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow><planeGeometry args={[14, 6]} /><meshStandardMaterial map={t.floor} roughness={0.5} /></mesh>
      <mesh position={[0, -0.035, 0]} castShadow receiveShadow><boxGeometry args={[3.5, 0.07, 0.95]} /><meshStandardMaterial map={t.walnut} roughness={0.38} /></mesh>
      <mesh position={[0, -0.13, 0]} castShadow receiveShadow><boxGeometry args={[3.3, 0.12, 0.8]} /><meshStandardMaterial map={t.walnut} color="#b59a88" roughness={0.6} /></mesh>
      {[-1.52, 1.52].map((x) => [-0.32, 0.32].map((z) => (
        <mesh key={`${x}${z}`} position={[x, -0.52, z]} castShadow receiveShadow><boxGeometry args={[0.1, 0.68, 0.1]} /><meshStandardMaterial map={t.walnut} color="#a58a78" roughness={0.6} /></mesh>
      )))}
    </group>
  )
}

const SHOTS: Record<CamId, { pos: THREE.Vector3; tgt: THREE.Vector3 }> = {
  genel: { pos: V(0.95, 1.2, 3.3), tgt: V(0, 0.72, 0) },
  on: { pos: V(0, 0.86, 3.6), tgt: V(0, 0.76, 0) },
  mafsal: { pos: V(0.42, 1.06, 0.98), tgt: V(0, 0.94, 0.1) },
  takip: { pos: V(-0.75, 1.3, 1.75), tgt: V(0, 0.98, 0.1) },
  alcak: { pos: V(-1.5, 0.22, 2.3), tgt: V(0, 0.92, 0) },
}

function CameraRig({ cam, nonce }: { cam: CamId; nonce: number }) {
  const ctl = useRef<Controls>(null)
  const { camera, size } = useThree()
  const move = useRef(1)
  const lastX = useRef(0)
  useEffect(() => { move.current = 0 }, [cam, nonce, size.width, size.height])
  useFrame((_, dt) => {
    const c = ctl.current
    if (!c) return
    const x = engine.sim.state[0], tall = size.width < size.height, follow = tall || cam === 'mafsal' || cam === 'takip'
    const fov = tall ? 46 : 32
    if ((camera as THREE.PerspectiveCamera).fov !== fov) { (camera as THREE.PerspectiveCamera).fov = fov; camera.updateProjectionMatrix() }
    if (move.current < 1) {
      move.current = Math.min(1, move.current + dt / 1.6)
      const k = 1 - Math.exp(-dt * 5)
      const s = SHOTS[cam], off = V(follow ? x : 0, 0, 0)
      const fit = tall ? (cam === 'mafsal' ? 1.35 : cam === 'takip' ? 1.5 : 1) : follow ? 1 : Math.max(1, 1.88 / (size.width / size.height))
      const pos = s.tgt.clone().add(s.pos.clone().sub(s.tgt).multiplyScalar(fit)).add(off)
      const done = move.current >= 1
      camera.position.lerp(pos, done ? 1 : k); c.target.lerp(s.tgt.clone().add(off), done ? 1 : k)
    } else if (follow) {
      const d = x - lastX.current
      camera.position.x += d; c.target.x += d
    }
    lastX.current = x
    c.update()
  })
  return <OrbitControls ref={ctl} enablePan={false} minDistance={0.7} maxDistance={7} minPolarAngle={0.35} maxPolarAngle={1.72} minAzimuthAngle={-1.35} maxAzimuthAngle={1.35} onStart={() => { move.current = 1 }} />
}

function Loop() {
  const n = useRef(0)
  useFrame(({ gl }) => {
    engine.ready = true
    // Gölge haritası iki karede bir yenilenir; gözle ayırt edilmez, yükü yarıya iner.
    gl.shadowMap.autoUpdate = false
    if (n.current++ % 2 === 0) gl.shadowMap.needsUpdate = true
  })
  return null
}

/** Yavaş ekran kartlarında çözünürlüğü kademeli düşürür. */
function Adaptive() {
  const setDpr = useThree((s) => s.setDpr)
  const top = Math.min(devicePixelRatio, 1.75)
  return <PerformanceMonitor flipflops={4} bounds={() => [38, 56]} factor={0.75} onChange={({ factor }) => setDpr(Math.round((0.6 + (top - 0.6) * factor) * 20) / 20)} />
}

export default function Lab(p: { light: LightId; az: number; el: number; power: number; onLamp: () => void; children?: ReactNode; active: boolean; cam: CamId; nonce: number }) {
  return (
    <Canvas frameloop={p.active ? 'always' : 'demand'} shadows="percentage" dpr={[1, 1.75]} camera={{ fov: 32, position: [2.4, 1.7, 4.6], near: 0.05, far: 40 }}
      gl={{ antialias: true, toneMapping: THREE.NeutralToneMapping, preserveDrawingBuffer: true }}
      fallback={<p className="nogl">Bu tarayıcıda WebGL kapalı. Grafikler ve analiz yine çalışır.</p>}
      aria-label={`Ters sarkaç düzeneğinin üç boyutlu görünümü, mafsal yüksekliği ${PIVOT_Y} m`}>
      <color attach="background" args={['#0b2224']} />
      <Suspense fallback={null}>
        <Loop />
        {p.active && <Adaptive />}
        <Lighting onLamp={p.onLamp} id={p.light} az={p.az} el={p.el} power={p.power} />
        <Room />
        <Rig />
        {p.children}
        <CameraRig cam={p.cam} nonce={p.nonce} />
      </Suspense>
    </Canvas>
  )
}
