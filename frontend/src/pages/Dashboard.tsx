import { useEffect, useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from '../utils/api';
import { useAuthStore } from '../store/authStore';
import {
  ExternalLink, AlertTriangle, CheckCircle, XCircle,
  Shield, ShieldOff, ShieldAlert, Gauge, Link as LinkIcon,
  Server, Clock, TrendingUp, Activity, Zap, Globe,
} from 'lucide-react';

interface Project {
  id: number;
  domain: string;
  url: string;
  status: string;
  customer_name?: string;
  health_score?: number;
  broken_links?: any[];
  alerts?: any[];
  server_status?: any;
  performance_data?: any;
  ssl_data?: any;
  last_analyzed_at?: string;
  is_active_client?: boolean | null;
}

/* État réel d'un site : panne détectée par la surveillance > score de santé */
type SiteState = 'critical' | 'warning' | 'healthy';
function siteState(p: Project): SiteState {
  const score = p.health_score ?? 100;
  const st = p.server_status || {};
  const down = st.state === 'down' || st.status === 'inactive';
  if (down || score < 50) return 'critical';
  const sslBad = p.ssl_data && (p.ssl_data.hasSSL === false || p.ssl_data.valid === false);
  if (st.state === 'degraded' || score < 80 || sslBad) return 'warning';
  return 'healthy';
}
const STATE_COLOR: Record<SiteState, string> = { critical: '#ef4444', warning: '#f59e0b', healthy: '#22c55e' };
const STATE_RANK: Record<SiteState, number> = { critical: 0, warning: 1, healthy: 2 };

/* ═══════════════════════════════════════════════════════════════════
   ELECTRIC CIRCUIT CANVAS
═══════════════════════════════════════════════════════════════════ */
type Particle = {
  x: number; y: number;
  dx: number; dy: number;
  speed: number;
  trail: { x: number; y: number }[];
  color: string;
  size: number;
};

function ElectricCanvas({ healthy, total }: { healthy: number; total: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const CELL = 52;
  const allHealthy = healthy === total && total > 0;

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d')!;
    let raf: number;
    let W = 0, H = 0;

    const particles: Particle[] = [];

    /* Colors: cyan-dominant when all healthy, mix of cyan+amber+red when issues */
    const getColor = () => {
      if (allHealthy) return Math.random() > 0.3 ? '#06b6d4' : '#818cf8';
      const r = Math.random();
      if (r < 0.5) return '#06b6d4';
      if (r < 0.75) return '#f59e0b';
      return '#ef4444';
    };

    const resize = () => {
      W = canvas.width  = canvas.offsetWidth;
      H = canvas.height = canvas.offsetHeight;
    };
    resize();
    window.addEventListener('resize', resize);

    const spawn = () => {
      const horiz  = Math.random() > 0.5;
      const cols   = Math.ceil(W / CELL);
      const rows   = Math.ceil(H / CELL);
      const gx     = Math.floor(Math.random() * cols) * CELL;
      const gy     = Math.floor(Math.random() * rows) * CELL;
      const dir    = horiz
        ? { dx: Math.random() > 0.5 ? 1 : -1, dy: 0 }
        : { dx: 0, dy: Math.random() > 0.5 ? 1 : -1 };
      const color  = getColor();
      particles.push({ x: gx, y: gy, ...dir, speed: 1.0 + Math.random() * 1.6, trail: [], color, size: 0.8 + Math.random() * 0.8 });
    };

    const target = Math.min(16, Math.max(8, Math.floor((W * H) / 14000)));
    for (let i = 0; i < target; i++) spawn();

    const draw = () => {
      ctx.clearRect(0, 0, W, H);

      /* ── grid ── */
      ctx.strokeStyle = 'rgba(6,182,212,0.05)';
      ctx.lineWidth = 1;
      for (let x = 0; x <= W + CELL; x += CELL) {
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
      }
      for (let y = 0; y <= H + CELL; y += CELL) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
      }

      /* ── intersection nodes ── */
      for (let x = 0; x <= W + CELL; x += CELL)
        for (let y = 0; y <= H + CELL; y += CELL) {
          ctx.fillStyle = 'rgba(6,182,212,0.10)';
          ctx.beginPath(); ctx.arc(x, y, 1.5, 0, Math.PI * 2); ctx.fill();
        }

      /* ── particles ── */
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];

        p.trail.push({ x: p.x, y: p.y });
        if (p.trail.length > 22) p.trail.shift();

        p.x += p.dx * p.speed;
        p.y += p.dy * p.speed;

        /* random turn at grid intersections */
        const nx = Math.round(p.x / CELL) * CELL;
        const ny = Math.round(p.y / CELL) * CELL;
        if (Math.abs(p.x - nx) < p.speed + 0.5 && Math.abs(p.y - ny) < p.speed + 0.5 && Math.random() < 0.06) {
          if (p.dx !== 0) { p.dx = 0; p.dy = Math.random() > 0.5 ? 1 : -1; }
          else             { p.dy = 0; p.dx = Math.random() > 0.5 ? 1 : -1; }
        }

        /* recycle out-of-bounds */
        if (p.x < -CELL || p.x > W + CELL || p.y < -CELL || p.y > H + CELL) {
          particles.splice(i, 1);
          if (particles.length < target) spawn();
          continue;
        }

        /* trail */
        for (let j = 1; j < p.trail.length; j++) {
          const alpha = (j / p.trail.length) * 0.65;
          ctx.strokeStyle = p.color.replace(')', `,${alpha})`).replace('rgb', 'rgba').replace('#', 'rgba(').replace('rgba(', 'rgba(').replace(p.color, p.color);
          /* simple hex → rgba for our known palette */
          const hexAlpha = (hex: string, a: number) => {
            const r2 = parseInt(hex.slice(1,3),16), g2 = parseInt(hex.slice(3,5),16), b2 = parseInt(hex.slice(5,7),16);
            return `rgba(${r2},${g2},${b2},${a})`;
          };
          ctx.strokeStyle = hexAlpha(p.color, alpha);
          ctx.lineWidth = p.size * 1.2;
          ctx.beginPath();
          ctx.moveTo(p.trail[j-1].x, p.trail[j-1].y);
          ctx.lineTo(p.trail[j].x,   p.trail[j].y);
          ctx.stroke();
        }

        /* glow head */
        const hexToRgb = (hex: string) => {
          const r2=parseInt(hex.slice(1,3),16), g2=parseInt(hex.slice(3,5),16), b2=parseInt(hex.slice(5,7),16);
          return { r:r2, g:g2, b:b2 };
        };
        const { r, g, b } = hexToRgb(p.color);
        const grd = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, 10 * p.size);
        grd.addColorStop(0, `rgba(${r},${g},${b},0.95)`);
        grd.addColorStop(1, `rgba(${r},${g},${b},0)`);
        ctx.fillStyle = grd;
        ctx.beginPath(); ctx.arc(p.x, p.y, 10 * p.size, 0, Math.PI * 2); ctx.fill();
        /* bright core */
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size * 1.6, 0, Math.PI * 2); ctx.fill();
      }

      raf = requestAnimationFrame(draw);
    };
    draw();

    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', resize); };
  }, [allHealthy]);

  return (
    <canvas
      ref={ref}
      className="absolute inset-0 w-full h-full"
      style={{ mixBlendMode: 'screen' }}
    />
  );
}

