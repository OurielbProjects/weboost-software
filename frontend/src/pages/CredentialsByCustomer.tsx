import { useEffect, useState, useMemo, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import axios from '../utils/api';
import { useAuthStore } from '../store/authStore';
import {
  Plus, Search, Star, Eye, EyeOff, Copy, Edit2, Trash2,
  Server, Globe, Mail, Database, Terminal, Key, FolderOpen,
  Package, X, AlertTriangle, BookOpen, RefreshCw, Lock,
  Check, Layout, ChevronDown, ChevronUp, ArrowLeft,
} from 'lucide-react';

// ─── Types ─────────────────────────────────────────────────────────────────────

interface Credential {
  id: number;
  label: string;
  type: string;
  environment: string;
  url?: string;
  username?: string;
  host?: string;
  port?: string;
  tags: string[];
  is_active: boolean;
  is_favorite: boolean;
  expires_at?: string;
  customer_id?: number;
  customer_name?: string;
  project_id?: number;
  project_domain?: string;
  has_password: boolean;
  has_api_key: boolean;
  has_notes: boolean;
  created_at: string;
  updated_at: string;
}

interface Customer { id: number; name: string; }
interface Project  { id: number; domain: string; customer_id: number; }
interface AuditLog {
  id: number;
  action: string;
  field_accessed?: string;
  user_name?: string;
  user_email?: string;
  ip_address?: string;
  created_at: string;
}

// ─── Constantes ────────────────────────────────────────────────────────────────

const CREDENTIAL_TYPES: Record<string, { label: string; icon: React.ElementType; color: string }> = {
  hosting:   { label: 'Hébergement',     icon: Server,      color: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300' },
  wordpress: { label: 'WordPress',       icon: Globe,       color: 'bg-sky-100 text-sky-700 dark:bg-sky-900/30 dark:text-sky-300' },
  dns:       { label: 'DNS / Registrar', icon: Globe,       color: 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300' },
  ftp:       { label: 'FTP / SFTP',      icon: FolderOpen,  color: 'bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-300' },
  smtp:      { label: 'Email / SMTP',    icon: Mail,        color: 'bg-pink-100 text-pink-700 dark:bg-pink-900/30 dark:text-pink-300' },
  database:  { label: 'Base de données', icon: Database,    color: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-300' },
  server:    { label: 'Serveur / SSH',   icon: Terminal,    color: 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-300' },
  api:       { label: 'Clé API',         icon: Key,         color: 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-300' },
  cpanel:    { label: 'cPanel / Plesk',  icon: Layout,      color: 'bg-cyan-100 text-cyan-700 dark:bg-cyan-900/30 dark:text-cyan-300' },
  google:    { label: 'Google',          icon: Search,      color: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300' },
  other:     { label: 'Autre',           icon: Package,     color: 'bg-gray-100 text-gray-500 dark:bg-gray-700/50 dark:text-gray-400' },
};

const ENVIRONMENTS = ['production', 'staging', 'development', 'local', 'other'];
const ENV_LABELS: Record<string, string> = {
  production: 'Production', staging: 'Staging', development: 'Dev', local: 'Local', other: 'Autre',
};
const ENV_COLORS: Record<string, string> = {
  production:  'bg-red-50 text-red-600 dark:bg-red-900/20 dark:text-red-400',
  staging:     'bg-yellow-50 text-yellow-600 dark:bg-yellow-900/20 dark:text-yellow-400',
  development: 'bg-blue-50 text-blue-600 dark:bg-blue-900/20 dark:text-blue-400',
  local:       'bg-gray-50 text-gray-500 dark:bg-gray-700 dark:text-gray-400',
  other:       'bg-gray-50 text-gray-500 dark:bg-gray-700 dark:text-gray-400',
};

const REVEAL_TTL = 30_000;

// ─── Composant ─────────────────────────────────────────────────────────────────

export default function CredentialsByCustomer() {
  const { customerId } = useParams<{ customerId: string }>();
  const navigate = useNavigate();
  const { user } = useAuthStore();

  // ── Données
  const [credentials, setCredentials] = useState<Credential[]>([]);
  const [customer,    setCustomer]    = useState<Customer | null>(null);
  const [projects,    setProjects]    = useState<Project[]>([]);
  const [loading,     setLoading]     = useState(true);

  // ── UI modaux
  const [showModal,   setShowModal]   = useState(false);
  const [editingCred, setEditingCred] = useState<Credential | null>(null);
  const [deleteId,    setDeleteId]    = useState<number | null>(null);
  const [auditCred,   setAuditCred]   = useState<Credential | null>(null);
  const [auditLogs,   setAuditLogs]   = useState<AuditLog[]>([]);
  const [copiedKey,   setCopiedKey]   = useState<string | null>(null);

  // ── Révélation
  const [revealed,      setRevealed]      = useState<Record<string, string>>({});
  const [revealTimers,  setRevealTimers]  = useState<Record<string, ReturnType<typeof setTimeout>>>({});
  const [revealLoading, setRevealLoading] = useState<Record<string, boolean>>({});

  // ── Filtres
  const [search,     setSearch]     = useState('');
  const [fType,      setFType]      = useState('');
  const [fEnv,       setFEnv]       = useState('');
  const [fActive,    setFActive]    = useState<'all' | 'active' | 'inactive'>('all');
  const [fFav,       setFFav]       = useState(false);
  const [showFilter, setShowFilter] = useState(false);

  // ── Formulaire (customer pré-rempli et verrouillé)
  const emptyForm = () => ({
    customer_id: customerId || '', project_id: '', label: '', type: 'other',
    environment: 'production', url: '', username: '', password: '', api_key: '',
    host: '', port: '', notes: '', tags: [] as string[],
    is_active: true, is_favorite: false, expires_at: '',
  });
  const [form,     setForm]     = useState(emptyForm);
  const [showPwd,  setShowPwd]  = useState(false);
  const [showKey,  setShowKey]  = useState(false);
  const [tagInput, setTagInput] = useState('');

  // ── Chargement
  useEffect(() => { if (customerId) fetchAll(); }, [customerId]);

  const fetchAll = async () => {
    setLoading(true);
    try {
      const [cRes, custRes, projRes] = await Promise.all([
        axios.get(`/api/credentials?customer_id=${customerId}`),
        axios.get(`/api/customers/${customerId}`),
        axios.get(`/api/projects`),
      ]);
      setCredentials(cRes.data.credentials    || []);
      setCustomer(custRes.data.customer        || null);
      setProjects((projRes.data.projects || []).filter(
        (p: Project) => String(p.customer_id) === String(customerId)
      ));
    } catch (e) {
      console.error('CredentialsByCustomer fetch error:', e);
    } finally {
      setLoading(false);
    }
  };

  // ── Filtrage
  const filtered = useMemo(() => {
    return credentials.filter((c) => {
      if (fFav    && !c.is_favorite) return false;
      if (fType   && c.type !== fType) return false;
      if (fEnv    && c.environment !== fEnv) return false;
      if (fActive === 'active'   && !c.is_active) return false;
      if (fActive === 'inactive' &&  c.is_active) return false;
      if (search) {
        const q = search.toLowerCase();
        return (
          c.label.toLowerCase().includes(q)           ||
          (c.url           || '').toLowerCase().includes(q) ||
          (c.username      || '').toLowerCase().includes(q) ||
          (c.host          || '').toLowerCase().includes(q) ||
          (c.project_domain || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [credentials, fFav, fType, fEnv, fActive, search]);

  const hasActiveFilters = !!(search || fType || fEnv || fActive !== 'all' || fFav);
  const resetFilters = () => { setSearch(''); setFType(''); setFEnv(''); setFActive('all'); setFFav(false); };

  // ── Révélation
  const clearReveal = useCallback((key: string) => {
    setRevealed((p)     => { const n = { ...p }; delete n[key]; return n; });
    setRevealTimers((p) => { const n = { ...p }; clearTimeout(n[key]); delete n[key]; return n; });
  }, []);

  const handleReveal = useCallback(async (credId: number, field: 'password' | 'api_key' | 'notes') => {
    const key = `${credId}_${field}`;
    if (revealed[key]) { clearReveal(key); return; }
    setRevealLoading((p) => ({ ...p, [key]: true }));
    try {
      const res = await axios.get(`/api/credentials/${credId}/reveal?field=${field}`);
      if (revealTimers[key]) clearTimeout(revealTimers[key]);
      setRevealed((p) => ({ ...p, [key]: res.data.value }));
      const t = setTimeout(() => clearReveal(key), REVEAL_TTL);
      setRevealTimers((p) => ({ ...p, [key]: t }));
    } catch { alert('Impossible de déchiffrer ce champ.'); }
    finally   { setRevealLoading((p) => ({ ...p, [key]: false })); }
  }, [revealed, revealTimers, clearReveal]);

  // ── Copie
  const copyToClipboard = useCallback(async (value: string, key: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((k) => k === key ? null : k), 2000);
    } catch { alert('Impossible de copier'); }
  }, []);

  const copySensitive = useCallback(async (credId: number, field: 'password' | 'api_key') => {
    const key = `${credId}_${field}`;
    let value = revealed[key];
    if (!value) {
      setRevealLoading((p) => ({ ...p, [key]: true }));
      try {
        const res = await axios.get(`/api/credentials/${credId}/reveal?field=${field}`);
        value = res.data.value;
        if (revealTimers[key]) clearTimeout(revealTimers[key]);
        setRevealed((p) => ({ ...p, [key]: value! }));
        const t = setTimeout(() => clearReveal(key), REVEAL_TTL);
        setRevealTimers((p) => ({ ...p, [key]: t }));
      } catch { alert('Impossible de copier.'); return; }
      finally   { setRevealLoading((p) => ({ ...p, [key]: false })); }
    }
    if (value) await copyToClipboard(value, key);
  }, [revealed, revealTimers, clearReveal, copyToClipboard]);

  // ── Favori
  const toggleFavorite = async (cred: Credential) => {
    try {
      await axios.put(`/api/credentials/${cred.id}`, { is_favorite: !cred.is_favorite });
      setCredentials((p) => p.map((c) => c.id === cred.id ? { ...c, is_favorite: !c.is_favorite } : c));
    } catch { console.error('Toggle favorite error'); }
  };

  // ── Audit
  const openAudit = async (cred: Credential) => {
    setAuditCred(cred);
    setAuditLogs([]);
    try {
      const res = await axios.get(`/api/credentials/${cred.id}/audit`);
      setAuditLogs(res.data.logs || []);
    } catch { console.error('Audit fetch error'); }
  };

  // ── Formulaire
  const openAddModal = () => {
    setEditingCred(null);
    setForm(emptyForm());
    setShowPwd(false); setShowKey(false); setTagInput('');
    setShowModal(true);
  };

  const openEditModal = (cred: Credential) => {
    setEditingCred(cred);
    setForm({
      customer_id: String(cred.customer_id || customerId || ''),
      project_id:  String(cred.project_id  || ''),
      label:       cred.label,
      type:        cred.type,
      environment: cred.environment,
      url:         cred.url      || '',
      username:    cred.username || '',
      password:    '',
      api_key:     '',
      host:        cred.host     || '',
      port:        cred.port     || '',
      notes:       '',
      tags:        Array.isArray(cred.tags) ? cred.tags : [],
      is_active:   cred.is_active,
      is_favorite: cred.is_favorite,
      expires_at:  cred.expires_at ? cred.expires_at.substring(0, 10) : '',
    });
    setShowPwd(false); setShowKey(false); setTagInput('');
    setShowModal(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload: any = {
        ...form,
        customer_id: Number(customerId),
        project_id:  form.project_id ? Number(form.project_id) : null,
      };
      if (!payload.password) delete payload.password;
      if (!payload.api_key)  delete payload.api_key;
      if (!payload.notes)    delete payload.notes;

      if (editingCred) {
        await axios.put(`/api/credentials/${editingCred.id}`, payload);
      } else {
        await axios.post('/api/credentials', payload);
      }
      setShowModal(false);
      fetchAll();
    } catch (err: any) {
      alert(err.response?.data?.error || 'Erreur lors de la sauvegarde');
    }
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    try {
      await axios.delete(`/api/credentials/${deleteId}`);
      setDeleteId(null);
      setCredentials((p) => p.filter((c) => c.id !== deleteId));
    } catch (err: any) {
      alert(err.response?.data?.error || 'Erreur lors de la suppression');
    }
  };

  // ─── Sous-composants ────────────────────────────────────────────────────────

  const TypeBadge = ({ type }: { type: string }) => {
    const t = CREDENTIAL_TYPES[type] || CREDENTIAL_TYPES.other;
    const Icon = t.icon;
    return (
      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium whitespace-nowrap ${t.color}`}>
        <Icon size={11} />{t.label}
      </span>
    );
  };

  const EnvBadge = ({ env }: { env: string }) => (
    <span className={`inline-flex px-1.5 py-0.5 rounded text-xs font-medium ${ENV_COLORS[env] || ENV_COLORS.other}`}>
      {ENV_LABELS[env] || env}
    </span>
  );

  const SecretCell = ({ cred, field }: { cred: Credential; field: 'password' | 'api_key' }) => {
    const has     = field === 'password' ? cred.has_password : cred.has_api_key;
    const rKey    = `${cred.id}_${field}`;
    const value   = revealed[rKey];
    const loading = revealLoading[rKey];
    const copied  = copiedKey === rKey;
    if (!has) return <span className="text-gray-300 dark:text-gray-600 text-xs">—</span>;
    return (
      <div className="flex items-center gap-1 min-w-0">
        <span className={`font-mono text-xs truncate max-w-[90px] ${value ? 'text-gray-900 dark:text-gray-100' : 'text-gray-400 dark:text-gray-500'}`}>
          {value || '••••••••'}
        </span>
        <button onClick={() => handleReveal(cred.id, field)} disabled={loading}
          className="p-0.5 rounded hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 flex-shrink-0"
          title={value ? 'Masquer' : 'Révéler (30 s)'}
        >
          {loading ? <RefreshCw size={12} className="animate-spin" /> : value ? <EyeOff size={12} /> : <Eye size={12} />}
        </button>
        <button onClick={() => copySensitive(cred.id, field)}
          className="p-0.5 rounded hover:bg-gray-100 dark:hover:bg-gray-700 flex-shrink-0"
          title="Copier"
        >
          {copied ? <Check size={12} className="text-green-500" /> : <Copy size={12} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300" />}
        </button>
      </div>
    );
  };

  const PlainCell = ({ value, cKey }: { value?: string; cKey: string }) => {
    if (!value) return <span className="text-gray-300 dark:text-gray-600 text-xs">—</span>;
    return (
      <div className="flex items-center gap-1 min-w-0">
        <span className="font-mono text-xs truncate max-w-[110px] text-gray-700 dark:text-gray-300">{value}</span>
        <button onClick={() => copyToClipboard(value, cKey)} className="flex-shrink-0">
          {copiedKey === cKey ? <Check size={11} className="text-green-500" /> : <Copy size={11} className="text-gray-400 hover:text-gray-600" />}
        </button>
      </div>
    );
  };

  if (user?.role !== 'admin') return null;
  if (loading) return <div className="text-center py-12 text-gray-500 dark:text-gray-400">Chargement...</div>;

  // ─── Render ─────────────────────────────────────────────────────────────────
  return (
    <div>

      {/* ── Header ── */}
      <div className="mb-6">
        <button
          onClick={() => navigate('/credentials')}
          className="flex items-center gap-2 text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-100 mb-4 text-sm transition-colors"
        >
          <ArrowLeft size={16} /> Retour aux clients
        </button>
        <div className="flex items-center justify-between flex-wrap gap-4">
          <div>
            <h1 className="text-3xl font-bold text-gray-900 dark:text-gray-100 flex items-center gap-3">
              <Lock className="text-primary-600 dark:text-primary-400" size={26} />
              {customer?.name || 'Client'}
            </h1>
            <p className="text-gray-500 dark:text-gray-400 mt-1 text-sm">
              {credentials.filter((c) => c.is_active).length} actifs · {credentials.length} credentials au total
            </p>
          </div>
          <button onClick={openAddModal} className="btn btn-primary flex items-center gap-2">
            <Plus size={18} />Nouveau credential
          </button>
        </div>
      </div>

      {/* ── Filtres ── */}
      <div className="card mb-5">
        <div className="flex flex-wrap gap-3 items-center">
          <div className="relative flex-1 min-w-[200px]">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input type="text" value={search} onChange={(e) => setSearch(e.target.value)}
              placeholder="Label, URL, login…" className="input pl-9 text-sm" />
            {search && <button onClick={() => setSearch('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"><X size={14} /></button>}
          </div>
          <select value={fType} onChange={(e) => setFType(e.target.value)} className="input text-sm w-auto">
            <option value="">Tous les types</option>
            {Object.entries(CREDENTIAL_TYPES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
          <button onClick={() => setShowFilter(!showFilter)}
            className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium border transition-colors ${showFilter ? 'border-primary-400 text-primary-600 dark:text-primary-400 bg-primary-50 dark:bg-primary-900/20' : 'border-gray-300 dark:border-gray-600 text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-800'}`}>
            {showFilter ? <ChevronUp size={14} /> : <ChevronDown size={14} />} Filtres
          </button>
          <button onClick={() => setFFav(!fFav)}
            className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${fFav ? 'bg-yellow-100 dark:bg-yellow-900/30 text-yellow-700 dark:text-yellow-300' : 'border border-gray-300 dark:border-gray-600 text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-800'}`}>
            <Star size={14} className={fFav ? 'fill-current' : ''} />Favoris
          </button>
          {hasActiveFilters && (
            <button onClick={resetFilters} className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-800 dark:hover:text-gray-200 transition-colors">
              <X size={13} />Réinitialiser
            </button>
          )}
        </div>
        {showFilter && (
          <div className="flex flex-wrap gap-3 mt-3 pt-3 border-t border-gray-100 dark:border-gray-700">
            <select value={fEnv} onChange={(e) => setFEnv(e.target.value)} className="input text-sm w-auto">
              <option value="">Tous les environnements</option>
              {ENVIRONMENTS.map((e) => <option key={e} value={e}>{ENV_LABELS[e]}</option>)}
            </select>
            <select value={fActive} onChange={(e) => setFActive(e.target.value as any)} className="input text-sm w-auto">
              <option value="all">Actifs + Inactifs</option>
              <option value="active">Actifs seulement</option>
              <option value="inactive">Inactifs seulement</option>
            </select>
          </div>
        )}
      </div>

      {/* ── Tableau ── */}
      {filtered.length === 0 ? (
        <div className="card text-center py-16">
          <Lock size={44} className="mx-auto mb-3 text-gray-300 dark:text-gray-600" />
          <p className="font-medium text-gray-600 dark:text-gray-400">
            {hasActiveFilters ? 'Aucun résultat pour ces filtres' : 'Aucun credential pour ce client'}
          </p>
          {!hasActiveFilters && (
            <button onClick={openAddModal} className="btn btn-primary mt-4 inline-flex items-center gap-2">
              <Plus size={16} />Ajouter le premier credential
            </button>
          )}
        </div>
      ) : (
        <div className="card overflow-hidden p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50">
                  <th className="py-3 px-3 w-6"></th>
                  <th className="py-3 px-3 text-left font-medium text-gray-600 dark:text-gray-400 min-w-[160px]">Label</th>
                  <th className="py-3 px-3 text-left font-medium text-gray-600 dark:text-gray-400">Type</th>
                  <th className="py-3 px-3 text-left font-medium text-gray-600 dark:text-gray-400">URL / Hôte</th>
                  <th className="py-3 px-3 text-left font-medium text-gray-600 dark:text-gray-400">Login</th>
                  <th className="py-3 px-3 text-left font-medium text-gray-600 dark:text-gray-400 min-w-[140px]">Mot de passe</th>
                  <th className="py-3 px-3 text-left font-medium text-gray-600 dark:text-gray-400">Env</th>
                  <th className="py-3 px-3 text-left font-medium text-gray-600 dark:text-gray-400">Expiration</th>
                  <th className="py-3 px-3 text-right font-medium text-gray-600 dark:text-gray-400">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((cred) => {
                  const isExpired      = cred.expires_at && new Date(cred.expires_at) < new Date();
                  const isExpiringSoon = cred.expires_at && !isExpired && new Date(cred.expires_at) <= new Date(Date.now() + 30 * 86400_000);
                  return (
                    <tr key={cred.id}
                      className={`border-b border-gray-100 dark:border-gray-800 hover:bg-gray-50/70 dark:hover:bg-gray-800/40 transition-colors ${!cred.is_active ? 'opacity-50' : ''}`}>
                      <td className="py-2.5 px-3">
                        <button onClick={() => toggleFavorite(cred)} className="hover:scale-110 transition-transform">
                          <Star size={14} className={cred.is_favorite ? 'fill-yellow-400 text-yellow-400' : 'text-gray-300 dark:text-gray-600 hover:text-yellow-400'} />
                        </button>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-medium text-gray-900 dark:text-gray-100 truncate max-w-[180px]">{cred.label}</div>
                        {cred.project_domain && <div className="text-xs text-gray-400 truncate">{cred.project_domain}</div>}
                        {cred.tags?.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-0.5">
                            {cred.tags.slice(0, 2).map((t) => (
                              <span key={t} className="px-1.5 rounded text-xs bg-gray-100 dark:bg-gray-700 text-gray-500">{t}</span>
                            ))}
                            {cred.tags.length > 2 && <span className="text-xs text-gray-400">+{cred.tags.length - 2}</span>}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3"><TypeBadge type={cred.type} /></td>
                      <td className="py-2.5 px-3 max-w-[170px]">
                        {cred.url ? (
                          <div className="flex items-center gap-1">
                            <a href={cred.url} target="_blank" rel="noopener noreferrer"
                              className="text-primary-600 dark:text-primary-400 hover:underline truncate text-xs max-w-[130px]">
                              {cred.url.replace(/^https?:\/\//, '')}
                            </a>
                            <button onClick={() => copyToClipboard(cred.url!, `url_${cred.id}`)}>
                              {copiedKey === `url_${cred.id}` ? <Check size={11} className="text-green-500" /> : <Copy size={11} className="text-gray-400" />}
                            </button>
                          </div>
                        ) : cred.host ? (
                          <PlainCell value={`${cred.host}${cred.port ? ':' + cred.port : ''}`} cKey={`host_${cred.id}`} />
                        ) : <span className="text-gray-300 dark:text-gray-600 text-xs">—</span>}
                      </td>
                      <td className="py-2.5 px-3"><PlainCell value={cred.username} cKey={`user_${cred.id}`} /></td>
                      <td className="py-2.5 px-3"><SecretCell cred={cred} field="password" /></td>
                      <td className="py-2.5 px-3"><EnvBadge env={cred.environment} /></td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {cred.expires_at ? (
                          <span className={`text-xs font-medium ${isExpired ? 'text-red-600 dark:text-red-400' : isExpiringSoon ? 'text-yellow-600 dark:text-yellow-400' : 'text-gray-500 dark:text-gray-400'}`}>
                            {isExpired ? '⚠ ' : isExpiringSoon ? '⏰ ' : ''}
                            {new Date(cred.expires_at).toLocaleDateString('fr-FR')}
                          </span>
                        ) : <span className="text-gray-300 dark:text-gray-600 text-xs">—</span>}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="flex items-center justify-end gap-1">
                          {cred.has_api_key && (
                            <div className="mr-1 border-r border-gray-200 dark:border-gray-700 pr-2">
                              <SecretCell cred={cred} field="api_key" />
                            </div>
                          )}
                          <button onClick={() => openAudit(cred)} className="p-1.5 rounded hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-400 hover:text-gray-600" title="Audit"><BookOpen size={14} /></button>
                          <button onClick={() => openEditModal(cred)} className="p-1.5 rounded hover:bg-blue-50 dark:hover:bg-blue-900/20 text-blue-500" title="Modifier"><Edit2 size={14} /></button>
                          <button onClick={() => setDeleteId(cred.id)} className="p-1.5 rounded hover:bg-red-50 dark:hover:bg-red-900/20 text-red-500" title="Supprimer"><Trash2 size={14} /></button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="px-4 py-2 border-t border-gray-100 dark:border-gray-800 text-xs text-gray-400 dark:text-gray-500">
            {filtered.length} résultat{filtered.length > 1 ? 's' : ''} sur {credentials.length}
          </div>
        </div>
      )}

      {/* ══ MODAL : Ajouter / Modifier ══ */}
      {showModal && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4" onClick={(e) => e.target === e.currentTarget && setShowModal(false)}>
          <div className="bg-white dark:bg-gray-800 rounded-xl shadow-2xl w-full max-w-2xl max-h-[92vh] flex flex-col">
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 dark:border-gray-700 flex-shrink-0">
              <h2 className="text-xl font-bold text-gray-900 dark:text-gray-100 flex items-center gap-2">
                <Lock size={20} className="text-primary-600 dark:text-primary-400" />
                {editingCred ? 'Modifier' : 'Nouveau credential'}
                {customer && <span className="text-base font-normal text-gray-500 dark:text-gray-400">— {customer.name}</span>}
              </h2>
              <button onClick={() => setShowModal(false)} className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-500"><X size={18} /></button>
            </div>

            <form onSubmit={handleSubmit} className="overflow-y-auto flex-1 p-6 space-y-6">

              {/* ─ Général ─ */}
              <section>
                <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-3">Général</h3>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium mb-1">Projet <span className="text-gray-400 font-normal">(optionnel)</span></label>
                    <select value={form.project_id} onChange={(e) => setForm((f) => ({ ...f, project_id: e.target.value }))} className="input">
                      <option value="">Aucun projet</option>
                      {projects.map((p) => <option key={p.id} value={p.id}>{p.domain}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1">Type *</label>
                    <select value={form.type} onChange={(e) => setForm((f) => ({ ...f, type: e.target.value }))} className="input" required>
                      {Object.entries(CREDENTIAL_TYPES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                    </select>
                  </div>
                  <div className="col-span-2">
                    <label className="block text-sm font-medium mb-1">Label *</label>
                    <input type="text" value={form.label} onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))}
                      className="input" placeholder="ex : WordPress Admin, cPanel production, FTP…" required />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1">Environnement</label>
                    <select value={form.environment} onChange={(e) => setForm((f) => ({ ...f, environment: e.target.value }))} className="input">
                      {ENVIRONMENTS.map((e) => <option key={e} value={e}>{ENV_LABELS[e]}</option>)}
                    </select>
                  </div>
                  <div className="flex items-end gap-5 pb-1">
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input type="checkbox" checked={form.is_active} onChange={(e) => setForm((f) => ({ ...f, is_active: e.target.checked }))} className="rounded" />
                      <span className="text-sm font-medium">Actif</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input type="checkbox" checked={form.is_favorite} onChange={(e) => setForm((f) => ({ ...f, is_favorite: e.target.checked }))} className="rounded" />
                      <span className="text-sm font-medium flex items-center gap-1"><Star size={13} className="text-yellow-400 fill-yellow-400" />Favori</span>
                    </label>
                  </div>
                </div>
              </section>

              {/* ─ Accès ─ */}
              <section>
                <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-3">Accès</h3>
                <div className="space-y-3">
                  <div>
                    <label className="block text-sm font-medium mb-1">URL</label>
                    <input type="url" value={form.url} onChange={(e) => setForm((f) => ({ ...f, url: e.target.value }))} className="input" placeholder="https://…" />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-sm font-medium mb-1">Login / Utilisateur</label>
                      <input type="text" value={form.username} onChange={(e) => setForm((f) => ({ ...f, username: e.target.value }))} className="input" autoComplete="off" />
                    </div>
                    <div>
                      <label className="block text-sm font-medium mb-1">Mot de passe {editingCred && <span className="text-gray-400 font-normal text-xs">(vide = inchangé)</span>}</label>
                      <div className="relative">
                        <input type={showPwd ? 'text' : 'password'} value={form.password}
                          onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
                          className="input pr-10" autoComplete="new-password" placeholder={editingCred ? '••••••••' : ''} />
                        <button type="button" onClick={() => setShowPwd(!showPwd)} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">
                          {showPwd ? <EyeOff size={15} /> : <Eye size={15} />}
                        </button>
                      </div>
                    </div>
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1">Clé API {editingCred && <span className="text-gray-400 font-normal text-xs">(vide = inchangée)</span>}</label>
                    <div className="relative">
                      <input type={showKey ? 'text' : 'password'} value={form.api_key}
                        onChange={(e) => setForm((f) => ({ ...f, api_key: e.target.value }))}
                        className="input pr-10 font-mono" autoComplete="off" placeholder={editingCred ? '••••••••' : 'sk_live_…'} />
                      <button type="button" onClick={() => setShowKey(!showKey)} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">
                        {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                    </div>
                  </div>
                </div>
              </section>

              {/* ─ Serveur ─ */}
              <section>
                <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-3">Serveur / Réseau</h3>
                <div className="grid grid-cols-4 gap-3">
                  <div className="col-span-3">
                    <label className="block text-sm font-medium mb-1">Hôte</label>
                    <input type="text" value={form.host} onChange={(e) => setForm((f) => ({ ...f, host: e.target.value }))} className="input font-mono" placeholder="192.168.1.1" />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1">Port</label>
                    <input type="text" value={form.port} onChange={(e) => setForm((f) => ({ ...f, port: e.target.value }))} className="input font-mono" placeholder="22" />
                  </div>
                </div>
              </section>

              {/* ─ Options ─ */}
              <section>
                <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-3">Options</h3>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium mb-1">Date d'expiration</label>
                    <input type="date" value={form.expires_at} onChange={(e) => setForm((f) => ({ ...f, expires_at: e.target.value }))} className="input" />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1">Tags</label>
                    <div className="flex gap-2">
                      <input type="text" value={tagInput} onChange={(e) => setTagInput(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), tagInput.trim() && !form.tags.includes(tagInput.trim()) && setForm((f) => ({ ...f, tags: [...f.tags, tagInput.trim()] })), setTagInput(''))}
                        className="input flex-1 text-sm" placeholder="Ajouter + Entrée" />
                      <button type="button"
                        onClick={() => { if (tagInput.trim() && !form.tags.includes(tagInput.trim())) setForm((f) => ({ ...f, tags: [...f.tags, tagInput.trim()] })); setTagInput(''); }}
                        className="btn btn-secondary px-3 text-sm">+</button>
                    </div>
                    {form.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-1.5">
                        {form.tags.map((t) => (
                          <span key={t} className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-gray-100 dark:bg-gray-700 text-xs text-gray-700 dark:text-gray-300">
                            {t}<button type="button" onClick={() => setForm((f) => ({ ...f, tags: f.tags.filter((x) => x !== t) }))} className="hover:text-red-500"><X size={10} /></button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </section>

              {/* ─ Notes ─ */}
              <section>
                <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-1">
                  Notes sécurisées <span className="normal-case font-normal ml-1 text-gray-400">— chiffrées AES-256{editingCred ? ' · vide = inchangées' : ''}</span>
                </h3>
                <textarea value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                  className="input resize-none text-sm" rows={3}
                  placeholder="Instructions, remarques, infos complémentaires…" />
              </section>

              <div className="flex gap-3 pt-1">
                <button type="submit" className="btn btn-primary flex-1">
                  {editingCred ? 'Sauvegarder' : 'Créer le credential'}
                </button>
                <button type="button" onClick={() => setShowModal(false)} className="btn btn-secondary flex-1">Annuler</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ══ MODAL : Suppression ══ */}
      {deleteId !== null && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-gray-800 rounded-xl p-6 max-w-sm w-full shadow-2xl">
            <div className="flex items-start gap-3 mb-5">
              <div className="p-2.5 bg-red-100 dark:bg-red-900/30 rounded-xl flex-shrink-0">
                <AlertTriangle size={22} className="text-red-600 dark:text-red-400" />
              </div>
              <div>
                <h3 className="font-bold text-gray-900 dark:text-gray-100">Supprimer ce credential ?</h3>
                <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">Cette action est irréversible.</p>
              </div>
            </div>
            <div className="flex gap-3">
              <button onClick={handleDelete} className="btn flex-1 bg-red-600 hover:bg-red-700 text-white">Supprimer</button>
              <button onClick={() => setDeleteId(null)} className="btn btn-secondary flex-1">Annuler</button>
            </div>
          </div>
        </div>
      )}

      {/* ══ MODAL : Audit ══ */}
      {auditCred && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4" onClick={(e) => e.target === e.currentTarget && setAuditCred(null)}>
          <div className="bg-white dark:bg-gray-800 rounded-xl shadow-2xl w-full max-w-lg max-h-[80vh] flex flex-col">
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-200 dark:border-gray-700 flex-shrink-0">
              <div>
                <h3 className="font-bold text-gray-900 dark:text-gray-100 flex items-center gap-2"><BookOpen size={16} className="text-primary-500" />Journal d'audit</h3>
                <p className="text-sm text-gray-500 dark:text-gray-400">{auditCred.label}</p>
              </div>
              <button onClick={() => setAuditCred(null)} className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-500"><X size={18} /></button>
            </div>
            <div className="overflow-y-auto flex-1 p-4">
              {auditLogs.length === 0 ? (
                <p className="text-center text-sm text-gray-400 py-10">Aucune entrée dans le journal</p>
              ) : (
                <div className="space-y-2">
                  {auditLogs.map((log) => (
                    <div key={log.id} className="p-3 rounded-lg bg-gray-50 dark:bg-gray-700/40 text-sm">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className={`px-1.5 py-0.5 rounded text-xs font-semibold ${
                          log.action === 'reveal' ? 'bg-orange-100 dark:bg-orange-900/40 text-orange-700 dark:text-orange-300' :
                          log.action === 'delete' ? 'bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-300' :
                          log.action === 'create' ? 'bg-green-100 dark:bg-green-900/40 text-green-700 dark:text-green-300' :
                          'bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300'
                        }`}>{log.action}</span>
                        {log.field_accessed && <span className="text-xs text-gray-500 font-mono">({log.field_accessed})</span>}
                        <span className="text-xs text-gray-600 dark:text-gray-400">{log.user_name || log.user_email}</span>
                      </div>
                      <div className="text-xs text-gray-400 mt-0.5">
                        {new Date(log.created_at).toLocaleString('fr-FR')}{log.ip_address && ` · ${log.ip_address}`}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
