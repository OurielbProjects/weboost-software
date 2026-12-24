import { useMemo, useRef } from 'react';
import { useFrame, useLoader } from '@react-three/fiber';
import { Html, RoundedBox } from '@react-three/drei';
import * as THREE from 'three';
import { Code2, Calculator, TrendingUp, Coffee, AlertTriangle, Users, Sparkles } from 'lucide-react';

// ============================================================
//  Plan et décor du bureau Weboost (style maquette) :
//  plateau à bords lumineux, salle d'équipe des clients (postes de travail),
//  accueil arrondi avec le vrai logo, salon, bureaux d'Ezra et de Max,
//  coin café chaleureux, salle rouge des agents déconnectés.
// ============================================================

export type P2 = { x: number; z: number };
export const rand = (a: number, b: number) => a + Math.random() * (b - a);

// ---------- zones ----------
export const ROOM = {
  team: { x0: -17.4, x1: -2, z0: -10.6, z1: -1 },
  prison: { x0: -17.4, x1: -6.6, z0: 1.8, z1: 10.6 },
  ezra: { x0: 6, x1: 17.4, z0: -10.6, z1: -3.6 },
  max: { x0: 6, x1: 17.4, z0: -3.6, z1: 2.2 },
  cafe: { x0: 6, x1: 17.4, z0: 2.2, z1: 10.6 },
  experts: { x0: -1.8, x1: 3.9, z0: -10.6, z1: -1.4 },
};

// Pôle experts : Léa, Adam (fond), Sofia, Tal (devant)
export const EXPERT_SEATS: Record<string, P2 & { back: boolean }> = {
  design: { x: 0, z: -8.6, back: true },
  ads: { x: 2.6, z: -8.6, back: true },
  seo: { x: 0, z: -5.0, back: false },
  social: { x: 2.6, z: -5.0, back: false },
};
const ROW_A = -7.5; // robots de la rangée du fond (bureaux devant eux à -6.5)
const ROW_B = -3.9; // robots de la rangée de devant (bureaux à -2.9)
const DESK_X0 = -15.2;
const DESK_X1 = -4.6;

export const cafeSpot = (): P2 => ({ x: rand(8, 15.5), z: rand(4.1, 4.7) });
const toCafe: P2[] = [{ x: 4.6, z: 6 }, { x: 7.2, z: 6.2 }];

export function clientSeats(n: number) {
  const a = Math.ceil(n / 2);
  const row = (k: number, z: number, back: boolean) => {
    const span = DESK_X1 - DESK_X0;
    const gap = k > 1 ? Math.min(2.4, span / (k - 1)) : 0;
    const mid = (DESK_X0 + DESK_X1) / 2;
    return Array.from({ length: k }, (_, i) => ({ x: mid + (i - (k - 1) / 2) * gap, z, back }));
  };
  return [...row(a, ROW_A, true), ...row(n - a, ROW_B, false)];
}

export function prisonSpots(n: number): P2[] {
  return Array.from({ length: n }, (_, i) => ({ x: -15.2 + (i % 4) * 2, z: 4.2 + Math.floor(i / 4) * 2 }));
}