/* ═══════════════════════════════════════════════════════════════════
   HERO BANNER (admin only)
═══════════════════════════════════════════════════════════════════ */
function HeroBanner({ projects }: { projects: Project[] }) {
  const healthy  = projects.filter((p) => siteState(p) === 'healthy').length;
  const critical = projects.filter((p) => siteState(p) === 'critical').length;
  const allHealthy = healthy === projects.length && projects.length > 0;

  const statusText = projects.length === 0
    ? 'En attente de projets'
    : allHealthy
    ? 'Tous les systèmes opérationnels'
    : critical > 0
    ? `${critical} site${critical > 1 ? 's' : ''} en état critique`
    : 'Surveillance en cours';

  const statusColor = projects.length === 0 ? '#94a3b8'
    : allHealthy ? '#22c55e'
    : critical > 0 ? '#ef4444'
    : '#f59e0b';

  return (
    <div
      className="relative rounded-2xl overflow-hidden mb-8"
      style={{
        background: 'linear-gradient(135deg, #04070f 0%, #080c18 60%, #0d1526 100%)',
        border: '1px solid rgba(6,182,212,0.15)',
        boxShadow: allHealthy
          ? '0 0 40px rgba(34,197,94,0.12), 0 4px 32px rgba(0,0,0,0.5)'
          : '0 0 40px rgba(239,68,68,0.10), 0 4px 32px rgba(0,0,0,0.5)',
        minHeight: '180px',
      }}
    >
      {/* Canvas layer */}
      <ElectricCanvas healthy={healthy} total={projects.length} />

      {/* Radial highlight */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background: `radial-gradient(ellipse at 50% 120%, ${statusColor}18 0%, transparent 65%)`,
        }}
      />

      {/* Content */}
      <div className="relative z-10 p-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
        <div>
          <div className="flex items-center gap-3 mb-1">
            <div
              className="w-2.5 h-2.5 rounded-full animate-ping-slow"
              style={{ backgroundColor: statusColor, boxShadow: `0 0 8px ${statusColor}` }}
            />
            <p className="text-xs font-semibold uppercase tracking-widest" style={{ color: statusColor }}>
              Statut réseau
            </p>
          </div>
          <h2 className="text-2xl sm:text-3xl font-bold text-white mt-1">{statusText}</h2>
          <p className="text-gray-400 text-sm mt-1">
            {projects.length} site{projects.length > 1 ? 's' : ''} surveillé{projects.length > 1 ? 's' : ''} • Disponibilité vérifiée toutes les 2 min · analyse complète toutes les heures
          </p>
        </div>

        <div className="flex items-center gap-4">
          <div className="text-center">
            <p className="text-3xl font-bold text-white">{healthy}</p>
            <p className="text-xs text-green-400 font-medium">Sains</p>
          </div>
          <div className="w-px h-10 bg-white/10" />
          <div className="text-center">
            <p className="text-3xl font-bold text-white">{projects.length - healthy}</p>
            <p className="text-xs text-amber-400 font-medium">À surveiller</p>
          </div>
          <div className="w-px h-10 bg-white/10" />
          <div className="text-center">
            <p className="text-3xl font-bold text-white">{critical}</p>
            <p className="text-xs text-red-400 font-medium">Critiques</p>
          </div>
        </div>
      </div>

      {/* Bottom accent line */}
      <div
        className="absolute bottom-0 left-0 right-0 h-px"
        style={{ background: `linear-gradient(90deg, transparent, ${statusColor}60, transparent)` }}
      />
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════════
   SHARED COMPONENTS
═══════════════════════════════════════════════════════════════════ */
function ScoreBar({ score, label }: { score: number; label: string }) {
  const [animated, setAnimated] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const t = setTimeout(() => setAnimated(true), 100);
    return () => clearTimeout(t);
  }, []);

  const color = score >= 80 ? '#22c55e' : score >= 50 ? '#f59e0b' : '#ef4444';
  const textCls = score >= 80 ? 'text-emerald-400' : score >= 50 ? 'text-amber-400' : 'text-red-400';

  return (
    <div ref={ref}>
      <div className="flex justify-between text-xs mb-1.5">
        <span className="text-gray-500 dark:text-gray-400">{label}</span>
        <span className={`font-bold ${textCls}`}>{score}/100</span>
      </div>
      <div className="score-bar-track">
        <div
          className="score-bar-fill"
          style={{ width: animated ? `${score}%` : '0%', backgroundColor: color }}
        />
      </div>
    </div>
  );
}

