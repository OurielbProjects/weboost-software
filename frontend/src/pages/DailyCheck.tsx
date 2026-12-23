import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from '../utils/api';
import {
  Sun, Loader2, RefreshCw, Monitor, Smartphone, AlertTriangle, CheckCircle2, XCircle, Lightbulb, ExternalLink,
  ShieldCheck, Globe, Link2Off, Timer, Eye, TrendingUp, TrendingDown, X, KeyRound,
} from 'lucide-react';

interface Lh {
  error?: string;
  score?: number; performance?: number; accessibility?: number; bestPractices?: number; seo?: number;
  metrics?: { fcp: number | null; lcp: number | null; tbt: number | null; cls: number | null; si: number | null; ttfb: number | null; bytes: number | null };
}
interface Item {
  id: number;
  project_id: number;
  status: 'ok' | 'warning' | 'critical';
  created_at: string;
  shot_desktop: string | null;
  shot_mobile: string | null;
  trend: { mobile: number | null; desktop: number | null };
  data: {
    domain: string; url: string; customer: string | null;
    mobile: Lh; desktop: Lh;
    healthScore: number | null; uptime24: number | null; avgResponseMs: number | null; incidents24: number;
    ssl: { hasSSL: boolean; daysUntilExpiry: number | null } | null;
    domainExpiresDays: number | null;
    brokenLinks: { url: string; error: string }[];
    visual: { ok: boolean; verdict: string; issues: string[] } | null;
    issues: { level: 'critical' | 'warning'; text: string }[];
    advice: { id: string; title: string; detail: string; category: string; savingsMs: number; savingsKb: number }[];
  };
}

const card = 'rounded-3xl border border-gray-200 dark:border-white/[0.06] bg-white dark:bg-surface-800/70';
const STATUS = {
  critical: { label: 'À traiter', cls: 'bg-red-500/10 text-red-600 dark:text-red-400 ring-red-500/30', bar: 'from-red-500/70' },
  warning: { label: 'À surveiller', cls: 'bg-amber-400/10 text-amber-600 dark:text-amber-300 ring-amber-400/30', bar: 'from-amber-400/70' },
  ok: { label: 'En forme', cls: 'bg-green-500/10 text-green-600 dark:text-green-400 ring-green-500/30', bar: 'from-green-500/60' },
};
const CAT: Record<string, string> = { performance: 'Vitesse', accessibility: 'Accessibilité', 'best-practices': 'Bonnes pratiques', seo: 'SEO' };
const scoreColor = (v?: number) => (v == null ? '#9ca3af' : v >= 90 ? '#22c55e' : v >= 50 ? '#f59e0b' : '#ef4444');
const sec = (v: number | null | undefined) => (v == null ? '—' : `${(v / 1000).toFixed(1).replace('.', ',')} s`);
// seuils « bons » de Google pour les signaux web essentiels
const vital = (v: number | null | undefined, good: number, poor: number) => (v == null ? 'text-gray-400' : v <= good ? 'text-green-600 dark:text-green-400' : v <= poor ? 'text-amber-600 dark:text-amber-300' : 'text-red-600 dark:text-red-400');

function Ring({ value, label, size = 56 }: { value?: number; label: string; size?: number }) {
  const r = 22, c = 2 * Math.PI * r, v = value ?? 0;
  return (
    <div className="flex flex-col items-center gap-1">
      <svg width={size} height={size} viewBox="0 0 52 52" aria-label={`${label} ${value ?? '—'}/100`}>
        <circle cx="26" cy="26" r={r} fill="none" stroke="currentColor" strokeWidth="5" className="text-gray-200 dark:text-white/[0.07]" />
        <circle cx="26" cy="26" r={r} fill="none" stroke={scoreColor(value)} strokeWidth="5" strokeLinecap="round"
          strokeDasharray={`${(v / 100) * c} ${c}`} transform="rotate(-90 26 26)" />
        <text x="26" y="30.5" textAnchor="middle" fontSize="13" fontWeight="700" fill={scoreColor(value)}>{value ?? '–'}</text>
      </svg>
      <span className="text-[11px] text-gray-500 dark:text-gray-400 text-center leading-tight">{label}</span>
    </div>
  );
}

