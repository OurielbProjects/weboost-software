import { useEffect, useMemo, useRef } from 'react';

// ============================================================
//  Le bureau Weboost, vu de dessus : accueil (Noa), salle de réunion
//  (agents clients autour de la table), bureaux d'Ezra et de Max, coin café.
//  Les agents se promènent, vont chercher un café, reviennent à leur place.
//  Les positions sont mises à jour directement dans le SVG (pas de re-rendu React).
// ============================================================

export interface SceneAgent {
  id: number;
  name: string;
  type: 'secretary' | 'client' | 'accounting' | 'marketing' | 'design' | 'ads' | 'seo' | 'social';
  color: string;
  pending_count: number;
}

interface Props {
  agents: SceneAgent[];
  selectedId?: number;
  running: boolean;
  speech?: string;
  onSelect: (id: number) => void;
}

type Pt = { x: number; y: number };

interface Actor {
  id: number;
  x: number;
  y: number;
  home: Pt;
  path: Pt[];
  back: Pt[];
  wait: number;
  atHome: boolean;
  walking: boolean;
  flip: boolean;
  plan: () => Pt[];
}

const SPEED = 48; // px / s
const TABLE = { cx: 292, cy: 215, rx: 170, ry: 62 };
const RING = { rx: 245, ry: 125 };

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

function ringPt(a: number): Pt {
  return {
    x: clamp(TABLE.cx + RING.rx * Math.cos(a), 52, 535),
    y: clamp(TABLE.cy + RING.ry * Math.sin(a), 92, 360),
  };
}
// chemin le long de l'anneau autour de la table (évite de traverser la table)
function ringPath(a0: number, a1: number): Pt[] {
  let d = a1 - a0;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  const n = Math.max(1, Math.ceil(Math.abs(d) / 0.3));
  const pts: Pt[] = [];
  for (let i = 0; i <= n; i++) pts.push(ringPt(a0 + (d * i) / n));
  return pts;
}
const cafeSpot = (): Pt => ({ x: rand(660, 935), y: rand(518, 540) });

// Places autour de la table : une rangée derrière, une rangée devant
function seatsFor(n: number) {
  const top = Math.ceil(n / 2);
  const bottom = n - top;
  const row = (k: number, y: number) => {
    const gap = k > 1 ? Math.min(95, 300 / (k - 1)) : 0;
    return Array.from({ length: k }, (_, i) => ({ x: TABLE.cx + (i - (k - 1) / 2) * gap, y, tagUp: gap < 90 && i % 2 === 1 }));
  };
  return [...row(top, TABLE.cy - TABLE.ry + 14), ...row(bottom, TABLE.cy + TABLE.ry + 22)].map((p) => ({
    ...p,
    a: Math.atan2((p.y - TABLE.cy) / RING.ry, (p.x - TABLE.cx) / RING.rx),
  }));
}

// Un agent à cet endroit est-il caché en partie par un meuble ?
function isBehind(p: Pt) {
  if (p.x > 24 && p.x < 560 && p.y < 380) return p.y < TABLE.cy; // table de réunion
  if (p.x > 690 && p.x < 870 && p.y <= 131 && p.y > 24) return true; // bureau Ezra
  if (p.x > 690 && p.x < 870 && p.y <= 351 && p.y > 240) return true; // bureau Max
  if (p.x > 195 && p.x < 425 && p.y <= 512 && p.y > 404) return true; // accueil
  return false;
}

// ---------- un robot (pieds en 0,0) ----------
function Bot({ color }: { color: string }) {
  return (
    <>
      <ellipse cx="0" cy="0" rx="15" ry="4.5" fill="#000" opacity="0.35" />
      <g className="legs">
        <rect className="leg leg-l" x="-9" y="-15" width="7" height="15" rx="3" fill="#94a3b8" />
        <rect className="leg leg-r" x="2" y="-15" width="7" height="15" rx="3" fill="#94a3b8" />
      </g>
      <g className="bob">
        <rect className="arm arm-l" x="-21" y="-36" width="6" height="16" rx="3" fill={color} opacity="0.85" />
        <rect className="arm arm-r" x="15" y="-36" width="6" height="16" rx="3" fill={color} opacity="0.85" />
        <rect x="-15" y="-39" width="30" height="26" rx="9" fill={color} />
        <rect x="-8" y="-31" width="16" height="9" rx="3" fill="#0b1220" opacity="0.22" />
        <line x1="0" y1="-66" x2="0" y2="-74" stroke={color} strokeWidth="2.5" />
        <circle className="light" cx="0" cy="-76" r="3.2" fill={color} />
        <rect x="-17" y="-67" width="34" height="29" rx="11" fill={color} />
        <rect x="-12.5" y="-61" width="25" height="16" rx="6" fill="#0b1220" />
        <g className="eyes">
          <circle cx="-5" cy="-53" r="2.8" fill="#fff" />
          <circle cx="5" cy="-53" r="2.8" fill="#fff" />
        </g>
      </g>
    </>
  );
}

