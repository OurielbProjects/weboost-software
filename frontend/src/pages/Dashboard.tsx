import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from '../utils/api';
import { useAuthStore } from '../store/authStore';
import {
  ExternalLink, AlertTriangle, CheckCircle, XCircle,
  Shield, ShieldOff, ShieldAlert, Gauge, Link as LinkIcon,
  Server, Clock, TrendingUp, Activity,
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
}

function ScoreBar({ score, label }: { score: number; label: string }) {
  const color =
    score >= 80 ? 'bg-green-500' : score >= 50 ? 'bg-yellow-500' : 'bg-red-500';
  const textColor =
    score >= 80 ? 'text-green-600 dark:text-green-400' : score >= 50 ? 'text-yellow-600 dark:text-yellow-400' : 'text-red-600 dark:text-red-400';
  return (
    <div>
      <div className="flex justify-between text-xs mb-1">
        <span className="text-gray-500 dark:text-gray-400">{label}</span>
        <span className={`font-semibold ${textColor}`}>{score}/100</span>
      </div>
      <div className="w-full bg-gray-200 dark:bg-gray-700 rounded-full h-2">
        <div
          className={`${color} h-2 rounded-full transition-all duration-500`}
          style={{ width: `${score}%` }}
        />
      </div>
    </div>
  );
}

function HealthCircle({ score }: { score: number }) {
  const r = 38;
  const circ = 2 * Math.PI * r;
  const offset = circ - (score / 100) * circ;
  const color = score >= 80 ? '#22c55e' : score >= 50 ? '#eab308' : '#ef4444';
  return (
    <div className="relative inline-flex items-center justify-center">
      <svg width="96" height="96" viewBox="0 0 96 96">
        <circle cx="48" cy="48" r={r} fill="none" stroke="#e5e7eb" strokeWidth="8" className="dark:stroke-gray-700" />
        <circle
          cx="48" cy="48" r={r}
          fill="none"
          stroke={color}
          strokeWidth="8"
          strokeDasharray={circ}
          strokeDashoffset={offset}
          strokeLinecap="round"
          transform="rotate(-90 48 48)"
        />
      </svg>
      <div className="absolute text-center leading-none">
        <span className="text-xl font-bold" style={{ color }}>{score}</span>
        <span className="text-[10px] text-gray-400 dark:text-gray-500 block">/100</span>
      </div>
    </div>
  );
}

function SSLBadge({ ssl }: { ssl: any }) {
  if (!ssl || !ssl.hasSSL) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400">
        <ShieldOff size={12} /> Sans SSL
      </span>
    );
  }
  if (!ssl.valid || (ssl.daysUntilExpiry !== undefined && ssl.daysUntilExpiry < 0)) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400">
        <ShieldOff size={12} /> SSL expiré
      </span>
    );
  }
  if (ssl.daysUntilExpiry !== undefined && ssl.daysUntilExpiry < 30) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium bg-yellow-100 dark:bg-yellow-900/30 text-yellow-700 dark:text-yellow-400">
        <ShieldAlert size={12} /> SSL expire dans {ssl.daysUntilExpiry}j
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400">
      <Shield size={12} /> SSL valide {ssl.daysUntilExpiry !== undefined ? `(${ssl.daysUntilExpiry}j)` : ''}
    </span>
  );
}

