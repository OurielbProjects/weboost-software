import { Outlet, useNavigate, useLocation } from 'react-router-dom';
import { useAuthStore } from '../store/authStore';
import {
  LayoutDashboard,
  FolderKanban,
  Users,
  CheckSquare,
  Ticket,
  UserCog,
  Moon,
  Sun,
  CalendarHeart,
  LogOut,
  FileText,
  Settings as SettingsIcon,
  Menu,
  X,
  Zap,
  Lock, Bot, Activity, BarChart3
} from 'lucide-react';
import axios from '../utils/api';
import { useState, useEffect, useRef } from 'react';

export default function Layout() {
  const navigate   = useNavigate();
  const location   = useLocation();
  const { user, logout } = useAuthStore();
  const [darkMode, setDarkMode]           = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const inactivityTimerRef                 = useRef<number | null>(null);
  const INACTIVITY_LIMIT                   = 10 * 60 * 1000;

  useEffect(() => {
    const isDark = localStorage.getItem('darkMode') === 'true';
    setDarkMode(isDark);
    if (isDark) document.documentElement.classList.add('dark');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggleDarkMode = () => {
    const next = !darkMode;
    setDarkMode(next);
    localStorage.setItem('darkMode', String(next));
    document.documentElement.classList.toggle('dark', next);
  };

  useEffect(() => { setMobileMenuOpen(false); }, [location.pathname]);

  useEffect(() => {
    if (!user) return;
    const events = ['mousemove', 'keydown', 'click', 'touchstart', 'scroll'];
    const reset = () => {
      if (inactivityTimerRef.current) window.clearTimeout(inactivityTimerRef.current);
      inactivityTimerRef.current = window.setTimeout(() => {
        setMobileMenuOpen(false);
        logout();
        alert('Session expirée pour inactivité (10 minutes). Veuillez vous reconnecter.');
        navigate('/login');
      }, INACTIVITY_LIMIT);
    };
    events.forEach((ev) => window.addEventListener(ev, reset));
    reset();
    return () => {
      if (inactivityTimerRef.current) window.clearTimeout(inactivityTimerRef.current);
      events.forEach((ev) => window.removeEventListener(ev, reset));
    };
  }, [logout, navigate, user]);

  const handleLogout = () => { logout(); navigate('/login'); };

  // Pastille rouge sur « Surveillance » dès qu'un site client est en panne (vérifié chaque minute)
  const [monitor, setMonitor] = useState<{ down: number; degraded: number }>({ down: 0, degraded: 0 });
  useEffect(() => {
    if (user?.role !== 'admin') return;
    let alive = true;
    const tick = () => axios.get('/api/monitor/summary').then((r) => { if (alive) setMonitor(r.data); }).catch(() => {});
    tick();
    const t = window.setInterval(tick, 60000);
    return () => { alive = false; window.clearInterval(t); };
  }, [user]);

  const adminItems = [
    { icon: LayoutDashboard, label: 'Dashboard',   path: '/' },
    { icon: Bot,             label: 'Agents',       path: '/agents' },
    { icon: Activity,        label: 'Surveillance', path: '/monitoring' },
    { icon: Sun,             label: 'Check du matin', path: '/check-du-matin' },
    { icon: CalendarHeart,   label: 'Réseaux sociaux', path: '/social' },
    { icon: BarChart3,       label: 'Statistiques', path: '/stats' },
    { icon: FolderKanban,    label: 'Projects',     path: '/projects' },
    { icon: Users,           label: 'Customers',    path: '/customers' },
    { icon: CheckSquare,     label: 'CheckList',    path: '/checklist' },
    { icon: Ticket,          label: 'Tickets',      path: '/tickets' },
    { icon: FileText,        label: 'Rapports',     path: '/reports' },
    { icon: Lock,            label: 'Credentials',  path: '/credentials' },
    { icon: SettingsIcon,    label: 'Paramètres',   path: '/settings' },
    { icon: UserCog,         label: 'Users',        path: '/users' },
  ];

  const clientItems = [
    { icon: LayoutDashboard, label: 'Mon espace',   path: '/' },
    { icon: FolderKanban,    label: 'Mes sites',    path: '/projects' },
    { icon: Ticket,          label: 'Support',      path: '/tickets' },
    { icon: SettingsIcon,    label: 'Paramètres',   path: '/settings' },
  ];

  const menuItems = user?.role === 'admin' ? adminItems : clientItems;

  /* ── Brand mark ── */
  const brand = (
    <div className="flex items-center">
      {/* dark mode → logo-dark.png (WE en blanc) ; light mode → logo-light.png (WE en noir) */}
      <img
        src={darkMode ? '/logo-dark.png' : '/logo-light.png'}
        alt="WeBoost"
        className="h-9 w-auto object-contain"
        onError={(e) => {
          /* fallback texte si l'image n'est pas encore uploadée */
          (e.currentTarget as HTMLImageElement).style.display = 'none';
          (e.currentTarget.nextElementSibling as HTMLElement)!.style.display = 'flex';
        }}
      />
      {/* Fallback visible seulement si l'image est manquante */}
      <div className="items-center gap-2" style={{ display: 'none' }}>
        <div
          className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0"
          style={{ background: 'linear-gradient(135deg,#06b6d4,#6366f1)', boxShadow: '0 0 16px rgba(6,182,212,0.4)' }}
        >
          <Zap size={16} className="text-white" />
        </div>
        <span className="text-xl font-bold tracking-tight" style={{ letterSpacing: '-0.5px' }}>
          <span className="text-primary-400">W</span>
          <span className="text-gray-900 dark:text-white">eboost</span>
          <span className="text-primary-400">.</span>
        </span>
      </div>
    </div>
  );

  /* ── Sidebar content ── */
  const sidebarContent = (
    <div className="flex flex-col h-full">
      {/* Logo area */}
      <div className="p-5 hidden lg:flex items-center border-b border-gray-200 dark:border-white/[0.06]">
        {brand}
      </div>

      {/* Nav */}
      <nav className="flex-1 px-3 py-4 space-y-0.5 overflow-y-auto">
        {menuItems.map((item) => {
          const Icon    = item.icon;
          const isActive = location.pathname === item.path ||
                          (item.path !== '/' && location.pathname.startsWith(item.path));
          return (
            <button
              key={item.path}
              onClick={() => { navigate(item.path); setMobileMenuOpen(false); }}
              className={`nav-item ${isActive ? 'nav-item-active' : 'nav-item-idle'}`}
            >
              <Icon size={18} className={isActive ? 'text-primary-400' : ''} />
              <span>{item.label}</span>
              {item.path === '/monitoring' && (monitor.down > 0 || monitor.degraded > 0) && (
                <span className={`ml-auto min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-bold flex items-center justify-center text-white ${monitor.down ? 'bg-red-500 animate-pulse' : 'bg-amber-500'}`} title={monitor.down ? 'Site(s) en panne' : 'Site(s) dégradé(s)'}>
                  {monitor.down || monitor.degraded}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Bottom user strip */}
      <div
        className="p-4 border-t border-gray-200 dark:border-white/[0.06]"
        style={{ background: 'transparent' }}
      >
        <div className="flex items-center gap-3 mb-3 min-w-0">
          <div
            className="w-8 h-8 rounded-full flex-shrink-0 flex items-center justify-center text-xs font-bold text-white"
            style={{ background: 'linear-gradient(135deg,#06b6d4,#6366f1)' }}
          >
            {user?.name?.charAt(0).toUpperCase() ?? '?'}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-gray-900 dark:text-gray-100 truncate">{user?.name}</p>
            <p className="text-xs text-gray-500 dark:text-gray-500 truncate">{user?.email}</p>
          </div>
          <button
            onClick={toggleDarkMode}
            className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-white/[0.06] text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 transition-colors hidden lg:flex flex-shrink-0"
            aria-label="Basculer le mode"
          >
            {darkMode ? <Sun size={16} /> : <Moon size={16} />}
          </button>
        </div>
        <button
          onClick={handleLogout}
          className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-sm text-red-500 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors"
        >
          <LogOut size={16} />
          <span>Déconnexion</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* ── Mobile top bar ── */}
      <header className="lg:hidden fixed top-0 left-0 right-0 z-50 h-14 flex items-center justify-between px-4 bg-white dark:bg-surface-800/90 border-b border-gray-200 dark:border-white/[0.06]" style={{ backdropFilter: 'blur(12px)' }}>
        <button
          onClick={() => setMobileMenuOpen((v) => !v)}
          className="p-2 -ml-1 rounded-xl hover:bg-gray-100 dark:hover:bg-white/[0.06] text-gray-700 dark:text-gray-300 transition-colors"
          aria-label="Menu"
        >
          {mobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
        </button>
        <div className="flex-1 flex justify-center">{brand}</div>
        <div className="flex items-center gap-1">
          <button
            onClick={toggleDarkMode}
            className="p-2 rounded-xl hover:bg-gray-100 dark:hover:bg-white/[0.06] text-gray-500 dark:text-gray-400 transition-colors"
          >
            {darkMode ? <Sun size={18} /> : <Moon size={18} />}
          </button>
          <button
            onClick={handleLogout}
            className="p-2 rounded-xl hover:bg-red-50 dark:hover:bg-red-500/10 text-red-500 dark:text-red-400 transition-colors"
          >
            <LogOut size={18} />
          </button>
        </div>
      </header>

      {/* ── Mobile overlay ── */}
      {mobileMenuOpen && (
        <div
          className="lg:hidden fixed inset-0 bg-black/60 z-40"
          style={{ backdropFilter: 'blur(4px)' }}
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* ── Page shell ── */}
      <div className="min-h-screen bg-gray-50 dark:bg-surface-900">

        {/* Sidebar — always fixed, never scrolls */}
        <aside
          className={`fixed top-14 lg:top-0 left-0 z-[60] w-64 h-[calc(100vh-56px)] lg:h-screen
                      bg-white dark:bg-surface-800/70 border-r border-gray-200 dark:border-white/[0.06]
                      transition-transform duration-300 ease-in-out
                      ${mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}`}
          style={{ backdropFilter: 'blur(16px)', WebkitBackdropFilter: 'blur(16px)' }}
        >
          {sidebarContent}
        </aside>

        {/* Main — offset by sidebar width on desktop */}
        <main className="lg:ml-64 min-h-screen px-4 pb-6 pt-[4.75rem] sm:px-6 sm:pb-8 lg:px-8 lg:pb-10 lg:pt-8">
          <Outlet />
        </main>
      </div>
    </>
  );
}