export function planFor(type: string, seat?: { x: number; z: number; back: boolean }): { home: P2; plan: () => P2[] } {
  if (type === 'secretary') {
    const home = { x: 1, z: 4.3 };
    return {
      home,
      plan: () => Math.random() < 0.25
        ? [{ x: 4.2, z: 4.3 }, ...toCafe, cafeSpot()]
        : [{ x: rand(-0.6, 2.6), z: rand(3.7, 4.5) }],
    };
  }
  if (type === 'accounting') {
    const home = { x: 11.5, z: -8.6 };
    return {
      home,
      plan: () => Math.random() < 0.3
        ? [{ x: 14.8, z: -8.6 }, { x: 14.8, z: -5.1 }, { x: 6.8, z: -5.1 }, { x: 4.6, z: -5.1 }, ...toCafe, cafeSpot()]
        : [{ x: 14.8, z: -8.6 }, { x: 14.8, z: -5.1 }, { x: rand(7.5, 16), z: rand(-5.3, -4.3) }],
    };
  }
  if (type === 'marketing') {
    const home = { x: 11.5, z: -2.3 };
    return {
      home,
      plan: () => Math.random() < 0.3
        ? [{ x: 14.8, z: -2.3 }, { x: 14.8, z: 0.9 }, { x: 6.8, z: 0.9 }, { x: 4.6, z: 0.9 }, ...toCafe, cafeSpot()]
        : [{ x: 14.8, z: -2.3 }, { x: 14.8, z: 0.9 }, { x: rand(7.5, 16), z: rand(0.3, 1.5) }],
    };
  }
  if (EXPERT_SEATS[type]) {
    const e = EXPERT_SEATS[type];
    const aisle = e.back ? -9.5 : -6.25;
    const out = [{ x: e.x, z: aisle }, { x: -1.3, z: aisle }, { x: -1.3, z: -1.6 }];
    return {
      home: { x: e.x, z: e.z },
      plan: () => {
        const r = Math.random();
        if (r < 0.16) return [...out, { x: -1.3, z: 0.3 }, { x: 4.6, z: 0.3 }, ...toCafe, cafeSpot()];
        // petite réunion entre experts, au milieu de la pièce
        if (r < 0.42) return [{ x: e.x, z: aisle }, { x: e.back ? rand(0.4, 2.2) : rand(0.4, 2.2), z: -6.25 + rand(-0.2, 0.2) }];
        return [{ x: e.x, z: aisle }, { x: rand(-1.1, 3.4), z: aisle }];
      },
    };
  }
  const s = seat!;
  const aisle = s.back ? -8.9 : -5.2;
  return {
    home: { x: s.x, z: s.z },
    plan: () => {
      const r = Math.random();
      if (r < 0.18) {
        return [{ x: s.x, z: aisle }, { x: -3, z: aisle }, { x: -3, z: -1.7 }, { x: -3.2, z: 0.3 }, { x: 4.6, z: 0.3 }, ...toCafe, cafeSpot()];
      }
      if (r < 0.35) return [{ x: s.x, z: aisle }, { x: -16.3, z: aisle }, { x: -16.3, z: rand(-9.5, -2) }];
      return [{ x: s.x, z: aisle }, { x: rand(-15.5, -3.2), z: aisle + (s.back ? rand(-0.5, 0) : rand(-0.2, 0.2)) }];
    },
  };
}

// ---------- matériaux partagés ----------
const M = {
  glass: new THREE.MeshPhysicalMaterial({ color: '#d6f0ff', transparent: true, opacity: 0.22, roughness: 0.05, depthWrite: false }),
  ledCyan: new THREE.MeshStandardMaterial({ color: '#7ee7ff', emissive: '#22d3ee', emissiveIntensity: 2.2 }),
  ledRed: new THREE.MeshStandardMaterial({ color: '#ff6b6b', emissive: '#ff1f3d', emissiveIntensity: 2.6 }),
  ledWarm: new THREE.MeshStandardMaterial({ color: '#ffd9a0', emissive: '#ffb547', emissiveIntensity: 2.2 }),
  ledViolet: new THREE.MeshStandardMaterial({ color: '#f0abfc', emissive: '#c026d3', emissiveIntensity: 2.2 }),
  white: new THREE.MeshPhysicalMaterial({ color: '#f3f6fb', roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.1 }),
  wood: new THREE.MeshStandardMaterial({ color: '#a77b52', roughness: 0.55 }),
  darkWood: new THREE.MeshStandardMaterial({ color: '#4a3324', roughness: 0.6 }),
  metal: new THREE.MeshStandardMaterial({ color: '#94a3b8', roughness: 0.35, metalness: 0.6 }),
  black: new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.4 }),
  chair: new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.6 }),
  yellow: new THREE.MeshStandardMaterial({ color: '#f5b82e', roughness: 0.55 }),
  screen: new THREE.MeshStandardMaterial({ color: '#0b1730', emissive: '#1d4ed8', emissiveIntensity: 0.9 }),
  pot: new THREE.MeshStandardMaterial({ color: '#f1f5f9', roughness: 0.4 }),
  leafA: new THREE.MeshStandardMaterial({ color: '#16a34a', roughness: 0.8, flatShading: true }),
  leafB: new THREE.MeshStandardMaterial({ color: '#22c55e', roughness: 0.8, flatShading: true }),
};

