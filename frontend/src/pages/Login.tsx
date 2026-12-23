import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '../store/authStore';
import { Eye, EyeOff, Zap } from 'lucide-react';

/* ── Animated circuit-grid background canvas ── */
function CircuitCanvas() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d')!;
    let raf: number;
    let W = 0, H = 0;

    const CELL = 60;
    type Particle = { x: number; y: number; dx: number; dy: number; t: number; speed: number; trail: { x: number; y: number }[] };
    const particles: Particle[] = [];

    const resize = () => {
      W = canvas.width  = canvas.offsetWidth;
      H = canvas.height = canvas.offsetHeight;
    };
    resize();
    window.addEventListener('resize', resize);

    const spawnParticle = () => {
      const horiz = Math.random() > 0.5;
      const cols = Math.ceil(W / CELL);
      const rows = Math.ceil(H / CELL);
      const gx = Math.floor(Math.random() * cols) * CELL;
      const gy = Math.floor(Math.random() * rows) * CELL;
      const dir = horiz
        ? { dx: Math.random() > 0.5 ? 1 : -1, dy: 0 }
        : { dx: 0, dy: Math.random() > 0.5 ? 1 : -1 };
      particles.push({ x: gx, y: gy, ...dir, t: 0, speed: 1.2 + Math.random() * 1.4, trail: [] });
    };

    for (let i = 0; i < 12; i++) spawnParticle();

    const draw = () => {
      ctx.clearRect(0, 0, W, H);

      /* grid lines */
      ctx.strokeStyle = 'rgba(6,182,212,0.06)';
      ctx.lineWidth = 1;
      for (let x = 0; x <= W; x += CELL) {
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
      }
      for (let y = 0; y <= H; y += CELL) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
      }

      /* grid nodes */
      ctx.fillStyle = 'rgba(6,182,212,0.12)';
      for (let x = 0; x <= W; x += CELL)
        for (let y = 0; y <= H; y += CELL) {
          ctx.beginPath(); ctx.arc(x, y, 1.5, 0, Math.PI * 2); ctx.fill();
        }

      /* particles */
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.trail.push({ x: p.x, y: p.y });
        if (p.trail.length > 18) p.trail.shift();

        p.x += p.dx * p.speed;
        p.y += p.dy * p.speed;
        p.t++;

        /* turn at grid intersections (random) */
        const snapX = Math.round(p.x / CELL) * CELL;
        const snapY = Math.round(p.y / CELL) * CELL;
        if (Math.abs(p.x - snapX) < p.speed && Math.abs(p.y - snapY) < p.speed && Math.random() < 0.04) {
          const horiz = p.dx !== 0;
          if (horiz) { p.dx = 0; p.dy = Math.random() > 0.5 ? 1 : -1; }
          else        { p.dy = 0; p.dx = Math.random() > 0.5 ? 1 : -1; }
        }

        /* remove out-of-bounds */
        if (p.x < -CELL || p.x > W + CELL || p.y < -CELL || p.y > H + CELL) {
          particles.splice(i, 1);
          spawnParticle();
          continue;
        }

        /* draw trail */
        for (let j = 0; j < p.trail.length; j++) {
          const alpha = (j / p.trail.length) * 0.7;
          ctx.strokeStyle = `rgba(6,182,212,${alpha})`;
          ctx.lineWidth = 1.5;
          if (j === 0) continue;
          ctx.beginPath();
          ctx.moveTo(p.trail[j - 1].x, p.trail[j - 1].y);
          ctx.lineTo(p.trail[j].x, p.trail[j].y);
          ctx.stroke();
        }

        /* draw head */
        const grd = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, 8);
        grd.addColorStop(0, 'rgba(6,182,212,0.9)');
        grd.addColorStop(1, 'rgba(6,182,212,0)');
        ctx.fillStyle = grd;
        ctx.beginPath(); ctx.arc(p.x, p.y, 8, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.beginPath(); ctx.arc(p.x, p.y, 2, 0, Math.PI * 2); ctx.fill();
      }

      raf = requestAnimationFrame(draw);
    };
    draw();

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
    };
  }, []);

  return (
    <canvas
      ref={ref}
      className="absolute inset-0 w-full h-full"
      style={{ opacity: 0.85 }}
    />
  );
}

