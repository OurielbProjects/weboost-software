import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html, RoundedBox } from '@react-three/drei';
import * as THREE from 'three';

// ============================================================
//  Robot blanc brillant (inspiré du modèle fourni) : tête arrondie, écran noir,
//  yeux et sourire lumineux, oreillettes avec ondes, corps en œuf, flotte au-dessus du sol.
//  Les mouvements sont pilotés de l'extérieur (groupRef) par le moteur du bureau.
// ============================================================

export interface RobotState {
  walking: boolean;
  speaking: boolean;
  alarm: boolean; // site du client en panne
  off: boolean; // agent déconnecté (client inactif)
}

interface Props {
  color: string;
  name: string;
  selected: boolean;
  pending: number;
  bubble?: string;
  running: boolean;
  off: boolean;
  alarm: boolean;
  stateRef: React.MutableRefObject<RobotState>;
  phase: number;
  tagLift?: number;
  reduce: boolean;
  onSelect: () => void;
}

const WHITE = new THREE.Color('#f5f7fb');
const OFF_BODY = new THREE.Color('#c0473f');
const EYE = new THREE.Color('#9bd8ff');
const EYE_ALARM = new THREE.Color('#ff5a4f');
const BLACK = new THREE.Color('#000');

export default function Robot3D({ color, name, selected, pending, bubble, running, off: isOff, alarm: isAlarm, stateRef, phase, tagLift = 0, reduce, onSelect }: Props) {
  const bob = useRef<THREE.Group>(null);
  const head = useRef<THREE.Group>(null);
  const eyes = useRef<THREE.Group>(null);
  const waves = useRef<THREE.Group>(null);
  const ring = useRef<THREE.Mesh>(null);
  const shadow = useRef<THREE.Mesh>(null);
  // un seul matériau partagé par les deux yeux et le sourire, pour changer leur couleur ensemble
  const eyeMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#fff', emissive: EYE, emissiveIntensity: 2.2 }), []);
  const smileMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#fff', emissive: EYE, emissiveIntensity: 1.8 }), []);
  const bodyMat = useRef<THREE.MeshPhysicalMaterial>(null);
  const headMat = useRef<THREE.MeshPhysicalMaterial>(null);
  const accent = useMemo(() => new THREE.Color(color), [color]);

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime() + phase;
    const s = stateRef.current;
    const off = s.off;
    // flottement
    const hover = off ? 0 : 0.16 + (reduce ? 0 : Math.sin(t * 2) * 0.05 + (s.walking ? Math.abs(Math.sin(t * 7)) * 0.04 : 0));
    if (bob.current) {
      bob.current.position.y = hover;
      bob.current.rotation.x = THREE.MathUtils.lerp(bob.current.rotation.x, s.walking ? 0.14 : 0, 0.1);
    }
    if (shadow.current) {
      const k = 1 - hover * 0.9;
      shadow.current.scale.setScalar(k);
      (shadow.current.material as THREE.MeshBasicMaterial).opacity = 0.28 * k;
    }
    // tête : baissée si éteint, petits mouvements sinon
    if (head.current) {
      const targetX = off ? 0.55 : reduce ? 0 : Math.sin(t * 0.7) * 0.05;
      const targetY = off ? 0.2 : reduce ? 0 : Math.sin(t * 0.43) * 0.18;
      head.current.rotation.x = THREE.MathUtils.lerp(head.current.rotation.x, targetX, 0.08);
      head.current.rotation.y = THREE.MathUtils.lerp(head.current.rotation.y, targetY, 0.05);
      head.current.position.y = off ? 1.18 : 1.34;
    }
    // yeux : clignent, s'agrandissent quand l'agent parle, rouges en cas d'alarme, éteints si déconnecté
    if (eyes.current) {
      const blink = !reduce && (t % 4.2) > 4.05 ? 0.15 : 1;
      const talk = s.speaking ? 1 + Math.abs(Math.sin(t * 12)) * 0.25 : 1;
      eyes.current.scale.set(1, blink * talk, 1);
    }
    const eyeColor = off ? null : s.alarm ? EYE_ALARM : EYE;
    eyeMat.emissive.copy(eyeColor || BLACK);
    eyeMat.emissiveIntensity = off ? 0 : s.alarm ? 2.2 + Math.sin(t * 8) * 1.2 : 2.2;
    eyeMat.color.set(off ? '#1b1f2a' : '#ffffff');
    smileMat.emissive.copy(eyeColor || BLACK);
    smileMat.emissiveIntensity = off ? 0 : 1.8;
    if (bodyMat.current) bodyMat.current.color.lerp(off ? OFF_BODY : WHITE, 0.1);
    if (headMat.current) headMat.current.color.lerp(off ? OFF_BODY : WHITE, 0.1);
    // ondes des oreillettes : visibles quand l'agent parle ou est sélectionné
    if (waves.current) {
      const on = !off && (s.speaking || selected || s.alarm);
      waves.current.visible = on;
      if (on) waves.current.children.forEach((c, i) => {
        const m = (c as THREE.Mesh).material as THREE.MeshStandardMaterial;
        m.opacity = 0.35 + 0.65 * Math.max(0, Math.sin(t * 6 - i * 0.9));
      });
    }
    if (ring.current) {
      ring.current.visible = selected;
      const k = 1 + Math.sin(t * 3) * 0.06;
      ring.current.scale.set(k, k, k);
    }
  });

  const wave = (side: 1 | -1, r: number, i: number) => (
    <mesh key={`${side}-${i}`} position={[side * 0.62, 0, 0]} rotation={[0, side === 1 ? 0 : Math.PI, 0]}>
      <torusGeometry args={[r, 0.022, 8, 24, Math.PI / 1.8]} />
      <meshStandardMaterial color="#bfe4ff" emissive={EYE} emissiveIntensity={1.4} transparent opacity={0.8} />
    </mesh>
  );

  return (
    <group
      onClick={(e) => { e.stopPropagation(); onSelect(); }}
      onPointerOver={(e) => { e.stopPropagation(); document.body.style.cursor = 'pointer'; }}
      onPointerOut={() => { document.body.style.cursor = ''; }}
    >
      {/* ombre douce + anneau de sélection */}
      <mesh ref={shadow} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.012, 0]}>
        <circleGeometry args={[0.46, 32]} />
        <meshBasicMaterial color="#000" transparent opacity={0.28} depthWrite={false} />
      </mesh>
      <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]} visible={false}>
        <ringGeometry args={[0.62, 0.7, 48]} />
        <meshBasicMaterial color={accent} transparent opacity={0.9} />
      </mesh>

      <group ref={bob}>
        {/* corps */}
        <mesh castShadow position={[0, 0.6, 0]} scale={[1, 1.08, 0.92]}>
          <sphereGeometry args={[0.42, 40, 32]} />
          <meshPhysicalMaterial ref={bodyMat} color={WHITE} roughness={0.22} clearcoat={1} clearcoatRoughness={0.08} />
        </mesh>
        {/* petite lumière de poitrine à la couleur de l'agent */}
        <mesh position={[0, 0.7, 0.385]}>
          <circleGeometry args={[0.055, 24]} />
          <meshStandardMaterial color={accent} emissive={accent} emissiveIntensity={1.6} />
        </mesh>
        {/* bras */}
        {[1, -1].map((side) => (
          <mesh key={side} castShadow position={[side * 0.44, 0.56, 0.02]} rotation={[0, 0, side * 0.35]} scale={[0.13, 0.24, 0.13]}>
            <sphereGeometry args={[1, 24, 16]} />
            <meshPhysicalMaterial color={WHITE} roughness={0.25} clearcoat={1} />
          </mesh>
        ))}

        {/* tête */}
        <group ref={head} position={[0, 1.34, 0]}>
          <RoundedBox args={[0.98, 0.74, 0.74]} radius={0.27} smoothness={6} castShadow>
            <meshPhysicalMaterial ref={headMat} color={WHITE} roughness={0.2} clearcoat={1} clearcoatRoughness={0.06} />
          </RoundedBox>
          {/* écran du visage */}
          <RoundedBox args={[0.74, 0.5, 0.08]} radius={0.12} smoothness={5} position={[0, 0, 0.34]}>
            <meshPhysicalMaterial color="#0c1322" roughness={0.12} metalness={0.4} clearcoat={1} />
          </RoundedBox>
          <group ref={eyes} position={[0, 0.06, 0.39]}>
            {[-0.16, 0.16].map((x) => (
              <mesh key={x} position={[x, 0, 0]} scale={[0.065, 0.1, 0.02]} material={eyeMat}>
                <sphereGeometry args={[1, 20, 16]} />
              </mesh>
            ))}
          </group>
          <mesh position={[0, -0.08, 0.39]} rotation={[0, 0, Math.PI]} material={smileMat}>
            <torusGeometry args={[0.085, 0.018, 8, 24, Math.PI]} />
          </mesh>
          {/* oreillettes */}
          {[1, -1].map((side) => (
            <group key={side} position={[side * 0.5, 0, 0]}>
              <mesh rotation={[0, 0, Math.PI / 2]}>
                <cylinderGeometry args={[0.15, 0.15, 0.1, 28]} />
                <meshPhysicalMaterial color={WHITE} roughness={0.25} clearcoat={1} />
              </mesh>
              <mesh position={[side * 0.052, 0, 0]} rotation={[0, side * Math.PI / 2, 0]}>
                <ringGeometry args={[0.07, 0.11, 28]} />
                <meshStandardMaterial color={accent} emissive={accent} emissiveIntensity={1.4} side={THREE.DoubleSide} />
              </mesh>
            </group>
          ))}
          <group ref={waves} visible={false}>
            {wave(1, 0.2, 0)}{wave(1, 0.3, 1)}{wave(-1, 0.2, 0)}{wave(-1, 0.3, 1)}
          </group>
        </group>

        {/* étiquette du nom */}
        <Html position={[0, 2.05 + tagLift, 0]} center zIndexRange={[20, 0]} style={{ pointerEvents: 'none' }}>
          <div className="flex flex-col items-center gap-1 select-none" style={{ transform: 'translateY(-50%)' }}>
            {running && !isOff && (
              <div className="rounded-full bg-white/95 px-2.5 py-1 text-[11px] font-bold text-slate-700 shadow">
                <span className="inline-block animate-pulse">•••</span>
              </div>
            )}
            {!running && bubble && (
              <div className="max-w-[230px] rounded-2xl bg-white px-3 py-2 text-[12px] leading-snug text-slate-800 shadow-xl" style={{ border: `2px solid ${color}` }}>
                {bubble}
              </div>
            )}
            <div
              className="flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[10.5px] font-bold shadow-lg"
              style={{
                background: isOff ? 'rgba(60,10,10,.9)' : 'rgba(9,14,28,.88)',
                color: isOff ? '#fca5a5' : '#e2e8f0',
                border: `1px solid ${selected ? color : 'rgba(255,255,255,.14)'}`,
              }}
            >
              {isAlarm && <span className="h-2 w-2 rounded-full bg-red-500 animate-ping" />}
              {name.length > 14 ? `${name.slice(0, 13)}…` : name}
              {pending > 0 && <span className="rounded-full bg-amber-400 px-1.5 text-[10px] font-extrabold text-amber-950">{pending}</span>}
            </div>
          </div>
        </Html>
      </group>
    </group>
  );
}