// Ligne lumineuse posée au sol (bord de pièce)
function Led({ from, to, mat = M.ledCyan, y = 0.03, w = 0.06 }: { from: [number, number]; to: [number, number]; mat?: THREE.Material; y?: number; w?: number }) {
  const dx = to[0] - from[0];
  const dz = to[1] - from[1];
  const len = Math.hypot(dx, dz);
  return (
    <mesh position={[(from[0] + to[0]) / 2, y, (from[1] + to[1]) / 2]} rotation={[0, -Math.atan2(dz, dx), 0]} material={mat}>
      <boxGeometry args={[len, 0.04, w]} />
    </mesh>
  );
}

// Cloison vitrée avec liseré lumineux en haut et en bas
function Glass({ from, to, h = 1.6, mat = M.ledCyan }: { from: [number, number]; to: [number, number]; h?: number; mat?: THREE.Material }) {
  const dx = to[0] - from[0];
  const dz = to[1] - from[1];
  const len = Math.hypot(dx, dz);
  return (
    <group position={[(from[0] + to[0]) / 2, 0, (from[1] + to[1]) / 2]} rotation={[0, -Math.atan2(dz, dx), 0]}>
      <mesh position={[0, h / 2, 0]} material={M.glass}><boxGeometry args={[len, h, 0.05]} /></mesh>
      <mesh position={[0, h, 0]} material={mat}><boxGeometry args={[len, 0.035, 0.07]} /></mesh>
      <mesh position={[0, 0.04, 0]} material={mat}><boxGeometry args={[len, 0.04, 0.08]} /></mesh>
    </group>
  );
}

function Plant({ x, z, s = 1 }: { x: number; z: number; s?: number }) {
  return (
    <group position={[x, 0, z]} scale={s}>
      <mesh castShadow position={[0, 0.3, 0]} material={M.pot}><cylinderGeometry args={[0.3, 0.24, 0.6, 24]} /></mesh>
      {[[0, 1.0, 0, 0.42], [0.25, 0.85, 0.1, 0.32], [-0.22, 0.88, -0.1, 0.34], [0.05, 1.35, 0.05, 0.3], [-0.1, 1.15, 0.2, 0.26]].map(([px, py, pz, r], i) => (
        <mesh key={i} castShadow position={[px, py, pz]} material={i % 2 ? M.leafB : M.leafA}><icosahedronGeometry args={[r, 1]} /></mesh>
      ))}
    </group>
  );
}

function Chair({ x, z, rot = 0, mat = M.chair }: { x: number; z: number; rot?: number; mat?: THREE.Material }) {
  return (
    <group position={[x, 0, z]} rotation={[0, rot, 0]}>
      <mesh position={[0, 0.45, 0]} castShadow material={mat}><boxGeometry args={[0.5, 0.08, 0.5]} /></mesh>
      <mesh position={[0, 0.8, -0.22]} castShadow material={mat}><boxGeometry args={[0.5, 0.6, 0.07]} /></mesh>
      <mesh position={[0, 0.22, 0]} material={M.metal}><cylinderGeometry args={[0.04, 0.04, 0.44, 8]} /></mesh>
    </group>
  );
}

// Poste de travail : bureau en bois, écran allumé, clavier
function Workstation({ x, z }: { x: number; z: number }) {
  return (
    <group position={[x, 0, z]}>
      <mesh position={[0, 0.76, 0]} castShadow receiveShadow material={M.wood}><boxGeometry args={[2.1, 0.07, 0.95]} /></mesh>
      {[-0.95, 0.95].map((lx) => <mesh key={lx} position={[lx, 0.38, 0]} material={M.metal}><boxGeometry args={[0.06, 0.76, 0.85]} /></mesh>)}
      <group position={[0, 1.13, 0.22]} rotation={[0, Math.PI, 0]}>
        <mesh castShadow material={M.black}><boxGeometry args={[0.9, 0.55, 0.05]} /></mesh>
        <mesh position={[0, 0, 0.03]} material={M.screen}><planeGeometry args={[0.82, 0.47]} /></mesh>
      </group>
      <mesh position={[0, 0.81, -0.12]} material={M.black}><boxGeometry args={[0.6, 0.02, 0.2]} /></mesh>
    </group>
  );
}