function HealthCircle({ score }: { score: number }) {
  const r = 38; const circ = 2 * Math.PI * r;
  const offset = circ - (score / 100) * circ;
  const color = score >= 80 ? '#22c55e' : score >= 50 ? '#f59e0b' : '#ef4444';
  const glow  = score >= 80 ? '0 0 20px rgba(34,197,94,0.4)' : score >= 50 ? '0 0 20px rgba(245,158,11,0.4)' : '0 0 20px rgba(239,68,68,0.4)';

  return (
    <div className="relative inline-flex items-center justify-center" style={{ filter: `drop-shadow(${glow})` }}>
      <svg width="96" height="96" viewBox="0 0 96 96">
        <circle cx="48" cy="48" r={r} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth="8" />
        <circle
          cx="48" cy="48" r={r} fill="none" stroke={color} strokeWidth="8"
          strokeDasharray={circ} strokeDashoffset={offset}
          strokeLinecap="round" transform="rotate(-90 48 48)"
          style={{ transition: 'stroke-dashoffset 1s cubic-bezier(0.16,1,0.3,1)' }}
        />
      </svg>
      <div className="absolute text-center">
        <span className="text-xl font-bold text-white" style={{ color }}>{score}</span>
        <span className="text-[10px] text-gray-500 block">/100</span>
      </div>
    </div>
  );
}

