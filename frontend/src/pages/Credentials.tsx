import { useEffect, useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from '../utils/api';
import { useAuthStore } from '../store/authStore';
import {
  Search, Lock, ChevronRight, AlertTriangle, Star,
  Server, Globe, Mail, Database, Terminal, Key, FolderOpen,
  Package, Layout, Plus, X,
} from 'lucide-react';

// ─── Types ──────────────────────────────────────────────────────────────────────

interface RawCredential {
  id: number;
  customer_id: number;
  customer_name?: string;
  type: string;
  is_active: boolean;
  is_favorite: boolean;
  expires_at?: string;
}

interface CustomerCard {
  customer_id: number;
  customer_name: string;
  total: number;
  active: number;
  favorites: number;
  types: string[];          // unique types present
  has_expiring: boolean;    // expiring within 30 days
  has_expired: boolean;     // already expired
}

// ─── Constantes ─────────────────────────────────────────────────────────────────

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

// ─── Composant hub ──────────────────────────────────────────────────────────────

export default function Credentials() {
  const { user }  = useAuthStore();
  const navigate  = useNavigate();

  const [credentials, setCredentials] = useState<RawCredential[]>([]);
  const [loading,     setLoading]     = useState(true);
  const [search,      setSearch]      = useState('');

  useEffect(() => { fetchAll(); }, []);

  const fetchAll = async () => {
    setLoading(true);
    try {
      const res = await axios.get('/api/credentials');
      setCredentials(res.data.credentials || []);
    } catch (e) {
      console.error('Credentials hub fetch error:', e);
    } finally {
      setLoading(false);
    }
  };

  // ── Grouper par client ──────────────────────────────────────────────────────

  const cards = useMemo<CustomerCard[]>(() => {
    const map = new Map<number, CustomerCard>();
    const now = Date.now();
    const in30 = now + 30 * 86_400_000;

    for (const cred of credentials) {
      if (!cred.customer_id) continue;
      let card = map.get(cred.customer_id);
      if (!card) {
        card = {
          customer_id:   cred.customer_id,
          customer_name: cred.customer_name || `Client #${cred.customer_id}`,
          total:     0,
          active:    0,
          favorites: 0,
          types:     [],
          has_expiring: false,
          has_expired:  false,
        };
        map.set(cred.customer_id, card);
      }
      card.total++;
      if (cred.is_active)   card.active++;
      if (cred.is_favorite) card.favorites++;
      if (!card.types.includes(cred.type)) card.types.push(cred.type);
      if (cred.expires_at) {
        const d = new Date(cred.expires_at).getTime();
        if (d < now)   card.has_expired  = true;
        else if (d <= in30) card.has_expiring = true;
      }
    }

    return Array.from(map.values()).sort((a, b) =>
      a.customer_name.localeCompare(b.customer_name, 'fr')
    );
  }, [credentials]);

  // ── Filtrer par recherche ───────────────────────────────────────────────────

  const filtered = useMemo(() => {
    if (!search.trim()) return cards;
    const q = search.toLowerCase();
    return cards.filter((c) => c.customer_name.toLowerCase().includes(q));
  }, [cards, search]);

  // ─── Guard admin ────────────────────────────────────────────────────────────

  if (user?.role !== 'admin') {
    return (
      <div className="text-center py-16">
        <Lock size={48} className="mx-auto mb-4 text-gray-300 dark:text-gray-600" />
        <p className="text-gray-600 dark:text-gray-400">Accès réservé aux administrateurs</p>
      </div>
    );
  }

  if (loading) return (
    <div className="text-center py-12 text-gray-500 dark:text-gray-400">Chargement…</div>
  );

  const totalCreds   = credentials.length;
  const activeCreds  = credentials.filter((c) => c.is_active).length;
  const expiredCount = cards.filter((c) => c.has_expired).length;

  // ─── Render ─────────────────────────────────────────────────────────────────

  return (
    <div>

      {/* ── Header ── */}
      <div className="flex items-start justify-between mb-6 flex-wrap gap-4">
        <div>
          <h1 className="text-3xl font-bold text-gray-900 dark:text-gray-100 flex items-center gap-3">
            <Lock className="text-primary-600 dark:text-primary-400" size={28} />
            Credentials
          </h1>
          <p className="text-gray-500 dark:text-gray-400 mt-1 text-sm">
            {cards.length} client{cards.length !== 1 ? 's' : ''} · {activeCreds} actifs sur {totalCreds} credentials
            {expiredCount > 0 && (
              <span className="ml-2 text-red-500 dark:text-red-400">· ⚠ {expiredCount} client{expiredCount > 1 ? 's' : ''} avec accès expirés</span>
            )}
          </p>
        </div>
      </div>

      {/* ── Barre de recherche ── */}
      <div className="card mb-6">
        <div className="relative">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher un client…"
            className="input pl-9 text-sm"
          />
          {search && (
            <button
              onClick={() => setSearch('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
            >
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      {/* ── Grille des clients ── */}
      {filtered.length === 0 ? (
        <div className="card text-center py-16">
          <Lock size={44} className="mx-auto mb-3 text-gray-300 dark:text-gray-600" />
          <p className="font-medium text-gray-600 dark:text-gray-400">
            {search ? 'Aucun client ne correspond à cette recherche' : 'Aucun credential enregistré'}
          </p>
          {!search && (
            <p className="text-sm text-gray-400 dark:text-gray-500 mt-1">
              Sélectionnez un client dans la liste ci-dessous pour ajouter ses premiers accès
            </p>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {filtered.map((card) => (
            <CustomerCredCard
              key={card.customer_id}
              card={card}
              onClick={() => navigate(`/credentials/${card.customer_id}`)}
            />
          ))}
        </div>
      )}

      {/* ── Clients sans credentials ── */}
      <NoCredentialClients
        credentials={credentials}
        onSelect={(id) => navigate(`/credentials/${id}`)}
      />

    </div>
  );
}

// ─── Carte client ────────────────────────────────────────────────────────────────

function CustomerCredCard({
  card,
  onClick,
}: {
  card: CustomerCard;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="card text-left w-full hover:shadow-md hover:border-primary-300 dark:hover:border-primary-600 border border-transparent transition-all group cursor-pointer"
    >
      {/* Nom + flèche */}
      <div className="flex items-start justify-between gap-2 mb-3">
        <div className="min-w-0 flex-1">
          <h3 className="font-semibold text-gray-900 dark:text-gray-100 truncate text-base leading-tight group-hover:text-primary-600 dark:group-hover:text-primary-400 transition-colors">
            {card.customer_name}
          </h3>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
            {card.active} actif{card.active !== 1 ? 's' : ''} · {card.total} au total
          </p>
        </div>
        <ChevronRight size={18} className="text-gray-300 dark:text-gray-600 group-hover:text-primary-400 transition-colors flex-shrink-0 mt-0.5" />
      </div>

      {/* Badges de types */}
      <div className="flex flex-wrap gap-1.5 mb-3">
        {card.types.slice(0, 6).map((type) => {
          const t    = CREDENTIAL_TYPES[type] || CREDENTIAL_TYPES.other;
          const Icon = t.icon;
          return (
            <span
              key={type}
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-xs font-medium ${t.color}`}
              title={t.label}
            >
              <Icon size={10} />
              <span className="hidden sm:inline">{t.label}</span>
            </span>
          );
        })}
        {card.types.length > 6 && (
          <span className="text-xs text-gray-400 dark:text-gray-500 self-center">
            +{card.types.length - 6}
          </span>
        )}
      </div>

      {/* Indicateurs bas de carte */}
      <div className="flex items-center gap-3 pt-2 border-t border-gray-100 dark:border-white/[0.06]">
        {card.favorites > 0 && (
          <span className="inline-flex items-center gap-1 text-xs text-yellow-600 dark:text-yellow-400">
            <Star size={11} className="fill-current" />{card.favorites}
          </span>
        )}
        {card.has_expired && (
          <span className="inline-flex items-center gap-1 text-xs text-red-600 dark:text-red-400 font-medium">
            <AlertTriangle size={11} />Expiré
          </span>
        )}
        {!card.has_expired && card.has_expiring && (
          <span className="inline-flex items-center gap-1 text-xs text-yellow-600 dark:text-yellow-400 font-medium">
            <AlertTriangle size={11} />Expire bientôt
          </span>
        )}
        <span className="ml-auto text-xs text-primary-500 dark:text-primary-400 font-medium opacity-0 group-hover:opacity-100 transition-opacity">
          Gérer →
        </span>
      </div>
    </button>
  );
}

// ─── Section clients sans credentials ───────────────────────────────────────────

function NoCredentialClients({
  credentials,
  onSelect,
}: {
  credentials: RawCredential[];
  onSelect: (id: number) => void;
}) {
  const [customers, setCustomers] = useState<{ id: number; name: string }[]>([]);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    axios.get('/api/customers').then((res) => {
      setCustomers(res.data.customers || []);
    }).catch(() => {});
  }, []);

  const customerIdsWithCreds = useMemo(
    () => new Set(credentials.map((c) => c.customer_id)),
    [credentials]
  );

  const withoutCreds = useMemo(
    () => customers.filter((c) => !customerIdsWithCreds.has(c.id)),
    [customers, customerIdsWithCreds]
  );

  if (withoutCreds.length === 0) return null;

  return (
    <div className="mt-8">
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-2 text-sm text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200 transition-colors mb-3"
      >
        <Plus size={15} />
        <span className="font-medium">
          {withoutCreds.length} client{withoutCreds.length !== 1 ? 's' : ''} sans credentials enregistrés
        </span>
        <span className="text-xs text-gray-400 ml-1">(cliquer pour afficher)</span>
      </button>

      {open && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
          {withoutCreds.map((c) => (
            <button
              key={c.id}
              onClick={() => onSelect(c.id)}
              className="card text-left w-full border border-dashed border-gray-300 dark:border-gray-600 hover:border-primary-400 dark:hover:border-primary-500 bg-gray-50/50 dark:bg-gray-800/30 hover:bg-white dark:hover:bg-gray-800/60 transition-all group"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-medium text-sm text-gray-700 dark:text-gray-300 truncate group-hover:text-primary-600 dark:group-hover:text-primary-400">
                    {c.name}
                  </p>
                  <p className="text-xs text-gray-400 dark:text-gray-500 mt-0.5">Aucun credential</p>
                </div>
                <Plus size={16} className="text-gray-300 dark:text-gray-600 group-hover:text-primary-400 flex-shrink-0 transition-colors" />
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