function OfficeDesk({ x, z, accent }: { x: number; z: number; accent: string }) {
  return (
    <group position={[x, 0, z]}>
      <RoundedBox args={[2.8, 0.08, 1.15]} radius={0.03} position={[0, 0.76, 0]} castShadow receiveShadow material={M.white} />
      {[-1.3, 1.3].map((lx) => <mesh key={lx} position={[lx, 0.38, 0]} material={M.metal}><boxGeometry args={[0.06, 0.76, 1]} /></mesh>)}
      <group position={[0.85, 1.14, 0.15]} rotation={[0, Math.PI - 0.5, 0]}>
        <mesh castShadow material={M.black}><boxGeometry args={[0.95, 0.58, 0.05]} /></mesh>
        <mesh position={[0, 0, 0.03]}><planeGeometry args={[0.86, 0.5]} /><meshStandardMaterial color="#0b1730" emissive={accent} emissiveIntensity={0.5} /></mesh>
      </group>
    </group>
  );
}

// Comptoir d'accueil arrondi
function ReceptionDesk({ logo }: { logo: THREE.Texture }) {
  const geo = useMemo(() => {
    const s = new THREE.Shape();
    const R = 2.7;
    const r = 2.0;
    const a0 = Math.PI * 0.18;
    const a1 = Math.PI * 0.82;
    s.absarc(0, 0, R, a0, a1, false);
    s.absarc(0, 0, r, a1, a0, true);
    const g = new THREE.ExtrudeGeometry(s, { depth: 1.05, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.06, bevelSegments: 3, curveSegments: 48 });
    g.rotateX(-Math.PI / 2);
    return g;
  }, []);
  const aspect = logo.image ? logo.image.width / logo.image.height : 4.4;
  return (
    <group position={[1, 0, 3.6]}>
      <mesh geometry={geo} castShadow receiveShadow material={M.white} rotation={[0, Math.PI, 0]} position={[0, 0, 0]} />
      {/* liseré lumineux bleu au pied du comptoir */}
      <mesh position={[0, 0.06, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[2.72, 2.82, 64, 1, Math.PI * 1.18, Math.PI * 0.64]} />
        <meshStandardMaterial color="#60a5fa" emissive="#3b82f6" emissiveIntensity={3} side={THREE.DoubleSide} />
      </mesh>
      {/* vrai logo Weboost sur la façade */}
      <mesh position={[0, 0.64, 2.98]}>
        <planeGeometry args={[0.5 * aspect, 0.5]} />
        <meshBasicMaterial map={logo} transparent toneMapped={false} />
      </mesh>
    </group>
  );
}

function PrisonLight() {
  const l = useRef<THREE.PointLight>(null);
  useFrame(({ clock }) => {
    if (!l.current) return;
    const t = clock.getElapsedTime();
    l.current.intensity = 14 + Math.sin(t * 2.2) * 4 + (Math.sin(t * 17) > 0.97 ? -8 : 0);
  });
  return <pointLight ref={l} position={[-12, 2.6, 6.2]} color="#ff2a3a" distance={11} intensity={14} />;
}

// Carte de pièce (titre + icône + actions en attente)
export function RoomCard({ x, y = 2.4, z, title, icon, count, tone = 'cyan' }: { x: number; y?: number; z: number; title: string; icon: 'team' | 'ezra' | 'max' | 'cafe' | 'off' | 'experts'; count?: number; tone?: 'cyan' | 'red' | 'warm' | 'violet' }) {
  const I = { team: Users, ezra: Calculator, max: TrendingUp, cafe: Coffee, off: AlertTriangle, experts: Sparkles }[icon];
  const code = icon === 'team' ? Code2 : null;
  const color = tone === 'red' ? '#f87171' : tone === 'warm' ? '#fbbf24' : tone === 'violet' ? '#e879f9' : '#7dd3fc';
  return (
    <Html position={[x, y, z]} center zIndexRange={[10, 0]} style={{ pointerEvents: 'none' }}>
      <div className="flex items-center gap-2 whitespace-nowrap rounded-2xl px-3.5 py-2 text-[13px] font-bold shadow-2xl backdrop-blur"
        style={{ background: tone === 'red' ? 'rgba(60,8,14,.86)' : 'rgba(10,16,32,.86)', color: tone === 'red' ? '#fecaca' : '#f1f5f9', border: `1px solid ${color}55`, boxShadow: `0 0 24px ${color}33` }}>
        {code ? <Code2 size={16} color={color} /> : <I size={16} color={color} />}
        {title}
        {!!count && <span className="rounded-full bg-amber-400 px-1.5 text-[11px] font-extrabold text-amber-950">{count}</span>}
      </div>
    </Html>
  );
}

export function OfficeSet({ hasPrisoners, counts }: { hasPrisoners: boolean; counts: { team: number; ezra: number; max: number; off: number; experts: number } }) {
  const [logoLight, logoDark] = useLoader(THREE.TextureLoader, ['/office/logo-light.png', '/office/logo-dark.png']);
  logoLight.colorSpace = THREE.SRGBColorSpace;
  logoDark.colorSpace = THREE.SRGBColorSpace;
  const darkAspect = logoDark.image ? logoDark.image.width / logoDark.image.height : 4.3;

  const floor = (r: { x0: number; x1: number; z0: number; z1: number }, color: string, rough = 0.8, emissive?: string) => (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[(r.x0 + r.x1) / 2, 0.006, (r.z0 + r.z1) / 2]} receiveShadow>
      <planeGeometry args={[r.x1 - r.x0, r.z1 - r.z0]} />
      <meshStandardMaterial color={color} roughness={rough} emissive={emissive || '#000'} emissiveIntensity={emissive ? 0.25 : 0} />
    </mesh>
  );

  return (
    <group>
      {/* plateau du bureau, bords lumineux */}
      <RoundedBox args={[36.4, 0.5, 22.6]} radius={0.35} position={[0, -0.25, 0]} receiveShadow>
        <meshStandardMaterial color="#2b3757" roughness={0.75} />
      </RoundedBox>
      <Led from={[-18.1, 11.25]} to={[18.1, 11.25]} y={-0.18} w={0.1} />
      <Led from={[-18.25, -11.1]} to={[-18.25, 11.1]} y={-0.18} w={0.1} />
      <Led from={[18.25, -11.1]} to={[18.25, 11.1]} y={-0.18} w={0.1} />

      {/* sols des pièces */}
      {floor(ROOM.team, '#3a4868')}
      {floor(ROOM.ezra, '#3a4868')}
      {floor(ROOM.max, '#3a4868')}
      {floor(ROOM.cafe, '#7a5638', 0.6)}
      {floor(ROOM.prison, '#3a0f17', 0.7, '#7f1d1d')}
      {floor(ROOM.experts, '#3d3a6b', 0.75, '#4c1d95')}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[1, 0.008, 4.2]} receiveShadow>
        <circleGeometry args={[4.2, 64]} />
        <meshStandardMaterial color="#1e3a5f" roughness={0.6} emissive="#0c4a6e" emissiveIntensity={0.25} />
      </mesh>

      {/* murs du fond et des côtés */}
      <mesh position={[0, 1.75, -11.05]} receiveShadow><boxGeometry args={[36.2, 3.5, 0.2]} /><meshStandardMaterial color="#26345a" roughness={0.9} /></mesh>
      <mesh position={[-18.05, 1.75, 0]} receiveShadow><boxGeometry args={[0.2, 3.5, 22.2]} /><meshStandardMaterial color="#1c2847" roughness={0.9} /></mesh>
      <mesh position={[18.05, 1.75, 0]} receiveShadow><boxGeometry args={[0.2, 3.5, 22.2]} /><meshStandardMaterial color="#1c2847" roughness={0.9} /></mesh>
      <Led from={[-17.9, -10.9]} to={[17.9, -10.9]} y={3.45} />

      {/* cloisons vitrées */}
      <Glass from={[-2, -10.9]} to={[-2, -1]} />
      <Glass from={[-17.9, -1]} to={[-4.4, -1]} />
      <Glass from={[6, -10.9]} to={[6, -5.6]} />
      <Glass from={[6, -4.6]} to={[6, -3.6]} />
      <Glass from={[6, -3.6]} to={[17.9, -3.6]} />
      <Glass from={[6, -3.6]} to={[6, 0.4]} />
      <Glass from={[6, 1.4]} to={[6, 2.2]} />
      <Glass from={[6, 2.2]} to={[17.9, 2.2]} mat={M.ledWarm} />
      <Led from={[6, 2.3]} to={[6, 10.6]} mat={M.ledWarm} />
      <Led from={[6, 10.6]} to={[17.9, 10.6]} mat={M.ledWarm} />
      <Glass from={[-17.9, 1.8]} to={[-6.6, 1.8]} h={1.2} mat={M.ledRed} />
      <Led from={[-17.9, 10.6]} to={[-6.6, 10.6]} mat={M.ledRed} />

      {/* ===== salle d'équipe (agents clients) ===== */}
      {Array.from({ length: 5 }, (_, i) => DESK_X0 + i * ((DESK_X1 - DESK_X0) / 4)).map((x) => (
        <group key={x}>
          <Workstation x={x} z={ROW_A + 1} />
          <Workstation x={x} z={ROW_B + 1} />
        </group>
      ))}
      {/* grand écran mural avec le logo */}
      <group position={[-17.85, 2.05, -5.8]} rotation={[0, Math.PI / 2, 0]}>
        <mesh><boxGeometry args={[6.2, 2.6, 0.08]} /><meshStandardMaterial color="#0b1220" /></mesh>
        <mesh position={[0, 0, 0.05]}><planeGeometry args={[6, 2.4]} /><meshStandardMaterial color="#061226" emissive="#0b3a7a" emissiveIntensity={0.9} /></mesh>
        <mesh position={[0, 0, 0.06]}><planeGeometry args={[0.95 * darkAspect, 0.95]} /><meshBasicMaterial map={logoDark} transparent toneMapped={false} /></mesh>
      </group>
      <Plant x={-16.8} z={-10} /><Plant x={-3} z={-10} /><Plant x={-16.8} z={-1.8} s={0.85} />

      {/* ===== pôle experts (UI/UX, pubs, SEO, réseaux sociaux) ===== */}
      <Glass from={[3.9, -10.9]} to={[3.9, -2.6]} mat={M.ledViolet} />
      <Led from={[-1.8, -1.4]} to={[0.2, -1.4]} mat={M.ledViolet} />
      <Led from={[2.4, -1.4]} to={[3.9, -1.4]} mat={M.ledViolet} />
      {Object.values(EXPERT_SEATS).map((e) => <Workstation key={`${e.x}${e.z}`} x={e.x} z={e.z + 1} />)}
      {/* tableau d'idées sur le mur du fond */}
      <group position={[1.05, 1.9, -10.9]}>
        <mesh><boxGeometry args={[4.4, 1.7, 0.06]} /><meshStandardMaterial color="#f8fafc" roughness={0.5} /></mesh>
        {[[-1.5, 0.45, '#f472b6'], [-0.6, 0.35, '#38bdf8'], [0.4, 0.5, '#34d399'], [1.4, 0.3, '#fb7185'], [-1.1, -0.35, '#facc15'], [0.0, -0.4, '#e879f9'], [1.1, -0.3, '#38bdf8']].map(([px, py, c], i) => (
          <mesh key={i} position={[px as number, py as number, 0.04]} rotation={[0, 0, ((i % 3) - 1) * 0.08]}><planeGeometry args={[0.55, 0.5]} /><meshStandardMaterial color={c as string} roughness={0.8} /></mesh>
        ))}
      </group>
      <pointLight position={[1, 2.6, -6]} color="#c084fc" intensity={7} distance={8} />
      <Plant x={3.4} z={-10.1} s={0.75} />

      {/* ===== accueil + salon ===== */}
      <ReceptionDesk logo={logoLight} />
      <pointLight position={[1, 2.5, 5.5]} color="#60a5fa" intensity={10} distance={9} />
      {/* borne écran avec le logo */}
      <group position={[-3.6, 0, 3.4]} rotation={[0, 0.45, 0]}>
        <mesh position={[0, 0.45, 0]} castShadow material={M.white}><boxGeometry args={[0.9, 0.9, 0.5]} /></mesh>
        <mesh position={[0, 1.25, 0]} castShadow material={M.black}><boxGeometry args={[1.2, 0.75, 0.08]} /></mesh>
        <mesh position={[0, 1.25, 0.05]}><planeGeometry args={[1.1, 0.65]} /><meshStandardMaterial color="#071226" emissive="#0b3a7a" emissiveIntensity={0.8} /></mesh>
        <mesh position={[0, 1.25, 0.06]}><planeGeometry args={[0.24 * darkAspect, 0.24]} /><meshBasicMaterial map={logoDark} transparent toneMapped={false} /></mesh>
      </group>
      {/* tapis, canapé bleu et table basse */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[-1.6, 0.012, 9]}><planeGeometry args={[6.2, 2.6]} /><meshStandardMaterial color="#475569" roughness={1} /></mesh>
      <group position={[-3.2, 0, 8.7]}>
        <RoundedBox args={[3, 0.5, 1]} radius={0.15} position={[0, 0.32, 0]} castShadow><meshStandardMaterial color="#1d4ed8" roughness={0.75} /></RoundedBox>
        <RoundedBox args={[3, 0.7, 0.28]} radius={0.12} position={[0, 0.72, -0.38]} castShadow><meshStandardMaterial color="#1e40af" roughness={0.75} /></RoundedBox>
        {[-1.45, 1.45].map((ax) => <RoundedBox key={ax} args={[0.25, 0.55, 1]} radius={0.1} position={[ax, 0.55, 0]} castShadow><meshStandardMaterial color="#1e40af" roughness={0.75} /></RoundedBox>)}
      </group>
      <group position={[0.4, 0, 9.4]}>
        <mesh position={[0, 0.35, 0]} castShadow material={M.black}><cylinderGeometry args={[0.85, 0.85, 0.5, 40]} /></mesh>
        <Plant x={0} z={0} s={0.45} />
      </group>
      <Plant x={5} z={10} /><Plant x={-5.6} z={2.6} s={0.8} />

      {/* ===== bureau d'Ezra ===== */}
      <OfficeDesk x={11.5} z={-7.5} accent="#f59e0b" />
      <mesh position={[16.8, 0.7, -10]} castShadow material={M.white}><boxGeometry args={[0.9, 1.4, 0.7]} /></mesh>
      <Plant x={7} z={-10.1} s={0.9} />
      <Plant x={16.9} z={-4.5} s={0.7} />

      {/* ===== bureau de Max ===== */}
      <OfficeDesk x={11.5} z={-1.2} accent="#ef4444" />
      <mesh position={[17.85, 1.6, -0.6]}><boxGeometry args={[0.05, 1.8, 0.12]} /><meshStandardMaterial color="#fbbf24" emissive="#f59e0b" emissiveIntensity={2} /></mesh>
      <mesh position={[16, 0.42, 1.3]} castShadow><sphereGeometry args={[0.6, 24, 18]} /><meshStandardMaterial color="#dc2626" roughness={0.9} /></mesh>
      <Plant x={16.9} z={-3} s={0.7} />

      {/* ===== coin café ===== */}
      <group position={[11.8, 0, 2.95]}>
        <mesh position={[0, 0.5, 0]} castShadow receiveShadow material={M.darkWood}><boxGeometry args={[8.6, 1, 0.75]} /></mesh>
        <mesh position={[0, 1.02, 0]} material={M.wood}><boxGeometry args={[8.7, 0.05, 0.85]} /></mesh>
        <mesh position={[0, 1.9, -0.32]} material={M.darkWood}><boxGeometry args={[8.6, 0.06, 0.3]} /></mesh>
        <mesh position={[0, 1.87, -0.2]} material={M.ledWarm}><boxGeometry args={[8.5, 0.02, 0.03]} /></mesh>
        <mesh position={[-3.2, 1.35, 0]} castShadow material={M.metal}><boxGeometry args={[0.6, 0.6, 0.5]} /></mesh>
        <mesh position={[-2.3, 1.25, 0]} castShadow material={M.black}><boxGeometry args={[0.45, 0.4, 0.4]} /></mesh>
        {[-1, -0.4, 0.2, 0.8].map((cx) => <mesh key={cx} position={[cx, 2.08, -0.3]} material={M.white}><cylinderGeometry args={[0.1, 0.08, 0.22, 16]} /></mesh>)}
      </group>
      <mesh position={[16.8, 1.15, 3.6]} castShadow material={M.white}><boxGeometry args={[1, 2.3, 0.9]} /></mesh>
      {[[9.6, 7.6], [13.8, 7.6]].map(([tx, tz]) => (
        <group key={tx} position={[tx, 0, tz]}>
          <mesh position={[0, 0.76, 0]} castShadow material={M.white}><cylinderGeometry args={[0.75, 0.75, 0.06, 40]} /></mesh>
          <mesh position={[0, 0.38, 0]} material={M.metal}><cylinderGeometry args={[0.06, 0.06, 0.76, 12]} /></mesh>
          {[0, Math.PI / 2, Math.PI, Math.PI * 1.5].map((a) => (
            <Chair key={a} x={Math.cos(a) * 1.15} z={Math.sin(a) * 1.15} rot={-a - Math.PI / 2} mat={M.yellow} />
          ))}
        </group>
      ))}
      <pointLight position={[11.5, 2.6, 6.5]} color="#ffb547" intensity={10} distance={10} />
      <Plant x={16.8} z={10} /><Plant x={6.7} z={10} s={0.8} />

      {/* ===== agents déconnectés ===== */}
      {Array.from({ length: 26 }, (_, i) => (
        <mesh key={i} position={[-6.6, 0.85, 1.9 + i * 0.33]} castShadow><cylinderGeometry args={[0.035, 0.035, 1.7, 8]} /><meshStandardMaterial color="#b91c1c" emissive="#7f1d1d" emissiveIntensity={0.8} metalness={0.6} roughness={0.35} /></mesh>
      ))}
      <mesh position={[-6.6, 1.72, 6.2]} material={M.ledRed}><boxGeometry args={[0.1, 0.06, 8.7]} /></mesh>
      <group position={[-11, 0.02, 9]} rotation={[-Math.PI / 2, 0, 0]}>
        <mesh><ringGeometry args={[0.8, 0.95, 48]} /><meshStandardMaterial color="#ff4d5e" emissive="#ff1f3d" emissiveIntensity={2.5} /></mesh>
        <mesh rotation={[0, 0, Math.PI / 4]}><planeGeometry args={[1.3, 0.16]} /><meshStandardMaterial color="#ff4d5e" emissive="#ff1f3d" emissiveIntensity={2.5} /></mesh>
        <mesh rotation={[0, 0, -Math.PI / 4]}><planeGeometry args={[1.3, 0.16]} /><meshStandardMaterial color="#ff4d5e" emissive="#ff1f3d" emissiveIntensity={2.5} /></mesh>
      </group>
      {hasPrisoners && <PrisonLight />}
      <Plant x={-16.9} z={10} s={0.8} />

      {/* cartes des pièces */}
      <RoomCard x={-13.5} z={-10.3} y={3.2} title="Équipe clients" icon="team" count={counts.team} />
      <RoomCard x={8.8} z={-10.3} y={3.2} title="Compta · Ezra" icon="ezra" count={counts.ezra} />
      <RoomCard x={8.2} z={-3.3} y={1.9} title="Marketing · Max" icon="max" count={counts.max} />
      <RoomCard x={8.6} z={2.5} y={2.3} title="Coin café" icon="cafe" tone="warm" />
      <RoomCard x={1.05} z={-10.3} y={3.2} title="Pôle experts" icon="experts" tone="violet" count={counts.experts} />
      <RoomCard x={-12} z={2.2} y={2.2} title={counts.off ? `Agents déconnectés · ${counts.off}` : 'Agents déconnectés'} icon="off" tone="red" />
    </group>
  );
}