function SSLBadge({ ssl }: { ssl: any }) {
  if (!ssl?.hasSSL)
    return <span className="badge badge-red"><ShieldOff size={11} /> Sans SSL</span>;
  if (!ssl.valid || ssl.daysUntilExpiry < 0)
    return <span className="badge badge-red"><ShieldOff size={11} /> SSL expiré</span>;
  if (ssl.daysUntilExpiry < 30)
    return <span className="badge badge-amber"><ShieldAlert size={11} /> {ssl.daysUntilExpiry}j restants</span>;
  return <span className="badge badge-green"><Shield size={11} /> SSL valide</span>;
}

/* ═══════════════════════════════════════════════════════════════════
   ADMIN DASHBOARD
═══════════════════════════════════════════════════════════════════ */
function AdminDashboard({ projects, hidden }: { projects: Project[]; hidden: number }) {
  const navigate    = useNavigate();
  const healthy     = projects.filter((p) => siteState(p) === 'healthy').length;
  const warning     = projects.filter((p) => siteState(p) === 'warning').length;
  const critical    = projects.filter((p) => siteState(p) === 'critical').length;
  const totalAlerts = projects.reduce((acc, p) => acc + (p.alerts?.length ?? 0), 0);
  const sorted      = [...projects].sort((a, b) => STATE_RANK[siteState(a)] - STATE_RANK[siteState(b)] || (a.health_score ?? 100) - (b.health_score ?? 100));

  const stats = [
    { label: 'Sites gérés', value: projects.length, color: '#06b6d4', icon: Globe, glow: '0 0 20px rgba(6,182,212,0.3)' },
    { label: 'Sains',        value: healthy,          color: '#22c55e', icon: CheckCircle, glow: '0 0 20px rgba(34,197,94,0.3)' },
    { label: 'À surveiller', value: warning,           color: '#f59e0b', icon: AlertTriangle, glow: '0 0 20px rgba(245,158,11,0.3)' },
    { label: `Critiques / ${totalAlerts} alertes`, value: critical, color: '#ef4444', icon: Zap, glow: '0 0 20px rgba(239,68,68,0.3)' },
  ];

  return (
    <div className="animate-fade-in">
      {/* Page header */}
      <div className="mb-6">
        <h1 className="text-3xl font-bold text-gray-900 dark:text-white">Dashboard</h1>
        <p className="text-gray-500 dark:text-gray-400 mt-1 text-sm">
          Vue globale des sites de vos clients actifs
          {hidden > 0 && <> · {hidden} site{hidden > 1 ? 's' : ''} de client{hidden > 1 ? 's' : ''} inactif{hidden > 1 ? 's' : ''} masqué{hidden > 1 ? 's' : ''} (visible{hidden > 1 ? 's' : ''} dans Projects)</>}
        </p>
      </div>

      {/* Electric hero banner */}
      <HeroBanner projects={projects} />

      {/* Stat cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        {stats.map((s, i) => {
          const Icon = s.icon;
          return (
            <div
              key={i}
              className="card relative overflow-hidden animate-slide-in-up"
              style={{ animationDelay: `${i * 0.08}s` }}
            >
              {/* Background glow */}
              <div className="absolute inset-0 opacity-[0.03] rounded-2xl" style={{ background: s.color }} />
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-3xl font-bold" style={{ color: s.color }}>{s.value}</p>
                  <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">{s.label}</p>
                </div>
                <div
                  className="p-2 rounded-xl"
                  style={{ background: `${s.color}18`, boxShadow: s.glow }}
                >
                  <Icon size={18} style={{ color: s.color }} />
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Project grid */}
      {projects.length === 0 ? (
        <div className="card text-center py-16">
          <Globe size={40} className="mx-auto mb-4 text-gray-300 dark:text-gray-600" />
          <p className="text-gray-500 dark:text-gray-400">Aucun projet — ajoutez-en un via l'onglet Projects.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {sorted.map((project, idx) => {
            const score      = project.health_score ?? 100;
            const serverUp   = project.server_status?.status === 'active';
            const brokenCount = project.broken_links?.length ?? 0;
            const accentColor = STATE_COLOR[siteState(project)];

            return (
              <div
                key={project.id}
                className="card cursor-pointer group transition-all duration-300 hover:-translate-y-0.5 animate-slide-in-up"
                style={{
                  animationDelay: `${idx * 0.05}s`,
                  borderColor: `${accentColor}20`,
                  borderWidth: '1px',
                }}
                onClick={() => navigate(`/projects/${project.id}`)}
              >
                {/* Top accent */}
                <div className="h-0.5 -mx-4 sm:-mx-6 -mt-4 sm:-mt-6 mb-4 sm:mb-6 rounded-t-2xl"
                     style={{ background: `linear-gradient(90deg, transparent, ${accentColor}60, transparent)` }} />

                <div className="flex items-start justify-between mb-3">
                  <div className="flex-1 min-w-0">
                    <h3 className="font-semibold text-gray-900 dark:text-white truncate group-hover:text-primary-400 transition-colors">
                      {project.domain}
                    </h3>
                    {project.customer_name && (
                      <p className="text-xs text-gray-400 dark:text-gray-500 truncate">{project.customer_name}</p>
                    )}
                  </div>
                  <a
                    href={project.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    className="ml-2 p-1.5 rounded-lg text-gray-400 hover:text-primary-400 hover:bg-primary-500/10 transition-colors flex-shrink-0"
                  >
                    <ExternalLink size={14} />
                  </a>
                </div>

                {/* Score + badges */}
                <div className="flex items-center justify-between mb-4">
                  <div>
                    <span className="text-xs text-gray-500 dark:text-gray-400 block mb-0.5">Score santé</span>
                    <span className="text-2xl font-bold" style={{ color: accentColor }}>{score}<span className="text-sm text-gray-400">/100</span></span>
                  </div>
                  <div className="flex flex-col items-end gap-1.5">
                    <SSLBadge ssl={project.ssl_data} />
                    <span className={`badge ${serverUp ? 'badge-green' : 'badge-red'}`}>
                      {serverUp ? <CheckCircle size={11} /> : <XCircle size={11} />}
                      {serverUp ? `${project.server_status?.responseTime ?? '?'}ms` : 'Hors ligne'}
                    </span>
                  </div>
                </div>

                {/* Footer */}
                <div className="flex items-center justify-between text-xs text-gray-500 dark:text-gray-500 pt-3 border-t border-gray-100 dark:border-white/[0.06]">
                  <span className={`flex items-center gap-1 ${brokenCount > 0 ? 'text-red-400 font-medium' : 'text-emerald-500'}`}>
                    <LinkIcon size={12} />
                    {brokenCount > 0 ? `${brokenCount} lien(s) cassé(s)` : 'Aucun lien cassé'}
                  </span>
                  {project.last_analyzed_at && (
                    <span className="flex items-center gap-1">
                      <Clock size={11} />
                      {new Date(project.last_analyzed_at).toLocaleString('fr-FR', { day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit' })}
                    </span>
                  )}
                </div>

                {/* Alerts */}
                {project.alerts && project.alerts.length > 0 && (
                  <div className="mt-3 pt-3 border-t border-white/[0.04] space-y-1.5">
                    {project.alerts.slice(0, 2).map((a: any, i: number) => (
                      <p key={i} className="text-xs text-amber-400 flex items-center gap-1.5">
                        <AlertTriangle size={11} className="flex-shrink-0" />
                        <span className="truncate">{a.message || a.type}</span>
                      </p>
                    ))}
                    {project.alerts.length > 2 && (
                      <p className="text-xs text-gray-500">+{project.alerts.length - 2} autre(s)</p>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════════
   CLIENT DASHBOARD
═══════════════════════════════════════════════════════════════════ */
function ClientDashboard({ projects, userName }: { projects: Project[]; userName: string }) {
  const navigate = useNavigate();

  if (projects.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] text-center">
        <div className="p-6 rounded-full mb-6" style={{ background: 'rgba(6,182,212,0.08)', border: '1px solid rgba(6,182,212,0.15)' }}>
          <Activity size={40} className="text-primary-400" />
        </div>
        <h2 className="text-xl font-bold text-gray-900 dark:text-white mb-2">Aucun site configuré</h2>
        <p className="text-gray-500 dark:text-gray-400 text-sm max-w-xs">
          Votre espace est en cours de configuration. Contactez votre administrateur.
        </p>
      </div>
    );
  }

  return (
    <div className="animate-fade-in">
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-gray-900 dark:text-white">Bonjour, {userName} 👋</h1>
        <p className="text-gray-500 dark:text-gray-400 mt-1 text-sm">
          Voici l'état en temps réel de {projects.length > 1 ? 'vos sites' : 'votre site'}
        </p>
      </div>

      <div className="space-y-6">
        {projects.map((project, idx) => {
          const score      = project.health_score ?? 100;
          const ssl        = project.ssl_data ?? {};
          const perf       = project.performance_data ?? {};
          const serverUp   = project.server_status?.status === 'active';
          const brokenCount = project.broken_links?.length ?? 0;

          return (
            <div
              key={project.id}
              className="card animate-slide-in-up"
              style={{ animationDelay: `${idx * 0.1}s` }}
            >
              {/* Header */}
              <div className="flex items-start justify-between mb-6">
                <div>
                  <h2 className="text-xl font-bold text-gray-900 dark:text-white">{project.domain}</h2>
                  <a
                    href={project.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-sm text-primary-500 dark:text-primary-400 hover:underline flex items-center gap-1 mt-0.5"
                  >
                    <ExternalLink size={13} /> {project.url}
                  </a>
                </div>
                <button onClick={() => navigate(`/projects/${project.id}`)} className="btn btn-secondary text-sm">
                  Détails →
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Health circle */}
                <div
                  className="flex flex-col items-center justify-center p-6 rounded-2xl"
                  style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.06)' }}
                >
                  <HealthCircle score={score} />
                  <p className="mt-3 font-semibold text-gray-900 dark:text-white text-center">Score global</p>
                  <p className="text-xs text-gray-500 mt-1 text-center max-w-[140px]">
                    {score >= 80 ? 'Excellent — votre site est en très bonne santé'
                     : score >= 50 ? 'Quelques points à améliorer'
                     : 'Des problèmes nécessitent votre attention'}
                  </p>
                </div>

                {/* Metric cards */}
                <div className="lg:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-4">
                  {[
                    {
                      label: 'Serveur',
                      icon: Server,
                      ok: serverUp,
                      value: serverUp ? 'En ligne' : 'Hors ligne',
                      sub: serverUp && project.server_status?.responseTime ? `${project.server_status.responseTime}ms de réponse` : undefined,
                    },
                    {
                      label: 'Certificat SSL',
                      icon: Shield,
                      ok: ssl.hasSSL && ssl.valid && (ssl.daysUntilExpiry ?? 999) >= 30,
                      warn: ssl.hasSSL && (ssl.daysUntilExpiry ?? 0) >= 0 && (ssl.daysUntilExpiry ?? 0) < 30,
                      value: !ssl.hasSSL ? 'Non sécurisé' : ssl.valid ? 'Sécurisé' : 'Expiré',
                      sub: ssl.hasSSL && ssl.daysUntilExpiry !== undefined
                        ? ssl.daysUntilExpiry > 0 ? `Expire dans ${ssl.daysUntilExpiry} jours` : 'Certificat expiré !'
                        : ssl.hasSSL ? ssl.issuer : 'Pas de certificat HTTPS',
                    },
                    {
                      label: 'Liens',
                      icon: LinkIcon,
                      ok: brokenCount === 0,
                      value: brokenCount === 0 ? 'Parfait' : `${brokenCount} cassé(s)`,
                      sub: brokenCount === 0 ? 'Aucun lien cassé détecté' : 'Des liens retournent des erreurs',
                    },
                  ].map((m, i) => {
                    const Icon = m.icon;
                    const color = m.ok ? '#22c55e' : m.warn ? '#f59e0b' : '#ef4444';
                    const bg    = m.ok ? 'rgba(34,197,94,0.07)' : m.warn ? 'rgba(245,158,11,0.07)' : 'rgba(239,68,68,0.07)';
                    const border = m.ok ? 'rgba(34,197,94,0.2)' : m.warn ? 'rgba(245,158,11,0.2)' : 'rgba(239,68,68,0.2)';
                    return (
                      <div key={i} className="p-4 rounded-xl" style={{ background: bg, border: `1px solid ${border}` }}>
                        <div className="flex items-center gap-2 mb-2">
                          <Icon size={16} style={{ color }} />
                          <span className="text-sm font-medium text-gray-700 dark:text-gray-300">{m.label}</span>
                        </div>
                        <p className="text-base font-bold" style={{ color }}>{m.value}</p>
                        {m.sub && <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5 truncate">{m.sub}</p>}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Lighthouse scores */}
              {Object.keys(perf).length > 0 && (
                <div className="mt-6 pt-6 border-t border-gray-200 dark:border-white/[0.06]">
                  <div className="flex items-center gap-2 mb-4">
                    <Gauge size={16} className="text-primary-400" />
                    <h3 className="font-semibold text-gray-900 dark:text-white text-sm">Scores de qualité Google Lighthouse</h3>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    {perf.performance  !== undefined && <ScoreBar score={perf.performance}  label="Performance" />}
                    {perf.accessibility !== undefined && <ScoreBar score={perf.accessibility} label="Accessibilité" />}
                    {perf.seo           !== undefined && <ScoreBar score={perf.seo}           label="SEO" />}
                    {perf.bestPractices !== undefined && <ScoreBar score={perf.bestPractices} label="Bonnes pratiques" />}
                  </div>
                  {(perf.loadTime || perf.timeToInteractive || perf.pageSize) && (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mt-4">
                      {perf.loadTime           && <div className="text-center p-3 rounded-xl" style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.06)' }}><p className="text-xs text-gray-400">Chargement</p><p className="text-lg font-bold text-white">{perf.loadTime}s</p></div>}
                      {perf.timeToInteractive  && <div className="text-center p-3 rounded-xl" style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.06)' }}><p className="text-xs text-gray-400">Interactivité</p><p className="text-lg font-bold text-white">{perf.timeToInteractive}s</p></div>}
                      {perf.pageSize           && <div className="text-center p-3 rounded-xl" style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.06)' }}><p className="text-xs text-gray-400">Poids page</p><p className="text-lg font-bold text-white">{perf.pageSize} KB</p></div>}
                    </div>
                  )}
                </div>
              )}

              {/* Active alerts */}
              {project.alerts && project.alerts.length > 0 && (
                <div className="mt-4 pt-4 border-t border-gray-200 dark:border-white/[0.06]">
                  <div className="flex items-center gap-2 mb-3">
                    <AlertTriangle size={14} className="text-amber-400" />
                    <h3 className="text-sm font-semibold text-gray-900 dark:text-white">{project.alerts.length} alerte(s) active(s)</h3>
                  </div>
                  <div className="space-y-2">
                    {project.alerts.map((alert: any, i: number) => {
                      const sev = alert.severity;
                      const bg  = sev === 'critical' ? 'rgba(239,68,68,0.1)' : sev === 'high' ? 'rgba(234,88,12,0.1)' : 'rgba(245,158,11,0.1)';
                      const col = sev === 'critical' ? 'text-red-400' : sev === 'high' ? 'text-orange-400' : 'text-amber-400';
                      return (
                        <div key={i} className={`px-3 py-2 rounded-xl text-sm ${col}`} style={{ background: bg }}>
                          {alert.message}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Footer */}
              <div className="mt-4 pt-3 border-t border-gray-100 dark:border-white/[0.04] flex items-center justify-between text-xs text-gray-400">
                <span className="flex items-center gap-1"><TrendingUp size={12} /> Analyse automatique toutes les heures</span>
                {project.last_analyzed_at && (
                  <span className="flex items-center gap-1">
                    <Clock size={12} />
                    {new Date(project.last_analyzed_at).toLocaleString('fr-FR', { day:'2-digit', month:'2-digit', year:'2-digit', hour:'2-digit', minute:'2-digit' })}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════════
   ROOT
═══════════════════════════════════════════════════════════════════ */
export default function Dashboard() {
  const { user }    = useAuthStore();
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading]   = useState(true);

  useEffect(() => {
    axios.get('/api/projects')
      .then((r) => setProjects(r.data.projects ?? []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center h-64 gap-4">
        <div
          className="w-12 h-12 rounded-full border-2 border-primary-500/30 border-t-primary-500 animate-spin"
          style={{ boxShadow: '0 0 20px rgba(6,182,212,0.3)' }}
        />
        <p className="text-sm text-gray-400 animate-pulse">Chargement des données…</p>
      </div>
    );
  }

  if (user?.role === 'client') {
    return <ClientDashboard projects={projects} userName={user.name} />;
  }

  // seuls les sites des clients actifs comptent (un client passé en inactif n'est plus suivi)
  const active = projects.filter((p) => p.is_active_client !== false);
  return <AdminDashboard projects={active} hidden={projects.length - active.length} />;
}