// ─── Dashboard Admin ───────────────────────────────────────────────────────
function AdminDashboard({ projects }: { projects: Project[] }) {
  const navigate = useNavigate();

  const healthy = projects.filter((p) => (p.health_score ?? 100) >= 80).length;
  const warning = projects.filter((p) => {
    const s = p.health_score ?? 100;
    return s >= 50 && s < 80;
  }).length;
  const critical = projects.filter((p) => (p.health_score ?? 100) < 50).length;
  const totalAlerts = projects.reduce((acc, p) => acc + (p.alerts?.length ?? 0), 0);

  const sorted = [...projects].sort((a, b) => (a.health_score ?? 100) - (b.health_score ?? 100));

  return (
    <div>
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-gray-900 dark:text-gray-100">Dashboard</h1>
        <p className="text-gray-600 dark:text-gray-400 mt-1">Vue globale de tous vos sites</p>
      </div>

      {/* Stats résumé */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        <div className="card text-center">
          <p className="text-3xl font-bold text-gray-900 dark:text-gray-100">{projects.length}</p>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">Sites gérés</p>
        </div>
        <div className="card text-center">
          <p className="text-3xl font-bold text-green-600 dark:text-green-400">{healthy}</p>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">Sains (≥ 80)</p>
        </div>
        <div className="card text-center">
          <p className="text-3xl font-bold text-yellow-600 dark:text-yellow-400">{warning}</p>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">À surveiller</p>
        </div>
        <div className="card text-center">
          <p className="text-3xl font-bold text-red-600 dark:text-red-400">{critical + totalAlerts > 0 ? critical : 0}</p>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">Critiques / {totalAlerts} alertes</p>
        </div>
      </div>

      {/* Sites à problèmes en premier */}
      {projects.length === 0 ? (
        <div className="card text-center py-12 text-gray-500 dark:text-gray-400">
          Aucun projet — ajoutez-en un via l'onglet Projects.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {sorted.map((project) => {
            const score = project.health_score ?? 100;
            const borderColor =
              score >= 80 ? 'border-green-200 dark:border-green-800' :
              score >= 50 ? 'border-yellow-200 dark:border-yellow-800' :
              'border-red-200 dark:border-red-800';
            const brokenCount = project.broken_links?.length ?? 0;
            const serverUp = project.server_status?.status === 'active';

            return (
              <div
                key={project.id}
                className={`card border-2 ${borderColor} cursor-pointer hover:shadow-lg transition-all`}
                onClick={() => navigate(`/projects/${project.id}`)}
              >
                <div className="flex items-start justify-between mb-3">
                  <div className="flex-1 min-w-0">
                    <h3 className="font-semibold text-gray-900 dark:text-gray-100 truncate">
                      {project.domain}
                    </h3>
                    {project.customer_name && (
                      <p className="text-xs text-gray-500 dark:text-gray-400 truncate">{project.customer_name}</p>
                    )}
                  </div>
                  <a
                    href={project.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    className="ml-2 text-gray-400 hover:text-primary-600 dark:hover:text-primary-400 flex-shrink-0"
                  >
                    <ExternalLink size={16} />
                  </a>
                </div>

                <div className="flex items-center justify-between mb-3">
                  <div className="flex flex-col">
                    <span className="text-xs text-gray-500 dark:text-gray-400">Score santé</span>
                    <span className={`text-2xl font-bold ${
                      score >= 80 ? 'text-green-600 dark:text-green-400' :
                      score >= 50 ? 'text-yellow-600 dark:text-yellow-400' :
                      'text-red-600 dark:text-red-400'
                    }`}>{score}/100</span>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <SSLBadge ssl={project.ssl_data} />
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium ${
                      serverUp
                        ? 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400'
                        : 'bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400'
                    }`}>
                      {serverUp ? <CheckCircle size={12} /> : <XCircle size={12} />}
                      {serverUp ? `En ligne (${project.server_status?.responseTime ?? '?'}ms)` : 'Hors ligne'}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between text-xs text-gray-500 dark:text-gray-400 pt-2 border-t border-gray-100 dark:border-gray-700">
                  <span className={`flex items-center gap-1 ${brokenCount > 0 ? 'text-red-500 dark:text-red-400 font-medium' : ''}`}>
                    <LinkIcon size={12} />
                    {brokenCount > 0 ? `${brokenCount} lien(s) cassé(s)` : '0 lien cassé'}
                  </span>
                  {project.last_analyzed_at && (
                    <span className="flex items-center gap-1">
                      <Clock size={12} />
                      {new Date(project.last_analyzed_at).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                    </span>
                  )}
                </div>

                {project.alerts && project.alerts.length > 0 && (
                  <div className="mt-2 pt-2 border-t border-gray-100 dark:border-gray-700 space-y-1">
                    {project.alerts.slice(0, 2).map((a: any, i: number) => (
                      <p key={i} className="text-xs text-yellow-700 dark:text-yellow-400 flex items-center gap-1">
                        <AlertTriangle size={11} />
                        {a.message || a.type}
                      </p>
                    ))}
                    {project.alerts.length > 2 && (
                      <p className="text-xs text-gray-400">+ {project.alerts.length - 2} autre(s)...</p>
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

// ─── Dashboard Client ───────────────────────────────────────────────────────
function ClientDashboard({ projects, userName }: { projects: Project[]; userName: string }) {
  const navigate = useNavigate();

  if (projects.length === 0) {
    return (
      <div className="text-center py-20">
        <Activity size={48} className="mx-auto mb-4 text-gray-300 dark:text-gray-600" />
        <p className="text-gray-600 dark:text-gray-400">Aucun site configuré pour votre compte.</p>
        <p className="text-sm text-gray-400 dark:text-gray-500 mt-1">Contactez votre administrateur.</p>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-gray-900 dark:text-gray-100">Mon espace</h1>
        <p className="text-gray-600 dark:text-gray-400 mt-1">Bonjour {userName}, voici l'état de vos sites</p>
      </div>

      <div className="space-y-6">
        {projects.map((project) => {
          const score = project.health_score ?? 100;
          const ssl = project.ssl_data ?? {};
          const perf = project.performance_data ?? {};
          const serverUp = project.server_status?.status === 'active';
          const brokenCount = project.broken_links?.length ?? 0;

          return (
            <div key={project.id} className="card">
              {/* En-tête */}
              <div className="flex items-start justify-between mb-6">
                <div>
                  <h2 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{project.domain}</h2>
                  <a
                    href={project.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-sm text-primary-600 dark:text-primary-400 hover:underline flex items-center gap-1 mt-1"
                  >
                    <ExternalLink size={14} /> Visiter le site
                  </a>
                </div>
                <button
                  onClick={() => navigate(`/projects/${project.id}`)}
                  className="btn btn-secondary text-sm"
                >
                  Voir le détail →
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Score de santé global */}
                <div className="flex flex-col items-center justify-center p-4 bg-gray-50 dark:bg-gray-800/50 rounded-xl">
                  <HealthCircle score={score} />
                  <p className="mt-3 font-semibold text-gray-700 dark:text-gray-300">Score de santé global</p>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 text-center">
                    {score >= 80 ? 'Excellent — votre site est en très bonne santé' :
                     score >= 50 ? 'Moyen — quelques points à améliorer' :
                     'Critique — des problèmes nécessitent votre attention'}
                  </p>
                </div>

                {/* Métriques principales */}
                <div className="lg:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-4">
                  {/* Serveur */}
                  <div className={`p-4 rounded-xl border-2 ${serverUp ? 'border-green-200 dark:border-green-800 bg-green-50 dark:bg-green-900/10' : 'border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/10'}`}>
                    <div className="flex items-center gap-2 mb-2">
                      <Server size={18} className={serverUp ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'} />
                      <span className="text-sm font-medium text-gray-700 dark:text-gray-300">Serveur</span>
                    </div>
                    <p className={`text-lg font-bold ${serverUp ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                      {serverUp ? 'En ligne' : 'Hors ligne'}
                    </p>
                    {serverUp && project.server_status?.responseTime && (
                      <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                        Temps de réponse : {project.server_status.responseTime}ms
                      </p>
                    )}
                  </div>

                  {/* SSL */}
                  <div className={`p-4 rounded-xl border-2 ${
                    ssl.hasSSL && ssl.valid && (ssl.daysUntilExpiry ?? 999) >= 30
                      ? 'border-green-200 dark:border-green-800 bg-green-50 dark:bg-green-900/10'
                      : ssl.hasSSL && (ssl.daysUntilExpiry ?? 0) < 30 && (ssl.daysUntilExpiry ?? 0) >= 0
                      ? 'border-yellow-200 dark:border-yellow-800 bg-yellow-50 dark:bg-yellow-900/10'
                      : 'border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/10'
                  }`}>
                    <div className="flex items-center gap-2 mb-2">
                      <Shield size={18} className={
                        ssl.hasSSL && ssl.valid && (ssl.daysUntilExpiry ?? 999) >= 30
                          ? 'text-green-600 dark:text-green-400'
                          : ssl.hasSSL && (ssl.daysUntilExpiry ?? 0) >= 0
                          ? 'text-yellow-600 dark:text-yellow-400'
                          : 'text-red-600 dark:text-red-400'
                      } />
                      <span className="text-sm font-medium text-gray-700 dark:text-gray-300">Certificat SSL</span>
                    </div>
                    {ssl.hasSSL ? (
                      <>
                        <p className={`text-lg font-bold ${ssl.valid ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                          {ssl.valid ? 'Sécurisé' : 'Expiré'}
                        </p>
                        {ssl.daysUntilExpiry !== undefined && (
                          <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                            {ssl.daysUntilExpiry > 0
                              ? `Expire dans ${ssl.daysUntilExpiry} jours`
                              : 'Certificat expiré !'}
                          </p>
                        )}
                        {ssl.issuer && (
                          <p className="text-xs text-gray-400 dark:text-gray-500 mt-0.5 truncate">{ssl.issuer}</p>
                        )}
                      </>
                    ) : (
                      <>
                        <p className="text-lg font-bold text-red-600 dark:text-red-400">Non sécurisé</p>
                        <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">Pas de certificat HTTPS</p>
                      </>
                    )}
                  </div>

                  {/* Liens cassés */}
                  <div className={`p-4 rounded-xl border-2 ${brokenCount === 0 ? 'border-green-200 dark:border-green-800 bg-green-50 dark:bg-green-900/10' : 'border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/10'}`}>
                    <div className="flex items-center gap-2 mb-2">
                      <LinkIcon size={18} className={brokenCount === 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'} />
                      <span className="text-sm font-medium text-gray-700 dark:text-gray-300">Liens</span>
                    </div>
                    <p className={`text-lg font-bold ${brokenCount === 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                      {brokenCount === 0 ? 'Parfait' : `${brokenCount} cassé(s)`}
                    </p>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                      {brokenCount === 0 ? 'Aucun lien cassé détecté' : 'Des liens retournent des erreurs'}
                    </p>
                  </div>
                </div>
              </div>

              {/* Scores détaillés */}
              {Object.keys(perf).length > 0 && (
                <div className="mt-6 pt-6 border-t border-gray-200 dark:border-gray-700">
                  <div className="flex items-center gap-2 mb-4">
                    <Gauge size={18} className="text-primary-600 dark:text-primary-400" />
                    <h3 className="font-semibold text-gray-700 dark:text-gray-300">Scores de qualité (Google Lighthouse)</h3>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    {perf.performance !== undefined && (
                      <ScoreBar score={perf.performance} label="Performance" />
                    )}
                    {perf.accessibility !== undefined && (
                      <ScoreBar score={perf.accessibility} label="Accessibilité" />
                    )}
                    {perf.seo !== undefined && (
                      <ScoreBar score={perf.seo} label="SEO" />
                    )}
                    {perf.bestPractices !== undefined && (
                      <ScoreBar score={perf.bestPractices} label="Bonnes pratiques" />
                    )}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mt-4">
                    {perf.loadTime !== undefined && (
                      <div className="text-center p-3 bg-gray-50 dark:bg-gray-800/50 rounded-lg">
                        <p className="text-xs text-gray-500 dark:text-gray-400">Chargement</p>
                        <p className="text-lg font-bold text-gray-900 dark:text-gray-100">{perf.loadTime}s</p>
                      </div>
                    )}
                    {perf.timeToInteractive !== undefined && (
                      <div className="text-center p-3 bg-gray-50 dark:bg-gray-800/50 rounded-lg">
                        <p className="text-xs text-gray-500 dark:text-gray-400">Interactivité</p>
                        <p className="text-lg font-bold text-gray-900 dark:text-gray-100">{perf.timeToInteractive}s</p>
                      </div>
                    )}
                    {perf.pageSize !== undefined && (
                      <div className="text-center p-3 bg-gray-50 dark:bg-gray-800/50 rounded-lg">
                        <p className="text-xs text-gray-500 dark:text-gray-400">Poids de la page</p>
                        <p className="text-lg font-bold text-gray-900 dark:text-gray-100">{perf.pageSize} KB</p>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Alertes actives */}
              {project.alerts && project.alerts.length > 0 && (
                <div className="mt-4 pt-4 border-t border-gray-200 dark:border-gray-700">
                  <div className="flex items-center gap-2 mb-3">
                    <AlertTriangle size={16} className="text-yellow-600 dark:text-yellow-400" />
                    <h3 className="font-semibold text-gray-700 dark:text-gray-300 text-sm">
                      {project.alerts.length} alerte(s) active(s)
                    </h3>
                  </div>
                  <div className="space-y-1.5">
                    {project.alerts.map((alert: any, i: number) => (
                      <div
                        key={i}
                        className={`px-3 py-2 rounded-lg text-sm ${
                          alert.severity === 'critical'
                            ? 'bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-400'
                            : alert.severity === 'high'
                            ? 'bg-orange-50 dark:bg-orange-900/20 text-orange-700 dark:text-orange-400'
                            : 'bg-yellow-50 dark:bg-yellow-900/20 text-yellow-700 dark:text-yellow-400'
                        }`}
                      >
                        {alert.message}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Footer */}
              <div className="mt-4 pt-3 border-t border-gray-100 dark:border-gray-700 flex items-center justify-between text-xs text-gray-400 dark:text-gray-500">
                <span className="flex items-center gap-1">
                  <TrendingUp size={12} />
                  Analyse automatique toutes les heures
                </span>
                {project.last_analyzed_at && (
                  <span className="flex items-center gap-1">
                    <Clock size={12} />
                    Dernière analyse : {new Date(project.last_analyzed_at).toLocaleString('fr-FR', {
                      day: '2-digit', month: '2-digit', year: '2-digit',
                      hour: '2-digit', minute: '2-digit',
                    })}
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

// ─── Composant principal ────────────────────────────────────────────────────
export default function Dashboard() {
  const { user } = useAuthStore();
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    axios.get('/api/projects')
      .then((r) => setProjects(r.data.projects ?? []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin w-8 h-8 border-4 border-primary-600 border-t-transparent rounded-full" />
      </div>
    );
  }

  if (user?.role === 'client') {
    return <ClientDashboard projects={projects} userName={user.name} />;
  }

  return <AdminDashboard projects={projects} />;
}