/* ── Letter-drop logo ── */
const LETTERS = ['W', 'e', 'b', 'o', 'o', 's', 't', '.'];
function AnimatedLogo({ visible }: { visible: boolean }) {
  return (
    <div
      className="text-5xl font-bold flex items-center select-none"
      style={{ fontFamily: "system-ui,-apple-system,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif", letterSpacing: '-0.5px' }}
    >
      {LETTERS.map((l, i) => (
        <span
          key={i}
          className={l === 'W' || l === '.' ? 'text-primary-400' : 'text-white'}
          style={{
            display: 'inline-block',
            animation: visible ? `letterDrop 0.6s cubic-bezier(0.16,1,0.3,1) ${i * 0.07}s both` : 'none',
          }}
        >
          {l}
        </span>
      ))}
    </div>
  );
}

export default function Login() {
  const [email, setEmail]           = useState('');
  const [password, setPassword]     = useState('');
  const [showPwd, setShowPwd]       = useState(false);
  const [error, setError]           = useState('');
  const [loading, setLoading]       = useState(false);
  const [ready, setReady]           = useState(false);
  const { login }                   = useAuthStore();
  const navigate                    = useNavigate();

  useEffect(() => {
    const t = setTimeout(() => setReady(true), 80);
    return () => clearTimeout(t);
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await login(email, password);
      navigate('/');
    } catch (err: any) {
      setError(err.response?.data?.error || 'Identifiants incorrects');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="min-h-screen flex items-center justify-center relative overflow-hidden"
      style={{ background: 'linear-gradient(135deg, #04070f 0%, #080c18 50%, #0d1526 100%)' }}
    >
      {/* Animated grid background */}
      <CircuitCanvas />

      {/* Radial glow behind the card */}
      <div
        className="absolute pointer-events-none"
        style={{
          width: '600px', height: '600px',
          borderRadius: '50%',
          background: 'radial-gradient(circle, rgba(6,182,212,0.07) 0%, transparent 70%)',
          transform: 'translate(-50%,-50%)',
          left: '50%', top: '50%',
        }}
      />

      <div className="relative z-10 w-full max-w-sm px-4">
        {/* Logo */}
        <div className="flex flex-col items-center mb-8">
          <AnimatedLogo visible={ready} />
          <p
            className="text-gray-500 text-sm mt-2 tracking-widest uppercase"
            style={{ animation: ready ? 'fadeIn 0.6s ease 0.65s both' : 'none' }}
          >
            Websites Manager
          </p>
        </div>

        {/* Glass card */}
        <div
          className="rounded-2xl p-8 relative"
          style={{
            background: 'rgba(13,21,38,0.75)',
            border: '1px solid rgba(255,255,255,0.08)',
            backdropFilter: 'blur(24px)',
            WebkitBackdropFilter: 'blur(24px)',
            boxShadow: '0 25px 80px rgba(0,0,0,0.55), 0 0 0 1px rgba(6,182,212,0.07)',
            animation: ready ? 'slide-in-up 0.5s cubic-bezier(0.16,1,0.3,1) 0.3s both' : 'none',
          }}
        >
          {/* Top accent line */}
          <div
            className="absolute top-0 left-8 right-8 h-px"
            style={{ background: 'linear-gradient(90deg, transparent, rgba(6,182,212,0.5), transparent)' }}
          />

          <div className="flex items-center gap-3 mb-6">
            <div className="p-2 rounded-xl" style={{ background: 'rgba(6,182,212,0.12)', border: '1px solid rgba(6,182,212,0.2)' }}>
              <Zap size={18} className="text-primary-400" />
            </div>
            <h2 className="text-xl font-semibold text-white">Connexion</h2>
          </div>

          {error && (
            <div className="mb-5 px-4 py-3 rounded-xl text-sm text-red-300" style={{ background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.25)' }}>
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label className="block text-xs font-medium text-gray-400 mb-1.5 uppercase tracking-wider">Email</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="input"
                required
                placeholder="vous@exemple.com"
                autoComplete="email"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-400 mb-1.5 uppercase tracking-wider">Mot de passe</label>
              <div className="relative">
                <input
                  type={showPwd ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="input pr-11"
                  required
                  placeholder="••••••••"
                  autoComplete="current-password"
                />
                <button
                  type="button"
                  onClick={() => setShowPwd((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-300 transition-colors"
                  tabIndex={-1}
                  aria-label={showPwd ? 'Masquer' : 'Afficher'}
                >
                  {showPwd ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full btn btn-primary py-3 text-base mt-2"
            >
              {loading ? (
                <span className="flex items-center justify-center gap-2">
                  <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24" fill="none">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
                  </svg>
                  Connexion…
                </span>
              ) : 'Se connecter'}
            </button>
          </form>
        </div>

        <p className="text-center text-xs text-gray-600 mt-6" style={{ animation: ready ? 'fadeIn 0.5s ease 1s both' : 'none' }}>
          Accès réservé aux membres autorisés
        </p>
      </div>
    </div>
  );
}
