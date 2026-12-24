import { Suspense, useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Environment, Lightformer, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import Robot3D, { RobotState } from './Robot3D';
import { OfficeSet, P2, rand, clientSeats, prisonSpots, planFor } from './layout';

// ============================================================
//  Le bureau Weboost en 3D
//  Accueil (Noa) · salle de réunion des clients · bureaux d'Ezra et de Max · coin café ·
//  salle des agents déconnectés (clients inactifs).
//  Les robots se déplacent par des chemins prévus (portes, couloir) et reviennent à leur place.
// ============================================================

export interface OfficeAgent {
  id: number;
  name: string;
  type: 'secretary' | 'client' | 'accounting' | 'marketing' | 'design' | 'ads' | 'seo' | 'social';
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

const SPEED = 1.7; // m/s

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
  const DIR = useMemo(() => new THREE.Vector3(0, 17, 19).normalize(), []);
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
    active.forEach((a, i) => { const p = planFor('client', seats[i]); m.set(a.id, { ...p, homeYaw: 0, lift: i % 2 ? 0.6 : 0 }); });
    off.forEach((a, i) => m.set(a.id, { home: cells[i], plan: null, homeYaw: rand(-0.6, 0.6), lift: i % 2 ? 0.55 : -0.35 }));
    agents.filter((a) => a.type !== 'client' && a.enabled).forEach((a) => { const p = planFor(a.type); m.set(a.id, { ...p, homeYaw: 0 }); });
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
      <color attach="background" args={['#070d1d']} />
      <fog attach="fog" args={['#070d1d', 45, 90]} />
      <hemisphereLight args={['#eef4ff', '#1b2440', 1.35]} />
      <ambientLight intensity={0.55} />
      <directionalLight
        position={[9, 18, 12]}
        intensity={1.9}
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

      <OfficeSet
        hasPrisoners={agents.some((a) => !a.enabled)}
        counts={{
          team: agents.filter((a) => a.type === 'client' && a.enabled).reduce((t, a) => t + a.pending_count, 0),
          ezra: agents.filter((a) => a.type === 'accounting').reduce((t, a) => t + a.pending_count, 0),
          max: agents.filter((a) => a.type === 'marketing').reduce((t, a) => t + a.pending_count, 0),
          experts: agents.filter((a) => ['design', 'ads', 'seo', 'social'].includes(a.type)).reduce((t, a) => t + a.pending_count, 0),
          off: agents.filter((a) => !a.enabled).length,
        }}
      />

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
