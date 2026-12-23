import { Suspense, useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Environment, Html, Lightformer, OrbitControls, RoundedBox } from '@react-three/drei';
import * as THREE from 'three';
import Robot3D, { RobotState } from './Robot3D';

// ============================================================
//  Le bureau Weboost en 3D
//  Accueil (Noa) · salle de réunion des clients · bureaux d'Ezra et de Max · coin café ·
//  salle des agents déconnectés (clients inactifs).
//  Les robots se déplacent par des chemins prévus (portes, couloir) et reviennent à leur place.
// ============================================================

export interface OfficeAgent {
  id: number;
  name: string;
  type: 'secretary' | 'client' | 'accounting' | 'marketing';
  color: string;
  pending_count: number;
  enabled: boolean;
  sites_down?: number;
}

export interface OfficeControls {
  zoom: (factor: number) => void;
  reset: () => void;
}

interface Props {
  agents: OfficeAgent[];
  selectedId?: number;
  speakingId?: number | null;
  running: boolean;
  speech?: string;
  onSelect: (id: number) => void;
  controlsRef?: React.MutableRefObject<OfficeControls | null>;
}

type P2 = { x: number; z: number };

interface Actor {
  id: number;
  x: number;
  z: number;
  yaw: number;
  home: P2;
  homeYaw: number;
  path: P2[];
  back: P2[];
  wait: number;
  atHome: boolean;
  plan: (() => P2[]) | null;
  state: React.MutableRefObject<RobotState>;
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const SPEED = 1.7; // m/s

// ---------- plan du bureau ----------
const TABLE = { x: -9, z: -4.5, w: 8.4, d: 2.6 };
const BACK_Z = TABLE.z - 1.85;
const FRONT_Z = TABLE.z + 1.85;
const cafeSpot = (): P2 => ({ x: rand(8, 15), z: rand(5.9, 6.6) });
const toCafe: P2[] = [{ x: 5.2, z: 7 }, { x: 7.5, z: 7 }];

function clientSeats(n: number) {
  const top = Math.ceil(n / 2);
  const row = (k: number, z: number, back: boolean) => {
    const gap = k > 1 ? Math.min(2.3, 7.6 / (k - 1)) : 0;
    return Array.from({ length: k }, (_, i) => ({ x: TABLE.x + (i - (k - 1) / 2) * gap, z, back }));
  };
  return [...row(top, BACK_Z, true), ...row(n - top, FRONT_Z, false)];
}

function prisonSpots(n: number): P2[] {
  return Array.from({ length: n }, (_, i) => ({ x: -14.6 + (i % 3) * 2, z: 5 + Math.floor(i / 3) * 1.7 }));
}

function planFor(a: OfficeAgent, seat?: { x: number; z: number; back: boolean }): { home: P2; plan: () => P2[] } {
  if (a.type === 'secretary') {
    const home = { x: 0, z: 5.1 };
    return {
      home,
      plan: () => Math.random() < 0.25
        ? [{ x: 3.4, z: 5 }, ...toCafe, cafeSpot()]
        : [{ x: rand(-3, 3), z: rand(4.3, 5.3) }],
    };
  }
  if (a.type === 'accounting') {
    const home = { x: 11, z: -8.1 };
    return {
      home,
      plan: () => Math.random() < 0.3
        ? [{ x: 13.4, z: -8.1 }, { x: 13.4, z: -4.5 }, { x: 6.8, z: -4.5 }, { x: 5.2, z: -4.5 }, ...toCafe, cafeSpot()]
        : [{ x: 13.4, z: -8.1 }, { x: 13.4, z: -5.4 }, { x: rand(7.5, 15.5), z: rand(-5.4, -4) }],
    };
  }
  if (a.type === 'marketing') {
    const home = { x: 11, z: -1.1 };
    return {
      home,
      plan: () => Math.random() < 0.3
        ? [{ x: 13.4, z: -1.1 }, { x: 13.4, z: 2.5 }, { x: 6.8, z: 2.5 }, { x: 5.2, z: 2.5 }, ...toCafe, cafeSpot()]
        : [{ x: 13.4, z: -1.1 }, { x: 13.4, z: 1.4 }, { x: rand(7.5, 15.5), z: rand(1.2, 2.8) }],
    };
  }
  const s = seat!;
  const aisleZ = s.back ? -7.7 : -1.2;
  return {
    home: { x: s.x, z: s.z },
    plan: () => {
      const r = Math.random();
      if (r < 0.18) {
        return [{ x: s.x, z: aisleZ }, { x: -3.6, z: aisleZ }, { x: -3.6, z: -0.2 }, { x: -1, z: -0.2 }, { x: 2, z: 2.5 }, ...toCafe, cafeSpot()];
      }
      if (r < 0.35) return [{ x: s.x, z: aisleZ }, { x: -15.6, z: aisleZ }, { x: -15.6, z: rand(-9, -0.6) }];
      return [{ x: s.x, z: aisleZ }, { x: rand(-15, -4), z: s.back ? rand(-8.6, -7.8) : rand(-1.6, -0.6) }];
    },
  };
}

// ---------- mobilier ----------
const glassMat = new THREE.MeshPhysicalMaterial({ color: '#9fd8ff', transparent: true, opacity: 0.1, roughness: 0.05, metalness: 0.1, depthWrite: false });
const railMat = new THREE.MeshStandardMaterial({ color: '#22d3ee', emissive: '#22d3ee', emissiveIntensity: 0.6 });

function Glass({ from, to, h = 1.3 }: { from: [number, number]; to: [number, number]; h?: number }) {
  const dx = to[0] - from[0];
  const dz = to[1] - from[1];
  const len = Math.hypot(dx, dz);
  const cx = (from[0] + to[0]) / 2;
  const cz = (from[1] + to[1]) / 2;
  const rot = -Math.atan2(dz, dx);
  return (
    <group position={[cx, 0, cz]} rotation={[0, rot, 0]}>
      <mesh position={[0, h / 2, 0]} material={glassMat}><boxGeometry args={[len, h, 0.05]} /></mesh>
      <mesh position={[0, h, 0]} material={railMat}><boxGeometry args={[len, 0.04, 0.07]} /></mesh>
      <mesh position={[0, 0.03, 0]} material={railMat}><boxGeometry args={[len, 0.04, 0.07]} /></mesh>
    </group>
  );
}

function Plant({ x, z, s = 1 }: { x: number; z: number; s?: number }) {
  return (
    <group position={[x, 0, z]} scale={s}>
      <mesh castShadow position={[0, 0.28, 0]}><cylinderGeometry args={[0.28, 0.22, 0.56, 24]} /><meshStandardMaterial color="#e8ecf3" roughness={0.4} /></mesh>
      {[[0, 0.95, 0, 0.45], [0.22, 0.8, 0.1, 0.32], [-0.2, 0.82, -0.08, 0.34], [0.05, 1.25, 0.05, 0.3]].map(([px, py, pz, r], i) => (
        <mesh key={i} castShadow position={[px, py, pz]}><icosahedronGeometry args={[r, 1]} /><meshStandardMaterial color={i % 2 ? '#22c55e' : '#16a34a'} roughness={0.8} flatShading /></mesh>
      ))}
    </group>
  );
}

function Desk({ x, z, screen }: { x: number; z: number; screen: 'bars' | 'chart' }) {
  return (
    <group position={[x, 0, z]}>
      <RoundedBox args={[3, 0.08, 1.2]} radius={0.03} position={[0, 0.76, 0]} castShadow receiveShadow>
        <meshStandardMaterial color="#e9edf4" roughness={0.35} />
      </RoundedBox>
      {[-1.35, 1.35].map((lx) => (
        <mesh key={lx} position={[lx, 0.38, 0]} castShadow><boxGeometry args={[0.08, 0.76, 1.1]} /><meshStandardMaterial color="#cbd5e1" /></mesh>
      ))}
      <mesh position={[0, 0.4, -0.45]}><boxGeometry args={[2.6, 0.7, 0.04]} /><meshStandardMaterial color="#cbd5e1" /></mesh>
      {/* écran posé sur le côté du bureau */}
      <group position={[1.05, 1.18, -0.15]} rotation={[0, -0.55, 0]}>
        <mesh castShadow><boxGeometry args={[0.95, 0.58, 0.05]} /><meshStandardMaterial color="#111827" /></mesh>
        <mesh position={[0, 0, 0.03]}><planeGeometry args={[0.86, 0.5]} /><meshStandardMaterial color="#0b1730" emissive="#0b1730" /></mesh>
        {screen === 'bars'
          ? [[-0.25, 0.22, '#fbbf24'], [0, 0.32, '#4ade80'], [0.25, 0.16, '#f87171']].map(([bx, bh, c], i) => (
            <mesh key={i} position={[bx as number, -0.2 + (bh as number) / 2, 0.035]}><planeGeometry args={[0.14, bh as number]} /><meshStandardMaterial color={c as string} emissive={c as string} emissiveIntensity={1.2} /></mesh>
          ))
          : [[-0.3, -0.12, 0.3], [-0.08, -0.04, 0.25], [0.12, 0.06, 0.4]].map(([bx, by, rz], i) => (
            <mesh key={i} position={[bx, by, 0.035]} rotation={[0, 0, rz]}><planeGeometry args={[0.26, 0.025]} /><meshStandardMaterial color="#f87171" emissive="#f87171" emissiveIntensity={1.4} /></mesh>
          ))}
        <mesh position={[0, -0.36, -0.05]}><boxGeometry args={[0.1, 0.16, 0.06]} /><meshStandardMaterial color="#111827" /></mesh>
      </group>
    </group>
  );
}

function Label({ x, z, text, color = '#64748b' }: { x: number; z: number; text: string; color?: string }) {
  return (
    <Html position={[x, 0.05, z]} zIndexRange={[5, 0]} style={{ pointerEvents: 'none' }}>
      <div className="whitespace-nowrap text-[10px] font-extrabold tracking-[0.18em]" style={{ color, textShadow: '0 1px 2px #000' }}>{text}</div>
    </Html>
  );
}

function PrisonLight() {
  const l = useRef<THREE.PointLight>(null);
  useFrame(({ clock }) => {
    if (!l.current) return;
    const t = clock.getElapsedTime();
    l.current.intensity = 9 + Math.sin(t * 2.2) * 3 + (Math.sin(t * 17) > 0.97 ? -6 : 0);
  });
  return <pointLight ref={l} position={[-12.5, 2.6, 7]} color="#ff2a2a" distance={9} intensity={9} />;
}

function OfficeSet({ hasPrisoners }: { hasPrisoners: boolean }) {
  const wall = <meshStandardMaterial color="#14213b" roughness={0.9} />;
  return (
    <group>
      {/* sol */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[36, 24]} />
        <meshStandardMaterial color="#111c33" roughness={0.85} />
      </mesh>
      {([
        [-9.5, -5, 15, 12, '#16264a'], // salle de réunion
        [11.5, -7.2, 11, 7.6, '#152340'], // Ezra
        [11.5, 0.5, 11, 7, '#152340'], // Max
        [11.5, 7.5, 11, 7, '#221f2c'], // café
        [-12.8, 7, 8.4, 8, '#2e0d14'], // déconnectés
      ] as [number, number, number, number, string][]).map(([x, z, w, d, c], i) => (
        <mesh key={i} rotation={[-Math.PI / 2, 0, 0]} position={[x, 0.004, z]} receiveShadow>
          <planeGeometry args={[w, d]} />
          <meshStandardMaterial color={c} roughness={0.8} />
        </mesh>
      ))}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[TABLE.x, 0.008, TABLE.z]} receiveShadow>
        <circleGeometry args={[5.6, 64]} />
        <meshStandardMaterial color="#14284d" roughness={0.95} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.008, 6.2]} receiveShadow>
        <circleGeometry args={[3.4, 64]} />
        <meshStandardMaterial color="#0f2a3d" roughness={0.95} />
      </mesh>

      {/* murs extérieurs avec fenêtres lumineuses */}
      <mesh position={[0, 1.6, -11.1]} receiveShadow><boxGeometry args={[36, 3.2, 0.2]} />{wall}</mesh>
      <mesh position={[-18.1, 1.6, 0]} receiveShadow><boxGeometry args={[0.2, 3.2, 24.4]} />{wall}</mesh>
      <mesh position={[18.1, 1.6, 0]} receiveShadow><boxGeometry args={[0.2, 3.2, 24.4]} />{wall}</mesh>
      {[-13, -5, 9, 14].map((x) => (
        <mesh key={x} position={[x, 1.9, -10.99]}><planeGeometry args={[3.2, 1.5]} /><meshStandardMaterial color="#7dd3fc" emissive="#38bdf8" emissiveIntensity={0.35} transparent opacity={0.55} /></mesh>
      ))}

      {/* cloisons vitrées */}
      <Glass from={[-2, -11]} to={[-2, -1.2]} />
      <Glass from={[-2, 0.8]} to={[-2, 1]} />
      <Glass from={[-17.9, 1]} to={[-2, 1]} />
      <Glass from={[6, -11]} to={[6, -5.2]} />
      <Glass from={[6, -3.8]} to={[6, 1.8]} />
      <Glass from={[6, 3.2]} to={[6, 4]} />
      <Glass from={[6, -3]} to={[18, -3]} />
      <Glass from={[6, 4]} to={[18, 4]} />
      <Glass from={[-17.9, 3]} to={[-8.6, 3]} />

      {/* grand écran de la salle de réunion */}
      <group position={[TABLE.x, 2, -10.95]}>
        <mesh><boxGeometry args={[5.2, 2.3, 0.06]} /><meshStandardMaterial color="#0b1220" /></mesh>
        <mesh position={[0, 0, 0.04]}><planeGeometry args={[5, 2.1]} /><meshStandardMaterial color="#071226" emissive="#0b2140" emissiveIntensity={0.8} /></mesh>
        {[[-1.6, -0.4, 0.35], [-0.6, 0.0, 0.2], [0.4, 0.25, 0.45], [1.5, 0.6, 0.3]].map(([x, y, r], i) => (
          <mesh key={i} position={[x, y, 0.05]} rotation={[0, 0, r]}><planeGeometry args={[1.1, 0.05]} /><meshStandardMaterial color="#22d3ee" emissive="#22d3ee" emissiveIntensity={1.6} /></mesh>
        ))}
      </group>

      {/* table de réunion */}
      <group position={[TABLE.x, 0, TABLE.z]}>
        <RoundedBox args={[TABLE.w, 0.1, TABLE.d]} radius={0.05} position={[0, 0.76, 0]} castShadow receiveShadow>
          <meshPhysicalMaterial color="#7a5a3c" roughness={0.35} clearcoat={0.6} />
        </RoundedBox>
        {[-3.2, 3.2].map((lx) => (
          <mesh key={lx} position={[lx, 0.38, 0]} castShadow><boxGeometry args={[0.5, 0.76, 1.6]} /><meshStandardMaterial color="#3f2d1f" /></mesh>
        ))}
        {[-2.6, -0.9, 0.9, 2.6].map((lx, i) => (
          <group key={lx} position={[lx, 0.82, i % 2 ? 0.55 : -0.55]} rotation={[0, i % 2 ? Math.PI : 0, 0]}>
            <mesh><boxGeometry args={[0.5, 0.02, 0.35]} /><meshStandardMaterial color="#cbd5e1" /></mesh>
            <mesh position={[0, 0.16, -0.17]} rotation={[-0.25, 0, 0]}><boxGeometry args={[0.5, 0.32, 0.015]} /><meshStandardMaterial color="#0b1730" emissive="#1e3a8a" emissiveIntensity={0.8} /></mesh>
          </group>
        ))}
      </group>

      {/* accueil */}
      <group position={[0, 0, 6.3]}>
        <RoundedBox args={[5.4, 1.05, 0.75]} radius={0.12} position={[0, 0.53, 0]} castShadow receiveShadow>
          <meshPhysicalMaterial color="#f3f6fb" roughness={0.25} clearcoat={1} />
        </RoundedBox>
        <mesh position={[0, 0.25, 0.38]}><boxGeometry args={[5.2, 0.05, 0.02]} /><meshStandardMaterial color="#22d3ee" emissive="#22d3ee" emissiveIntensity={2} /></mesh>
        <Html transform position={[0, 0.66, 0.385]} scale={0.32} zIndexRange={[4, 0]} style={{ pointerEvents: 'none' }}>
          <div style={{ fontWeight: 900, letterSpacing: '0.35em', fontSize: 42, color: '#0891b2' }}>WEBOOST</div>
        </Html>
      </group>
      <pointLight position={[0, 2.2, 7]} color="#22d3ee" intensity={6} distance={7} />
      {/* canapé visiteurs */}
      <group position={[-4.6, 0, 9.2]}>
        <RoundedBox args={[2.6, 0.45, 0.9]} radius={0.15} position={[0, 0.3, 0]} castShadow><meshStandardMaterial color="#1e3a8a" roughness={0.8} /></RoundedBox>
        <RoundedBox args={[2.6, 0.6, 0.25]} radius={0.1} position={[0, 0.65, -0.35]} castShadow><meshStandardMaterial color="#1e40af" roughness={0.8} /></RoundedBox>
      </group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, 10.6]}><planeGeometry args={[2.6, 0.9]} /><meshStandardMaterial color="#0e7490" emissive="#0e7490" emissiveIntensity={0.3} /></mesh>

      {/* bureaux d'Ezra et de Max */}
      <Desk x={11} z={-6.9} screen="bars" />
      <Desk x={11} z={0.1} screen="chart" />
      <mesh position={[16.6, 0.65, -9.8]} castShadow><boxGeometry args={[0.9, 1.3, 0.7]} /><meshStandardMaterial color="#94a3b8" roughness={0.5} /></mesh>
      <mesh position={[15.6, 0.38, 2.4]} castShadow><sphereGeometry args={[0.62, 24, 18]} /><meshStandardMaterial color="#dc2626" roughness={0.9} /></mesh>
      <Html transform position={[8.2, 2.1, -10.97]} scale={0.6} zIndexRange={[4, 0]} style={{ pointerEvents: 'none' }}>
        <div style={{ fontSize: 60, fontWeight: 900, color: '#fbbf24' }}>₪</div>
      </Html>

      {/* coin café */}
      <group position={[11.5, 0, 4.9]}>
        <RoundedBox args={[8, 1, 0.7]} radius={0.06} position={[0, 0.5, 0]} castShadow receiveShadow><meshStandardMaterial color="#3b2a1e" roughness={0.6} /></RoundedBox>
        <mesh position={[-3, 1.3, 0]} castShadow><boxGeometry args={[0.6, 0.6, 0.5]} /><meshStandardMaterial color="#334155" metalness={0.6} roughness={0.3} /></mesh>
        <mesh position={[-3, 1.4, 0.26]}><planeGeometry args={[0.3, 0.12]} /><meshStandardMaterial color="#22d3ee" emissive="#22d3ee" emissiveIntensity={1.5} /></mesh>
        <mesh position={[4.6, 1.05, 0.2]} castShadow><boxGeometry args={[0.9, 2.1, 0.8]} /><meshStandardMaterial color="#e2e8f0" roughness={0.3} /></mesh>
      </group>
      {[[9, 8.8], [13.2, 8.8]].map(([x, z]) => (
        <group key={x} position={[x, 0, z]}>
          <mesh position={[0, 0.72, 0]} castShadow><cylinderGeometry args={[0.6, 0.6, 0.05, 32]} /><meshStandardMaterial color="#e2e8f0" /></mesh>
          <mesh position={[0, 0.36, 0]}><cylinderGeometry args={[0.06, 0.06, 0.72, 12]} /><meshStandardMaterial color="#64748b" /></mesh>
          {[0, 2.1, 4.2].map((a) => (
            <mesh key={a} position={[Math.cos(a) * 0.95, 0.3, Math.sin(a) * 0.95]} castShadow><cylinderGeometry args={[0.22, 0.22, 0.6, 20]} /><meshStandardMaterial color="#f59e0b" roughness={0.7} /></mesh>
          ))}
        </group>
      ))}
      <pointLight position={[11.5, 2.4, 7.5]} color="#fbbf24" intensity={5} distance={8} />

      {/* salle des agents déconnectés */}
      {Array.from({ length: 22 }, (_, i) => (
        <mesh key={i} position={[-8.6, 1.1, 3.2 + i * 0.33]} castShadow><cylinderGeometry args={[0.035, 0.035, 2.2, 8]} /><meshStandardMaterial color="#7f1d1d" metalness={0.8} roughness={0.35} /></mesh>
      ))}
      <mesh position={[-8.6, 2.2, 6.7]}><boxGeometry args={[0.12, 0.1, 7.2]} /><meshStandardMaterial color="#991b1b" emissive="#7f1d1d" emissiveIntensity={0.6} /></mesh>
      {hasPrisoners && <PrisonLight />}

      {/* plantes */}
      <Plant x={-16.8} z={-10} /><Plant x={-2.8} z={-10.2} /><Plant x={-16.8} z={0.2} s={0.8} />
      <Plant x={16.8} z={-4} s={0.8} /><Plant x={16.8} z={10.5} /><Plant x={4.2} z={10.4} s={0.9} /><Plant x={-5.6} z={4} s={0.8} />

      <Label x={-17.4} z={-10.2} text="SALLE DE RÉUNION · CLIENTS" />
      <Label x={6.6} z={-10.2} text="COMPTA · EZRA" />
      <Label x={6.6} z={-2.4} text="MARKETING · MAX" />
      <Label x={6.6} z={4.7} text="COIN CAFÉ" />
      <Label x={-4.8} z={3.9} text="ACCUEIL" />
      <Label x={-16.6} z={10.5} text="AGENTS DÉCONNECTÉS" color="#f87171" />
    </group>
  );
}