const CSS = `
.ag { cursor: pointer; }
.ag:focus { outline: none; }
.ag:focus-visible .sel { stroke-width: 3; }
.ag .bob { animation: ag-bob 2.8s ease-in-out infinite; }
.ag.walking .bob { animation: ag-walkbob .42s ease-in-out infinite; }
.ag .leg { transform-box: fill-box; transform-origin: 50% 0; }
.ag.walking .leg-l { animation: ag-step .42s ease-in-out infinite; }
.ag.walking .leg-r { animation: ag-step .42s ease-in-out infinite reverse; }
.ag .arm { transform-box: fill-box; transform-origin: 50% 0; }
.ag.walking .arm-l { animation: ag-step .42s ease-in-out infinite reverse; }
.ag.walking .arm-r { animation: ag-step .42s ease-in-out infinite; }
.ag .eyes { transform-box: fill-box; transform-origin: center; animation: ag-blink 5s infinite; }
.ag .light { animation: ag-glow 2.2s ease-in-out infinite; }
.ag .sel { animation: ag-ring 1.6s ease-in-out infinite; transform-box: fill-box; transform-origin: center; }
.ag .dots circle { animation: ag-dot 1.2s infinite; }
.ag .dots circle:nth-child(2) { animation-delay: .2s; }
.ag .dots circle:nth-child(3) { animation-delay: .4s; }
.screen-bar { animation: ag-bar 3s ease-in-out infinite; transform-box: fill-box; transform-origin: 50% 100%; }
.steam { animation: ag-steam 3s ease-in-out infinite; }
@keyframes ag-bob { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-1.5px) } }
@keyframes ag-walkbob { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-3px) } }
@keyframes ag-step { 0%,100% { transform: rotate(18deg) } 50% { transform: rotate(-18deg) } }
@keyframes ag-blink { 0%,92%,100% { transform: scaleY(1) } 95% { transform: scaleY(.1) } }
@keyframes ag-glow { 0%,100% { opacity: 1 } 50% { opacity: .35 } }
@keyframes ag-ring { 0%,100% { transform: scale(1); opacity: 1 } 50% { transform: scale(1.15); opacity: .55 } }
@keyframes ag-dot { 0%,100% { opacity: .25 } 50% { opacity: 1 } }
@keyframes ag-bar { 0%,100% { transform: scaleY(1) } 50% { transform: scaleY(.55) } }
@keyframes ag-steam { 0% { opacity: 0; transform: translateY(0) } 40% { opacity: .7 } 100% { opacity: 0; transform: translateY(-10px) } }
@media (prefers-reduced-motion: reduce) {
  .ag *, .screen-bar, .steam { animation: none !important; }
}
`;

function splitLines(text: string, max = 30, lines = 2) {
  const words = text.replace(/\s+/g, ' ').trim().split(' ');
  const out: string[] = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > max) {
      if (cur) out.push(cur);
      cur = w;
      if (out.length === lines) break;
    } else cur = (cur + ' ' + w).trim();
  }
  if (out.length < lines && cur) out.push(cur);
  if (out.length === lines && words.join(' ').length > out.join(' ').length) out[lines - 1] = out[lines - 1].replace(/.{0,2}$/, '…');
  return out.slice(0, lines);
}