function Trend({ v }: { v: number | null }) {
  if (v == null || v === 0) return null;
  const up = v > 0;
  return (
    <span className={`inline-flex items-center gap-0.5 text-[11px] font-semibold ${up ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
      {up ? <TrendingUp size={12} /> : <TrendingDown size={12} />}{up ? '+' : ''}{v}
    </span>
  );
}

function SiteCard({ it, onZoom, onRerun, busy }: { it: Item; onZoom: (src: string, title: string) => void; onRerun: () => void; busy: boolean }) {
  const d = it.data;
  const st = STATUS[it.status];
  const m = d.mobile, dk = d.desktop;
  return (
    <article className={`${card} overflow-hidden`}>
      <div className={`h-1 bg-gradient-to-r ${st.bar} to-transparent`} />
      <div className="p-5 sm:p-6">
        {/* En-tête */}
        <div className="flex flex-wrap items-start justify-between gap-3 mb-5">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100 truncate">{d.domain}</h2>
              <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ring-1 ${st.cls}`}>{st.label}</span>
            </div>
            <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">{d.customer || '—'}</p>
          </div>
          <div className="flex items-center gap-2">
            <a href={d.url} target="_blank" rel="noreferrer" className="btn btn-secondary !py-1.5 !px-3 text-sm flex items-center gap-1.5"><ExternalLink size={14} /> Ouvrir</a>
            <Link to={`/projects/${it.project_id}`} className="btn btn-secondary !py-1.5 !px-3 text-sm">Fiche</Link>
            <button onClick={onRerun} disabled={busy} className="btn btn-secondary !py-1.5 !px-3 text-sm flex items-center gap-1.5" title="Refaire le check de ce site">
              <RefreshCw size={14} className={busy ? 'animate-spin' : ''} /> Refaire
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] gap-6">
          {/* Captures */}
          <div>
            <div className="flex gap-3 items-end">
              <button className="relative flex-1 min-w-0 group" onClick={() => it.shot_desktop && onZoom(it.shot_desktop, `${d.domain} — ordinateur`)} disabled={!it.shot_desktop}>
                <div className="rounded-xl overflow-hidden ring-1 ring-gray-200 dark:ring-white/10 bg-gray-100 dark:bg-black/30">
                  <div className="h-5 flex items-center gap-1 px-2 bg-gray-200/80 dark:bg-white/[0.06]">
                    <span className="w-1.5 h-1.5 rounded-full bg-red-400" /><span className="w-1.5 h-1.5 rounded-full bg-amber-400" /><span className="w-1.5 h-1.5 rounded-full bg-green-400" />
                  </div>
                  {it.shot_desktop
                    ? <img src={it.shot_desktop} alt={`Page d'accueil de ${d.domain} sur ordinateur`} className="w-full aspect-[16/10] object-cover object-top group-hover:opacity-90 transition" loading="lazy" />
                    : <div className="aspect-[16/10] flex items-center justify-center text-xs text-gray-400">Pas de capture</div>}
                </div>
                <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-black/60 text-white"><Monitor size={10} /> Ordinateur</span>
              </button>
              <button className="relative w-[26%] shrink-0 group" onClick={() => it.shot_mobile && onZoom(it.shot_mobile, `${d.domain} — mobile`)} disabled={!it.shot_mobile}>
                <div className="rounded-[14px] overflow-hidden ring-[3px] ring-gray-300 dark:ring-white/15 bg-gray-100 dark:bg-black/30">
                  {it.shot_mobile
                    ? <img src={it.shot_mobile} alt={`Page d'accueil de ${d.domain} sur mobile`} className="w-full aspect-[9/19] object-cover object-top group-hover:opacity-90 transition" loading="lazy" />
                    : <div className="aspect-[9/19] flex items-center justify-center text-[10px] text-gray-400 p-1 text-center">Pas de capture</div>}
                </div>
                <span className="absolute bottom-2 left-1/2 -translate-x-1/2 inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-black/60 text-white"><Smartphone size={10} /> Mobile</span>
              </button>
            </div>
            {d.visual && (
              <div className={`mt-3 flex items-start gap-2 text-sm rounded-xl px-3 py-2 ${d.visual.ok ? 'bg-green-500/[0.07] text-green-700 dark:text-green-300' : 'bg-red-500/10 text-red-700 dark:text-red-300'}`}>
                <Eye size={15} className="mt-0.5 shrink-0" />
                <span><b>Apparence :</b> {d.visual.verdict}{d.visual.issues?.length ? ` — ${d.visual.issues.join(' · ')}` : ''}</span>
              </div>
            )}
          </div>

          {/* Notes et état */}
          <div className="space-y-5">
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400 flex items-center gap-1.5"><Smartphone size={13} /> Mobile</span>
                <Trend v={it.trend.mobile} />
              </div>
              {m.error ? <p className="text-sm text-amber-600 dark:text-amber-300">Analyse impossible : {m.error}</p> : (
                <div className="grid grid-cols-4 gap-1">
                  <Ring value={m.performance} label="Vitesse" /><Ring value={m.seo} label="SEO" /><Ring value={m.accessibility} label="Accessibilité" /><Ring value={m.bestPractices} label="Bonnes pratiques" />
                </div>
              )}
            </div>
            <div className="flex items-center justify-between gap-3 rounded-2xl bg-gray-50 dark:bg-white/[0.03] px-4 py-3">
              <span className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400 flex items-center gap-1.5"><Monitor size={13} /> Vitesse ordinateur</span>
              {dk.error ? <span className="text-sm text-amber-600 dark:text-amber-300">indisponible</span> : (
                <span className="flex items-center gap-2"><Trend v={it.trend.desktop} /><b style={{ color: scoreColor(dk.performance) }} className="text-lg">{dk.performance}</b><span className="text-gray-400 text-sm">/100</span></span>
              )}
            </div>
            {!m.error && m.metrics && (
              <div className="grid grid-cols-3 gap-2 text-center">
                {[
                  ['Affichage principal', sec(m.metrics.lcp), vital(m.metrics.lcp, 2500, 4000), 'LCP : temps avant que le contenu principal soit visible (bon ≤ 2,5 s)'],
                  ['Blocage', m.metrics.tbt == null ? '—' : `${Math.round(m.metrics.tbt)} ms`, vital(m.metrics.tbt, 200, 600), 'TBT : temps où la page ne répond pas aux clics (bon ≤ 200 ms)'],
                  ['Stabilité', m.metrics.cls == null ? '—' : m.metrics.cls.toFixed(2).replace('.', ','), vital(m.metrics.cls, 0.1, 0.25), 'CLS : la mise en page qui saute pendant le chargement (bon ≤ 0,1)'],
                ].map(([l, v, c, t]) => (
                  <div key={l} className="rounded-xl bg-gray-50 dark:bg-white/[0.03] py-2 px-1" title={t}>
                    <div className={`text-base font-bold ${c}`}>{v}</div>
                    <div className="text-[11px] text-gray-500 dark:text-gray-400">{l}</div>
                  </div>
                ))}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 text-sm">
              <div className="flex items-center gap-2 text-gray-600 dark:text-gray-300"><Timer size={14} className="text-gray-400" />Dispo 24 h : <b>{d.uptime24 == null ? '—' : `${String(d.uptime24).replace('.', ',')} %`}</b></div>
              <div className="flex items-center gap-2 text-gray-600 dark:text-gray-300"><Timer size={14} className="text-gray-400" />Réponse : <b>{d.avgResponseMs == null ? '—' : `${d.avgResponseMs} ms`}</b></div>
              <div className="flex items-center gap-2 text-gray-600 dark:text-gray-300"><ShieldCheck size={14} className="text-gray-400" />SSL : <b>{!d.ssl ? '—' : !d.ssl.hasSSL ? 'absent' : d.ssl.daysUntilExpiry == null ? 'OK' : `${d.ssl.daysUntilExpiry} j`}</b></div>
              <div className="flex items-center gap-2 text-gray-600 dark:text-gray-300"><Globe size={14} className="text-gray-400" />Domaine : <b>{d.domainExpiresDays == null ? '—' : `${d.domainExpiresDays} j`}</b></div>
              <div className="flex items-center gap-2 text-gray-600 dark:text-gray-300 sm:col-span-2"><Link2Off size={14} className="text-gray-400" />Liens cassés : <b>{d.brokenLinks.length}</b></div>
            </div>
          </div>
        </div>

        {/* Problèmes + conseils */}
        {(d.issues.length > 0 || d.advice.length > 0) && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mt-6 pt-5 border-t border-gray-100 dark:border-white/[0.06]">
            <div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100 mb-2 flex items-center gap-1.5"><AlertTriangle size={15} className="text-amber-500" /> Ce qui ne va pas</h3>
              {d.issues.length === 0 ? <p className="text-sm text-gray-500 dark:text-gray-400 flex items-center gap-1.5"><CheckCircle2 size={14} className="text-green-500" /> Rien à signaler.</p> : (
                <ul className="space-y-1.5">
                  {d.issues.map((i, k) => (
                    <li key={k} className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
                      {i.level === 'critical' ? <XCircle size={15} className="text-red-500 mt-0.5 shrink-0" /> : <AlertTriangle size={15} className="text-amber-500 mt-0.5 shrink-0" />}{i.text}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100 mb-2 flex items-center gap-1.5"><Lightbulb size={15} className="text-cyan-500" /> Conseils pour améliorer</h3>
              {d.advice.length === 0 ? <p className="text-sm text-gray-500 dark:text-gray-400">Aucun conseil prioritaire.</p> : (
                <ol className="space-y-2">
                  {d.advice.slice(0, 6).map((a, k) => (
                    <li key={a.id} className="flex items-start gap-2 text-sm">
                      <span className="w-5 h-5 shrink-0 rounded-full bg-cyan-500/10 text-cyan-600 dark:text-cyan-300 text-[11px] font-bold flex items-center justify-center mt-px">{k + 1}</span>
                      <span className="text-gray-700 dark:text-gray-300">
                        {a.title}
                        <span className="text-gray-400 dark:text-gray-500">
                          {' · '}{CAT[a.category] || a.category}
                          {a.savingsMs >= 100 ? ` · gain ≈ ${(a.savingsMs / 1000).toFixed(1).replace('.', ',')} s` : ''}
                          {a.savingsKb >= 20 ? ` · ${a.savingsKb} Ko en moins` : ''}
                        </span>
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
        )}
      </div>
    </article>
  );
}

export default function DailyCheck() {
  const [dates, setDates] = useState<{ d: string; n: number }[]>([]);
  const [meta, setMeta] = useState<{ pagespeedKey: boolean; visualAi: boolean; today: string } | null>(null);
  const [date, setDate] = useState<string>('');
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [rerun, setRerun] = useState<number | null>(null);
  const [zoom, setZoom] = useState<{ src: string; title: string } | null>(null);
  const [filter, setFilter] = useState<'all' | 'problems'>('all');

  const loadDates = () => axios.get('/api/daily-check/dates').then((r) => {
    setDates(r.data.dates); setRunning(r.data.running);
    setMeta({ pagespeedKey: r.data.pagespeedKey, visualAi: r.data.visualAi, today: r.data.today });
    return r.data;
  });
  const load = (d?: string) => {
    setLoading(true);
    return axios.get('/api/daily-check', { params: d ? { date: d } : {} })
      .then((r) => { setItems(r.data.items); setDate(r.data.date); setRunning(r.data.running); })
      .finally(() => setLoading(false));
  };
  useEffect(() => { loadDates(); load(); }, []);

  // pendant un check, on rafraîchit toutes les 15 s
  useEffect(() => {
    if (!running) return;
    const t = setInterval(async () => {
      const r = await loadDates();
      if (!r.running) { setRerun(null); load(r.dates[0]?.d); } else if (date === r.today) load(date);
    }, 15000);
    return () => clearInterval(t);
  }, [running, date]);

  const start = async (projectId?: number) => {
    if (projectId) setRerun(projectId);
    const r = await axios.post('/api/daily-check/run', projectId ? { projectId } : {});
    setRunning(!!r.data.running);
  };

  const counts = useMemo(() => ({
    critical: items.filter((i) => i.status === 'critical').length,
    warning: items.filter((i) => i.status === 'warning').length,
    ok: items.filter((i) => i.status === 'ok').length,
    perf: items.filter((i) => i.data.mobile.performance != null).length
      ? Math.round(items.reduce((s, i) => s + (i.data.mobile.performance ?? 0), 0) / items.filter((i) => i.data.mobile.performance != null).length)
      : null,
  }), [items]);
  const shown = filter === 'all' ? items : items.filter((i) => i.status !== 'ok');
  const when = items[0]?.created_at ? new Date(items[0].created_at) : null;

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
        <div>
          <h1 className="text-3xl font-bold text-gray-900 dark:text-gray-100 flex items-center gap-3"><Sun className="text-amber-400" size={28} /> Check du matin</h1>
          <p className="text-gray-600 dark:text-gray-400 mt-2">Chaque jour à 9 h : vitesse, SEO, sécurité, disponibilité et aperçu de la page d'accueil de chaque site de vos clients actifs.</p>
        </div>
        <div className="flex items-center gap-2">
          {dates.length > 0 && (
            <select value={date} onChange={(e) => load(e.target.value)} className="input !w-auto !py-2 text-sm" aria-label="Jour du check">
              {dates.map((x) => <option key={x.d} value={x.d}>{new Date(`${x.d}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'short', day: '2-digit', month: 'short' })}</option>)}
            </select>
          )}
          <button onClick={() => start()} disabled={running} className="btn btn-primary flex items-center gap-2">
            {running ? <Loader2 size={18} className="animate-spin" /> : <RefreshCw size={18} />}
            {running ? 'Check en cours…' : 'Lancer maintenant'}
          </button>
        </div>
      </div>

      {meta && !meta.pagespeedKey && (
        <div className={`${card} p-4 mb-6 flex items-start gap-3 border-amber-300/50 dark:border-amber-400/20`}>
          <KeyRound className="text-amber-500 mt-0.5 shrink-0" size={18} />
          <p className="text-sm text-gray-700 dark:text-gray-300">
            <b>Clé PageSpeed absente.</b> Sans elle, Google limite fortement les analyses et les notes peuvent manquer. Elle est gratuite (25 000 analyses par jour) :
            ajoutez <code className="px-1 rounded bg-gray-100 dark:bg-white/10">PAGESPEED_API_KEY</code> dans <code className="px-1 rounded bg-gray-100 dark:bg-white/10">backend/.env</code> sur le serveur.
          </p>
        </div>
      )}

      {running && (
        <div className={`${card} p-4 mb-6 flex items-center gap-3 text-sm text-gray-700 dark:text-gray-300`}>
          <Loader2 className="animate-spin text-cyan-500" size={18} /> Analyse en cours : environ 1 minute par site. La page se met à jour toute seule.
        </div>
      )}

      {loading ? (
        <div className="flex items-center gap-2 text-gray-500"><Loader2 className="animate-spin" size={18} /> Chargement…</div>
      ) : items.length === 0 ? (
        <div className={`${card} p-10 text-center`}>
          <Sun className="mx-auto text-amber-400 mb-3" size={36} />
          <p className="text-gray-900 dark:text-gray-100 font-semibold">Pas encore de check</p>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">Le premier aura lieu demain à 9 h, ou lancez-le maintenant.</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
            {[
              ['À traiter', counts.critical, 'text-red-500'],
              ['À surveiller', counts.warning, 'text-amber-500'],
              ['En forme', counts.ok, 'text-green-500'],
              ['Vitesse mobile moyenne', counts.perf == null ? '—' : `${counts.perf}/100`, ''],
            ].map(([l, v, c]) => (
              <div key={l as string} className={`${card} p-5`}>
                <div className={`text-3xl font-bold ${c || ''}`} style={!c ? { color: scoreColor(counts.perf ?? undefined) } : undefined}>{v}</div>
                <div className="text-sm text-gray-500 dark:text-gray-400 mt-1">{l}</div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="inline-flex rounded-xl bg-gray-100 dark:bg-white/[0.05] p-1 text-sm">
              {(['all', 'problems'] as const).map((f) => (
                <button key={f} onClick={() => setFilter(f)} className={`px-3 py-1.5 rounded-lg transition ${filter === f ? 'bg-white dark:bg-white/10 shadow-sm font-semibold text-gray-900 dark:text-gray-100' : 'text-gray-500 dark:text-gray-400'}`}>
                  {f === 'all' ? `Tous (${items.length})` : `À regarder (${counts.critical + counts.warning})`}
                </button>
              ))}
            </div>
            {when && <span className="text-xs text-gray-500 dark:text-gray-400">Fait le {when.toLocaleString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}{meta?.visualAi ? ' · aperçu vérifié par l’IA' : ''}</span>}
          </div>

          <div className="space-y-6">
            {shown.map((it) => (
              <SiteCard key={it.id} it={it} onZoom={(src, title) => setZoom({ src, title })} onRerun={() => start(it.project_id)} busy={running && (rerun === it.project_id || rerun === null)} />
            ))}
            {shown.length === 0 && <p className="text-sm text-gray-500 dark:text-gray-400 flex items-center gap-2"><CheckCircle2 size={16} className="text-green-500" /> Tous les sites sont en forme.</p>}
          </div>
        </>
      )}

      {zoom && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setZoom(null)} role="dialog" aria-label={zoom.title}>
          <div className="relative max-h-full max-w-5xl" onClick={(e) => e.stopPropagation()}>
            <button onClick={() => setZoom(null)} className="absolute -top-10 right-0 text-white/80 hover:text-white flex items-center gap-1 text-sm"><X size={18} /> Fermer</button>
            <img src={zoom.src} alt={zoom.title} className="max-h-[85vh] w-auto rounded-xl shadow-2xl" />
            <p className="text-white/70 text-sm mt-2 text-center">{zoom.title}</p>
          </div>
        </div>
      )}
    </div>
  );
}