// ---------- moteur de déplacement + caméra ----------
function Engine({ actors, groups, running, reduce }: {
  actors: React.MutableRefObject<Map<number, Actor>>;
  groups: React.MutableRefObject<Map<number, THREE.Group>>;
  running: boolean;
  reduce: boolean;
}) {
  const runningRef = useRef(running);
  runningRef.current = running;
  useFrame((_, delta) => {
    const dt = Math.min(0.05, delta);
    actors.current.forEach((a) => {
      if (a.plan && !reduce) {
        if (a.path.length) {
          const p = a.path[0];
          const dx = p.x - a.x;
          const dz = p.z - a.z;
          const d = Math.hypot(dx, dz);
          const s = SPEED * dt;
          if (d <= s) {
            a.x = p.x; a.z = p.z; a.path.shift();
            if (!a.path.length) a.wait = a.atHome ? rand(6, 16) : rand(3, 7);
          } else {
            a.x += (dx / d) * s; a.z += (dz / d) * s;
            const target = Math.atan2(dx, dz);
            let diff = target - a.yaw;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            a.yaw += diff * Math.min(1, dt * 8);
          }
        } else {
          a.wait -= runningRef.current && !a.atHome ? 99 : dt;
          let diff = (a.atHome ? a.homeYaw : 0) - a.yaw;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          a.yaw += diff * Math.min(1, dt * 3);
          if (a.wait <= 0) {
            if (!a.atHome) { a.path = [...a.back]; a.atHome = true; }
            else if (!runningRef.current && Math.random() < 0.55) {
              const r = a.plan();
              a.path = r;
              a.back = [...r.slice(0, -1).reverse(), a.home];
              a.atHome = false;
            } else a.wait = rand(4, 10);
          }
        }
      }
      a.state.current.walking = a.path.length > 0 && !reduce;
    });
    // les robots s'évitent (ils ne se traversent pas)
    const list = Array.from(actors.current.values()).filter((a) => a.plan);
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i];
        const b = list[j];
        if (!a.path.length && !b.path.length) continue;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.001 && d < 0.95) {
          const push = (0.95 - d) / 2;
          const ux = dx / d;
          const uz = dz / d;
          if (a.path.length) { a.x -= ux * push; a.z -= uz * push; }
          if (b.path.length) { b.x += ux * push; b.z += uz * push; }
        }
      }
    }
    actors.current.forEach((a) => {
      const g = groups.current.get(a.id);
      if (g) { g.position.set(a.x, 0, a.z); g.rotation.y = a.yaw; }
    });
  });
  return null;
}