export default function OfficeScene({ agents, selectedId, running, speech, onSelect }: Props) {
  const actors = useRef(new Map<number, Actor>());
  // chaque agent est dessiné deux fois (derrière / devant les meubles) ; on n'affiche que la bonne copie
  const els = useRef(new Map<string, SVGGElement>());
  const bodies = useRef(new Map<string, SVGGElement>());
  const bubbles = useRef(new Map<string, SVGGElement>());
  const runningRef = useRef(running);
  const hourRef = useRef<SVGLineElement>(null);
  const minRef = useRef<SVGLineElement>(null);
  runningRef.current = running;

  const key = agents.map((a) => `${a.id}:${a.type}`).join(',');
  const clients = useMemo(() => agents.filter((a) => a.type === 'client'), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const seats = useMemo(() => seatsFor(clients.length), [clients.length]);

  // Place de chaque agent + ses promenades possibles
  const layout = useMemo(() => {
    const map = new Map<number, { home: Pt; plan: () => Pt[]; tagUp?: boolean }>();
    clients.forEach((c, i) => {
      const s = seats[i];
      const out = ringPt(s.a);
      map.set(c.id, {
        home: { x: s.x, y: s.y },
        tagUp: s.tagUp,
        plan: () => {
          if (Math.random() < 0.18) {
            return [...ringPath(s.a, 0.71), { x: 548, y: 330 }, { x: 590, y: 330 }, { x: 590, y: 500 }, cafeSpot()];
          }
          return [out, ...ringPath(s.a, s.a + rand(-0.8, 0.8)).slice(1)];
        },
      });
    });
    // vue 2D de secours : les experts travaillent près de l'accueil
    ['design', 'ads', 'seo', 'social'].forEach((t, i) => {
      const a = agents.find((x) => x.type === t);
      if (!a) return;
      const home = { x: 140 + i * 48, y: 462 };
      map.set(a.id, { home, plan: () => [{ x: home.x, y: 470 }, { x: rand(130, 300), y: rand(445, 480) }] });
    });
    for (const a of agents) {
      if (a.type === 'secretary') {
        map.set(a.id, {
          home: { x: 310, y: 506 },
          plan: () => Math.random() < 0.25
            ? [{ x: 310, y: 470 }, { x: 500, y: 470 }, { x: 590, y: 478 }, { x: 590, y: 505 }, cafeSpot()]
            : [{ x: 310, y: 470 }, { x: rand(140, 480), y: rand(440, 482) }],
        });
      }
      if (a.type === 'accounting') {
        map.set(a.id, {
          home: { x: 780, y: 112 },
          plan: () => Math.random() < 0.3
            ? [{ x: 892, y: 112 }, { x: 892, y: 182 }, { x: 640, y: 182 }, { x: 590, y: 182 }, { x: 590, y: 505 }, cafeSpot()]
            : [{ x: 892, y: 112 }, { x: 892, y: 168 }, { x: rand(650, 945), y: rand(160, 205) }],
        });
      }
      if (a.type === 'marketing') {
        map.set(a.id, {
          home: { x: 780, y: 332 },
          plan: () => Math.random() < 0.3
            ? [{ x: 892, y: 332 }, { x: 892, y: 402 }, { x: 640, y: 402 }, { x: 590, y: 402 }, { x: 590, y: 505 }, cafeSpot()]
            : [{ x: 892, y: 332 }, { x: 892, y: 390 }, { x: rand(650, 900), y: rand(382, 425) }],
        });
      }
    }
    return map;
  }, [key, clients, seats]); // eslint-disable-line react-hooks/exhaustive-deps

  // (Re)crée les acteurs quand la liste change, sans téléporter ceux qui existent déjà
  useEffect(() => {
    const next = new Map<number, Actor>();
    layout.forEach((l, id) => {
      const prev = actors.current.get(id);
      next.set(id, prev
        ? { ...prev, home: l.home, plan: l.plan }
        : { id, x: l.home.x, y: l.home.y, home: l.home, path: [], back: [], wait: rand(1, 9), atHome: true, walking: false, flip: false, plan: l.plan });
    });
    actors.current = next;
  }, [layout]);

  // Boucle d'animation
  useEffect(() => {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let raf = 0;
    let last = performance.now();
    let lastClock = 0;

    const draw = (a: Actor) => {
      const behind = isBehind(a);
      for (const layer of ['b', 'f']) {
        const k = `${a.id}-${layer}`;
        const el = els.current.get(k);
        if (!el) continue;
        const visible = (layer === 'b') === behind;
        el.style.display = visible ? '' : 'none';
        if (!visible) continue;
        el.setAttribute('transform', `translate(${a.x.toFixed(1)} ${a.y.toFixed(1)})`);
        el.classList.toggle('walking', a.walking);
        bodies.current.get(k)?.setAttribute('transform', a.flip ? 'scale(-1 1)' : '');
        const b = bubbles.current.get(k);
        if (b) {
          const w = Number(b.dataset.w || 0);
          const h = Number(b.dataset.h || 0);
          const dx = clamp(0, 8 - (a.x - w / 2), 992 - (a.x + w / 2));
          const dy = a.y < 175 ? 26 : -100 - h;
          b.setAttribute('transform', `translate(${dx.toFixed(1)} ${dy})`);
        }
      }
    };

    const tick = (t: number) => {
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      actors.current.forEach((a) => {
        if (a.path.length) {
          const p = a.path[0];
          const dx = p.x - a.x;
          const dy = p.y - a.y;
          const d = Math.hypot(dx, dy);
          const s = SPEED * dt;
          if (d <= s) {
            a.x = p.x; a.y = p.y; a.path.shift();
            if (!a.path.length) a.wait = a.atHome ? rand(6, 16) : rand(2.5, 6);
          } else {
            a.x += (dx / d) * s; a.y += (dy / d) * s;
            if (Math.abs(dx) > 0.4) a.flip = dx < 0;
          }
          a.walking = a.path.length > 0;
        } else {
          a.walking = false;
          a.wait -= runningRef.current && !a.atHome ? 99 : dt;
          if (a.wait <= 0) {
            if (!a.atHome) {
              a.path = [...a.back];
              a.atHome = true;
            } else if (!runningRef.current && Math.random() < 0.55) {
              const r = a.plan();
              a.path = r;
              a.back = [...r.slice(0, -1).reverse(), a.home];
              a.atHome = false;
            } else {
              a.wait = rand(4, 10);
            }
          }
        }
        if (!a.walking && a.atHome) a.flip = false;
        draw(a);
      });
      if (t - lastClock > 1000) {
        lastClock = t;
        const now = new Date();
        const m = now.getMinutes() * 6;
        const h = (now.getHours() % 12) * 30 + now.getMinutes() / 2;
        hourRef.current?.setAttribute('transform', `rotate(${h} 518 420)`);
        minRef.current?.setAttribute('transform', `rotate(${m} 518 420)`);
      }
      raf = requestAnimationFrame(tick);
    };

    if (reduce) {
      actors.current.forEach(draw);
      const now = new Date();
      hourRef.current?.setAttribute('transform', `rotate(${(now.getHours() % 12) * 30 + now.getMinutes() / 2} 518 420)`);
      minRef.current?.setAttribute('transform', `rotate(${now.getMinutes() * 6} 518 420)`);
      return;
    }
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [layout]);

  const renderAgent = (a: SceneAgent, layer: 'b' | 'f') => {
    const k = `${a.id}-${layer}`;
    const l = layout.get(a.id);
    if (!l) return null;
    const actor = actors.current.get(a.id);
    const pos = actor ? { x: actor.x, y: actor.y } : l.home;
    const shown = isBehind(pos) === (layer === 'b');
    const selected = a.id === selectedId;
    const lines = selected && speech ? splitLines(speech) : [];
    const bw = Math.max(...lines.map((s) => s.length), 0) * 6.3 + 22;
    const bh = lines.length * 15 + 14;
    const tag = a.name.length > 13 ? a.name.slice(0, 12) + '…' : a.name;
    const tw = tag.length * 6.4 + 14;
    return (
      <g
        key={k}
        className="ag"
        role="button"
        tabIndex={0}
        aria-label={`${a.name}${a.pending_count ? `, ${a.pending_count} à valider` : ''}`}
        transform={`translate(${pos.x} ${pos.y})`}
        style={{ display: shown ? undefined : 'none' }}
        ref={(el) => { if (el) els.current.set(k, el); else els.current.delete(k); }}
        onClick={() => onSelect(a.id)}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(a.id); } }}
      >
        <rect x="-24" y="-82" width="48" height="86" fill="transparent" />
        {selected && <ellipse className="sel" cx="0" cy="0" rx="22" ry="7" fill="none" stroke={a.color} strokeWidth="2" />}
        <g ref={(el) => { if (el) bodies.current.set(k, el); else bodies.current.delete(k); }}>
          <Bot color={a.color} />
        </g>
        <g transform={`translate(0 ${l.tagUp ? -110 : -95})`}>
          <rect x={-tw / 2} y="-9" width={tw} height="17" rx="8.5" fill="#0b1220" opacity="0.88" stroke={selected ? a.color : 'rgba(255,255,255,0.12)'} />
          <text x="0" y="3.5" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#e2e8f0">{tag}</text>
        </g>
        {a.pending_count > 0 && (
          <g transform="translate(19 -70)">
            <circle r="9" fill="#f59e0b" stroke="#0b1220" strokeWidth="2" />
            <text y="3.5" textAnchor="middle" fontSize="10" fontWeight="800" fill="#1f1300">{a.pending_count}</text>
          </g>
        )}
        {running && (
          <g className="dots" transform="translate(0 -122)">
            <rect x="-20" y="-9" width="40" height="18" rx="9" fill="#e2e8f0" />
            <circle cx="-8" r="2.6" fill="#0b1220" /><circle cx="0" r="2.6" fill="#0b1220" /><circle cx="8" r="2.6" fill="#0b1220" />
          </g>
        )}
        {!running && lines.length > 0 && (
          <g
            ref={(el) => { if (el) bubbles.current.set(k, el); else bubbles.current.delete(k); }}
            data-w={bw}
            data-h={bh}
            transform={`translate(0 ${pos.y < 175 ? 26 : -100 - bh})`}
          >
            <rect x={-bw / 2} y="0" width={bw} height={bh} rx="10" fill="#f8fafc" stroke={a.color} strokeWidth="1.5" />
            {lines.map((s, i) => (
              <text key={i} x="0" y={20 + i * 15} textAnchor="middle" fontSize="11" fill="#0f172a">{s}</text>
            ))}
          </g>
        )}
      </g>
    );
  };


  return (
    <svg viewBox="0 0 1000 640" className="w-full h-auto block select-none" role="img" aria-label="Le bureau des agents Weboost">
      <style>{CSS}</style>
      <defs>
        <pattern id="tiles" width="40" height="40" patternUnits="userSpaceOnUse">
          <rect width="40" height="40" fill="#0c1527" />
          <path d="M40 0H0V40" fill="none" stroke="#13203a" strokeWidth="1" />
        </pattern>
        <pattern id="wood" width="60" height="14" patternUnits="userSpaceOnUse">
          <rect width="60" height="14" fill="#101b33" />
          <path d="M0 13.5H60M30 0V14" stroke="#15233f" strokeWidth="1" />
        </pattern>
        <radialGradient id="lamp" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#22d3ee" stopOpacity="0.10" />
          <stop offset="100%" stopColor="#22d3ee" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* ---------- sols ---------- */}
      <rect x="10" y="10" width="980" height="620" rx="18" fill="url(#tiles)" />
      <rect x="24" y="24" width="536" height="356" fill="url(#wood)" />
      <rect x="620" y="24" width="356" height="196" fill="url(#wood)" />
      <rect x="620" y="240" width="356" height="200" fill="url(#wood)" />
      <rect x="620" y="460" width="356" height="156" fill="#0e1a30" />
      <ellipse cx={TABLE.cx} cy={TABLE.cy + 8} rx="235" ry="120" fill="#13254a" opacity="0.7" />
      <ellipse cx="300" cy="500" rx="230" ry="95" fill="url(#lamp)" />

      {/* ---------- murs ---------- */}
      <path d="M270 630 H14 V14 H986 V630 H350" fill="none" stroke="#1d2b4b" strokeWidth="9" strokeLinejoin="round" />
      <g stroke="#38bdf8" strokeOpacity="0.45" strokeWidth="4" fill="none" strokeLinecap="round">
        <path d="M560 18 V305 M560 355 V380 H470 M400 380 H18" />
      </g>
      <g stroke="#2a3b63" strokeWidth="6" fill="none" strokeLinecap="round">
        <path d="M620 18 V160 M620 205 V220 H986" />
        <path d="M620 240 H986 M620 240 V380 M620 425 V440 H986" />
        <path d="M620 460 H986" />
      </g>
      {/* fenêtres */}
      <g stroke="#7dd3fc" strokeOpacity="0.5" strokeWidth="3">
        <path d="M17 70 V150 M17 190 V270 M983 50 V120 M983 280 V360 M120 17 H200 M700 17 H780 M880 17 H950" />
      </g>

      {/* ---------- étiquettes des pièces ---------- */}
      <g fontSize="10.5" fontWeight="800" letterSpacing="1.6" fill="#64748b">
        <text x="40" y="370">SALLE DE RÉUNION · CLIENTS</text>
        <text x="636" y="210">COMPTA · EZRA</text>
        <text x="636" y="430">MARKETING · MAX</text>
        <text x="636" y="606">COIN CAFÉ</text>
        <text x="40" y="606">ACCUEIL</text>
      </g>

      {/* ---------- déco salle de réunion ---------- */}
      <rect x="40" y="30" width="120" height="22" rx="3" fill="#0b1220" stroke="#334155" />
      <polyline points="48,46 66,38 84,42 102,34 120,40 150,33" fill="none" stroke="#22d3ee" strokeWidth="2" />
      <g transform="translate(520 52)"><circle r="16" fill="#14532d" /><circle cx="-6" cy="-5" r="9" fill="#16a34a" /><circle cx="7" cy="-2" r="8" fill="#22c55e" /><circle cx="0" cy="6" r="7" fill="#15803d" /></g>
      <g transform="translate(52 340)"><circle r="15" fill="#14532d" /><circle cx="-5" cy="-4" r="8" fill="#16a34a" /><circle cx="6" cy="-1" r="7" fill="#22c55e" /></g>

      {/* ---------- déco bureau Ezra ---------- */}
      <rect x="935" y="36" width="32" height="52" rx="3" fill="#1e293b" stroke="#334155" />
      <path d="M939 52H963M939 68H963" stroke="#475569" />
      <rect x="650" y="34" width="70" height="40" rx="4" fill="#0b1220" stroke="#334155" />
      <text x="685" y="60" textAnchor="middle" fontSize="18" fontWeight="800" fill="#fbbf24">₪</text>
      <g transform="translate(948 196)"><circle r="12" fill="#14532d" /><circle cx="-4" cy="-3" r="7" fill="#16a34a" /><circle cx="5" cy="-1" r="6" fill="#22c55e" /></g>

      {/* ---------- déco bureau Max ---------- */}
      <rect x="650" y="252" width="70" height="40" rx="4" fill="#0b1220" stroke="#334155" />
      <circle cx="685" cy="268" r="8" fill="#fde047" opacity="0.9" />
      <rect x="681" y="277" width="8" height="6" rx="1.5" fill="#94a3b8" />
      <circle cx="935" cy="300" r="22" fill="#7f1d1d" opacity="0.8" />
      <circle cx="930" cy="295" r="14" fill="#b91c1c" opacity="0.8" />

      {/* ---------- accueil ---------- */}
      <rect x="50" y="530" width="120" height="44" rx="12" fill="#1e3a5f" />
      <rect x="56" y="536" width="108" height="20" rx="8" fill="#27507f" />
      <rect x="88" y="580" width="44" height="18" rx="5" fill="#334155" />
      <g transform="translate(518 420)">
        <circle r="17" fill="#0b1220" stroke="#64748b" strokeWidth="2" />
        <circle r="1.8" fill="#e2e8f0" />
      </g>
      <line ref={hourRef} x1="518" y1="420" x2="518" y2="410" stroke="#e2e8f0" strokeWidth="2.5" strokeLinecap="round" />
      <line ref={minRef} x1="518" y1="420" x2="518" y2="406" stroke="#22d3ee" strokeWidth="1.8" strokeLinecap="round" />
      <rect x="275" y="604" width="70" height="20" rx="4" fill="#0f2a3d" stroke="#22d3ee" strokeOpacity="0.35" />
      <text x="310" y="618" textAnchor="middle" fontSize="9" fontWeight="800" letterSpacing="1.5" fill="#22d3ee">WELCOME</text>
      <g transform="translate(530 590)"><circle r="14" fill="#14532d" /><circle cx="-5" cy="-4" r="8" fill="#16a34a" /><circle cx="6" cy="-1" r="7" fill="#22c55e" /></g>

      {/* ---------- coin café ---------- */}
      <rect x="640" y="468" width="300" height="26" rx="5" fill="#1e293b" stroke="#334155" />
      <rect x="652" y="458" width="28" height="30" rx="4" fill="#475569" />
      <rect x="658" y="466" width="16" height="8" rx="2" fill="#0b1220" />
      <path className="steam" d="M666 452 q4 -6 0 -12" stroke="#cbd5e1" strokeWidth="2" fill="none" />
      <rect x="940" y="464" width="26" height="42" rx="4" fill="#cbd5e1" opacity="0.85" />
      <circle cx="730" cy="592" r="16" fill="#334155" /><circle cx="860" cy="592" r="16" fill="#334155" />
      <circle cx="704" cy="592" r="6" fill="#1e293b" /><circle cx="756" cy="592" r="6" fill="#1e293b" />
      <circle cx="834" cy="592" r="6" fill="#1e293b" /><circle cx="886" cy="592" r="6" fill="#1e293b" />

      {clients.length === 0 && (
        <text x={TABLE.cx} y={TABLE.cy - 90} textAnchor="middle" fontSize="13" fill="#94a3b8">Ajoute des clients actifs : chacun aura son agent ici.</text>
      )}

      {/* ---------- agents derrière le mobilier ---------- */}
      {agents.map((a) => renderAgent(a, 'b'))}

      {/* ---------- mobilier devant ---------- */}
      <ellipse cx={TABLE.cx} cy={TABLE.cy + 6} rx={TABLE.rx} ry={TABLE.ry} fill="#000" opacity="0.25" />
      <ellipse cx={TABLE.cx} cy={TABLE.cy} rx={TABLE.rx} ry={TABLE.ry} fill="#5b4632" stroke="#7c5f43" strokeWidth="3" />
      <ellipse cx={TABLE.cx} cy={TABLE.cy - 4} rx={TABLE.rx - 22} ry={TABLE.ry - 18} fill="#6b5239" />
      <rect x={TABLE.cx - 26} y={TABLE.cy - 12} width="52" height="20" rx="3" fill="#0b1220" opacity="0.85" />
      <text x={TABLE.cx} y={TABLE.cy + 2} textAnchor="middle" fontSize="8" fontWeight="800" fill="#22d3ee">WEBOOST</text>

      {/* bureau Ezra */}
      <rect x="700" y="98" width="160" height="32" rx="5" fill="#3b2f25" />
      <rect x="700" y="98" width="160" height="12" rx="5" fill="#5b4632" />
      <rect x="826" y="74" width="30" height="24" rx="3" fill="#0b1220" stroke="#475569" />
      <rect className="screen-bar" x="831" y="84" width="5" height="10" fill="#fbbf24" />
      <rect className="screen-bar" x="839" y="80" width="5" height="14" fill="#4ade80" style={{ animationDelay: '.6s' }} />
      <rect className="screen-bar" x="847" y="86" width="5" height="8" fill="#f87171" style={{ animationDelay: '1.2s' }} />
      {/* bureau Max */}
      <rect x="700" y="318" width="160" height="32" rx="5" fill="#3b2f25" />
      <rect x="700" y="318" width="160" height="12" rx="5" fill="#5b4632" />
      <rect x="826" y="294" width="30" height="24" rx="3" fill="#0b1220" stroke="#475569" />
      <polyline points="830,313 836,308 842,310 850,300" fill="none" stroke="#f87171" strokeWidth="2" />
      {/* accueil */}
      <path d="M205 498 Q310 478 415 498 L415 528 Q310 510 205 528 Z" fill="#164e63" stroke="#22d3ee" strokeOpacity="0.5" strokeWidth="2" />
      <text x="310" y="516" textAnchor="middle" fontSize="11" fontWeight="800" letterSpacing="2" fill="#67e8f9">WEBOOST</text>

      {/* ---------- agents devant ---------- */}
      {agents.map((a) => renderAgent(a, 'f'))}
    </svg>
  );
}