function CameraRig({ focus, controlsRef, interactive }: {
  focus: React.MutableRefObject<P2 | null>;
  controlsRef?: React.MutableRefObject<OfficeControls | null>;
  interactive: boolean;
}) {
  const { camera, size } = useThree();
  const controls = useRef<any>(null);
  const HOME_TARGET = useMemo(() => new THREE.Vector3(0, 0, 0.6), []);
  const DIR = useMemo(() => new THREE.Vector3(0, 23, 17).normalize(), []);
  const desired = useRef(new THREE.Vector3(0, 0, 0.6));
  // distance qui fait tenir tout le bureau dans la largeur disponible
  // écran en hauteur (téléphone) : vue rapprochée qui suit l'agent choisi
  const portrait = size.width / Math.max(1, size.height) < 1;
  const homeDistance = () => {
    if (portrait) return 27;
    const cam = camera as THREE.PerspectiveCamera;
    const hfov = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * (size.width / Math.max(1, size.height)));
    return THREE.MathUtils.clamp((18.5 / Math.tan(hfov / 2)) * 1.05, 24, 62);
  };
  const HOME_POS = () => HOME_TARGET.clone().add(DIR.clone().multiplyScalar(homeDistance()));
  const framed = useRef(false);
  useEffect(() => {
    if (framed.current) return;
    framed.current = true;
    camera.position.copy(HOME_POS());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size.width, size.height]);

  useEffect(() => {
    if (!controlsRef) return;
    controlsRef.current = {
      zoom: (f: number) => {
        const c = controls.current;
        if (!c) return;
        const offset = camera.position.clone().sub(c.target).multiplyScalar(f);
        const len = THREE.MathUtils.clamp(offset.length(), 9, 60);
        camera.position.copy(c.target.clone().add(offset.setLength(len)));
        c.update();
      },
      reset: () => {
        const c = controls.current;
        if (!c) return;
        c.target.copy(HOME_TARGET);
        camera.position.copy(HOME_POS());
        desired.current.copy(HOME_TARGET);
        focus.current = null;
        c.update();
      },
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera, controlsRef, focus, HOME_TARGET, size.width, size.height]);

  useFrame(() => {
    const c = controls.current;
    if (!c) return;
    if (focus.current) {
      // on rapproche le centre de la vue de l'agent, sans perdre l'ensemble du bureau
      const k = portrait ? 1 : 0.4;
      desired.current.set(focus.current.x * k, 0, focus.current.z * k + (portrait ? 0.8 : 0.4));
    }
    const before = c.target.clone();
    c.target.lerp(desired.current, 0.04);
    camera.position.add(c.target.clone().sub(before));
    c.update();
  });

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      enabled={interactive}
      enablePan={false}
      enableDamping
      dampingFactor={0.08}
      minPolarAngle={0.3}
      maxPolarAngle={1.2}
      minAzimuthAngle={-0.9}
      maxAzimuthAngle={0.9}
      minDistance={9}
      maxDistance={60}
      target={[0, 0, 0.6]}
    />
  );
}

function Scene({ agents, selectedId, speakingId, running, speech, onSelect, controlsRef, reduce, interactive }: Props & { reduce: boolean; interactive: boolean }) {
  const actors = useRef(new Map<number, Actor>());
  const groups = useRef(new Map<number, THREE.Group>());
  const states = useRef(new Map<number, React.MutableRefObject<RobotState>>());
  const focus = useRef<P2 | null>(null);

  const key = agents.map((a) => `${a.id}:${a.type}:${a.enabled ? 1 : 0}`).join(',');
  const layout = useMemo(() => {
    const active = agents.filter((a) => a.type === 'client' && a.enabled);
    const off = agents.filter((a) => !a.enabled);
    const seats = clientSeats(active.length);
    const cells = prisonSpots(off.length);
    const m = new Map<number, { home: P2; plan: (() => P2[]) | null; homeYaw: number; lift?: number }>();
    active.forEach((a, i) => { const p = planFor(a, seats[i]); m.set(a.id, { ...p, homeYaw: 0, lift: i % 2 ? 0.75 : 0 }); });
    off.forEach((a, i) => m.set(a.id, { home: cells[i], plan: null, homeYaw: rand(-0.6, 0.6), lift: i % 2 ? 0.55 : -0.35 }));
    agents.filter((a) => a.type !== 'client' && a.enabled).forEach((a) => { const p = planFor(a); m.set(a.id, { ...p, homeYaw: 0 }); });
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const stateFor = (id: number) => {
    let s = states.current.get(id);
    if (!s) { s = { current: { walking: false, speaking: false, alarm: false, off: false } }; states.current.set(id, s); }
    return s;
  };

  // (re)place les acteurs ; un agent qui change de statut va directement à sa nouvelle place
  useEffect(() => {
    const next = new Map<number, Actor>();
    layout.forEach((l, id) => {
      const prev = actors.current.get(id);
      const sameRole = prev && !!prev.plan === !!l.plan;
      next.set(id, sameRole
        ? { ...prev!, home: l.home, homeYaw: l.homeYaw, plan: l.plan }
        : { id, x: l.home.x, z: l.home.z, yaw: l.homeYaw, home: l.home, homeYaw: l.homeYaw, path: [], back: [], wait: rand(1, 8), atHome: true, plan: l.plan, state: stateFor(id) });
    });
    actors.current = next;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout]);

  // états visuels
  agents.forEach((a) => {
    const s = stateFor(a.id).current;
    s.off = !a.enabled;
    s.alarm = !!a.enabled && (a.sites_down || 0) > 0;
    s.speaking = speakingId === a.id;
  });
  // la caméra suit l'agent choisi, même s'il se déplace
  const focusId = useRef<number | null>(null);
  focusId.current = selectedId ?? null;
  useFrame(() => {
    const act = focusId.current ? actors.current.get(focusId.current) : null;
    if (act) {
      if (!focus.current) focus.current = { x: act.x, z: act.z };
      else { focus.current.x = act.x; focus.current.z = act.z; }
    }
  });

  return (
    <>
      <color attach="background" args={['#060b16']} />
      <fog attach="fog" args={['#060b16', 34, 70]} />
      <hemisphereLight args={['#dbeafe', '#0b1020', 0.85]} />
      <ambientLight intensity={0.35} />
      <directionalLight
        position={[9, 18, 12]}
        intensity={1.5}
        castShadow
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-left={-20}
        shadow-camera-right={20}
        shadow-camera-top={14}
        shadow-camera-bottom={-14}
        shadow-bias={-0.0004}
      />
      <Environment resolution={128} frames={1}>
        <Lightformer intensity={2} position={[0, 6, 6]} scale={[12, 3, 1]} color="#ffffff" />
        <Lightformer intensity={1.2} position={[-8, 3, -4]} rotation-y={Math.PI / 2} scale={[8, 2, 1]} color="#9fd8ff" />
        <Lightformer intensity={1} position={[8, 3, -4]} rotation-y={-Math.PI / 2} scale={[8, 2, 1]} color="#c7d2fe" />
      </Environment>

      <OfficeSet hasPrisoners={agents.some((a) => !a.enabled)} />

      {agents.map((a, i) => {
        const l = layout.get(a.id);
        if (!l) return null;
        const selected = a.id === selectedId;
        return (
          <group
            key={a.id}
            ref={(g) => { if (g) groups.current.set(a.id, g); else groups.current.delete(a.id); }}
            position={[l.home.x, 0, l.home.z]}
          >
            <Robot3D
              color={a.color}
              name={a.name}
              selected={selected}
              pending={a.pending_count}
              bubble={selected ? speech : undefined}
              running={running}
              off={!a.enabled}
              alarm={!!a.enabled && (a.sites_down || 0) > 0}
              stateRef={stateFor(a.id)}
              phase={i * 1.7}
              tagLift={l.lift || 0}
              reduce={reduce}
              onSelect={() => onSelect(a.id)}
            />
          </group>
        );
      })}

      <Engine actors={actors} groups={groups} running={running} reduce={reduce} />
      <CameraRig focus={focus} controlsRef={controlsRef} interactive={interactive} />
    </>
  );
}

export default function Office3D(props: Props) {
  const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  // sur écran tactile, on laisse le doigt faire défiler la page : la caméra se pilote par boutons
  const coarse = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
  return (
    <Canvas
      shadows
      dpr={[1, 1.75]}
      camera={{ position: [0, 30, 22], fov: 36, near: 0.5, far: 140 }}
      gl={{ antialias: true, powerPreference: 'high-performance' }}
      style={{ touchAction: coarse ? 'pan-y' : 'none' }}
      onCreated={({ gl }) => { gl.toneMapping = THREE.ACESFilmicToneMapping; gl.toneMappingExposure = 1.05; }}
    >
      <Suspense fallback={null}>
        <Scene {...props} reduce={!!reduce} interactive={!coarse} />
      </Suspense>
    </Canvas>
  );
}
