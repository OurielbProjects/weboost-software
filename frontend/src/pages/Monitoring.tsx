import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from '../utils/api';
import { Activity, CheckCircle2, Loader2, RefreshCw, Send, ShieldCheck, Timer, AlertTriangle, ExternalLink, Search } from 'lucide-react';

interface Site {
  id: number;
  domain: string;
  url: string;
  customerId: number | null;
  customer: string | null;
  health: number | null;
  state: 'up' | 'degraded' | 'down' | 'unknown';
  last: { at: string; code: number | null; ms: number | null; cause: string | null; detail: string | null } | null;
  incident: { kind: string; cause: string; label: string; advice: string; detail: string | null; since: string } | null;
  uptime: { d1: number | null; d7: number | null; d30: number; checks: number } | null;
  avgMs: number | null;
  bars: ('up' | 'degraded' | 'down' | 'none')[];
  spark: (number | null)[];
  ssl: { valid: boolean; days: number | null } | null;
  domainExpires: string | null;
}

interface Incident {
  id: number;
  kind: string;
  cause: string;
  label: string;
  detail: string | null;
  started_at: string;
  resolved_at: string | null;
  seconds: number;
  domain: string;
  customer_name: string | null;
}

const card = 'rounded-3xl border border-gray-200 dark:border-white/[0.06] bg-white dark:bg-surface-800/70';
const STATE: Record<Site['state'], { label: string; dot: string; text: string }> = {
  up: { label: 'En ligne', dot: 'bg-green-500', text: 'text-green-600 dark:text-green-400' },
  degraded: { label: 'Dégradé', dot: 'bg-amber-400', text: 'text-amber-600 dark:text-amber-300' },
  down: { label: 'En panne', dot: 'bg-red-500', text: 'text-red-600 dark:text-red-400' },
  unknown: { label: 'En attente', dot: 'bg-gray-400', text: 'text-gray-500' },
};
const BAR: Record<string, string> = { up: 'bg-green-500/80', degraded: 'bg-amber-400', down: 'bg-red-500', none: 'bg-gray-200 dark:bg-white/[0.06]' };

function ago(iso?: string | null) {
  if (!iso) return '—';
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return `il y a ${s} s`;
  if (s < 3600) return `il y a ${Math.round(s / 60)} min`;
  if (s < 86400) return `il y a ${Math.round(s / 3600)} h`;
  return `il y a ${Math.round(s / 86400)} j`;
}
function dur(sec: number) {
  if (sec < 60) return `${sec} s`;
  const m = Math.round(sec / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return h < 48 ? `${h} h ${String(m % 60).padStart(2, '0')}` : `${Math.round(h / 24)} j`;
}
const pct = (v: number | null | undefined) => (v == null ? '—' : `${(v * 100).toFixed(v >= 0.9995 ? 0 : 2)} %`);

function Spark({ data }: { data: (number | null)[] }) {
  const vals = data.filter((v): v is number => v != null);
  if (vals.length < 2) return <div className="h-8" />;
  const max = Math.max(...vals, 1000);
  const pts = data.map((v, i) => (v == null ? null : `${(i / (data.length - 1)) * 100},${30 - (v / max) * 26}`)).filter(Boolean).join(' ');
  return (
    <svg viewBox="0 0 100 32" preserveAspectRatio="none" className="w-full h-8" aria-hidden>
      <polyline points={pts} fill="none" stroke="#22d3ee" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function TelegramCard() {
  const [st, setSt] = useState<any>(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const load = () => axios.get('/api/monitor/telegram').then((r) => setSt(r.data)).catch(() => setSt(null));
  useEffect(() => { load(); }, []);
  const act = async (path: string, ok: string) => {
    setBusy(true); setMsg('');
    try { await axios.post(`/api/monitor/telegram/${path}`); setMsg(ok); await load(); }
    catch (e: any) { setMsg(e.response?.data?.error || 'Erreur'); }
    finally { setBusy(false); }
  };
  if (!st) return null;
  const connected = st.configured && st.chatId;
  return (
    <section className={`${card} p-4 space-y-2`}>
      <div className="flex items-center gap-2">
        <Send size={16} className="text-sky-500" />
        <h2 className="text-sm font-bold text-gray-900 dark:text-white">Alertes Telegram</h2>
        <span className={`ml-auto text-[11px] font-bold rounded-full px-2 py-0.5 ${connected ? 'bg-green-500/15 text-green-600 dark:text-green-400' : 'bg-amber-500/15 text-amber-600'}`}>{connected ? 'Connecté' : 'À configurer'}</span>
      </div>
      {!st.configured && (
        <ol className="text-xs text-gray-600 dark:text-gray-300 list-decimal pl-4 space-y-1">
          <li>Dans Telegram, ouvre <b>@BotFather</b>, envoie <code>/newbot</code> et choisis un nom (ex. « Weboost Alertes »).</li>
          <li>Copie le jeton qu'il te donne dans <code>backend/.env</code> sur le serveur : <code>TELEGRAM_BOT_TOKEN=…</code>, puis <code>pm2 restart all</code>.</li>
          <li>Reviens ici pour connecter la conversation.</li>
        </ol>
      )}
      {st.configured && !st.chatId && (
        <div className="text-xs text-gray-600 dark:text-gray-300 space-y-2">
          <p>Ouvre ton bot {st.bot ? <a className="underline font-semibold" href={`https://t.me/${st.bot}`} target="_blank" rel="noreferrer">@{st.bot}</a> : ''} dans Telegram et envoie <code>/start</code>, puis :</p>
          <button disabled={busy} onClick={() => act('detect', 'Conversation connectée ✓ (un message de bienvenue vient d\'être envoyé)')} className="min-h-[36px] px-3 rounded-xl bg-sky-500 text-white text-xs font-bold">Connecter ma conversation</button>
        </div>
      )}
      {connected && (
        <div className="text-xs text-gray-600 dark:text-gray-300 space-y-2">
          <p>Les pannes, rétablissements, sites dégradés et expirations (SSL, domaine) arrivent sur {st.chatName ? <b>{st.chatName}</b> : 'ta conversation'}{st.bot ? <> via <b>@{st.bot}</b></> : ''}.</p>
          <div className="flex gap-2">
            <button disabled={busy} onClick={() => act('test', 'Message de test envoyé ✓')} className="min-h-[34px] px-3 rounded-xl border border-gray-200 dark:border-white/10 text-xs font-semibold">Envoyer un test</button>
            <button disabled={busy} onClick={() => act('detect', 'Conversation mise à jour ✓')} className="min-h-[34px] px-3 rounded-xl border border-gray-200 dark:border-white/10 text-xs font-semibold">Changer de conversation</button>
          </div>
        </div>
      )}
      {msg && <p className="text-xs font-semibold text-primary-600 dark:text-primary-300">{msg}</p>}
    </section>
  );
}

export default function Monitoring() {
  const [sites, setSites] = useState<Site[] | null>(null);
  const [interval, setIntervalSec] = useState(120);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [checking, setChecking] = useState<number | null>(null);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'all' | 'problems'>('all');
  const [err, setErr] = useState('');
  const [, force] = useState(0);
  const timer = useRef<number | null>(null);

  const load = async () => {
    try {
      const [s, i] = await Promise.all([axios.get('/api/monitor/status'), axios.get('/api/monitor/incidents?days=30')]);
      setSites(s.data.sites);
      setIntervalSec(s.data.interval);
      setIncidents(i.data.incidents);
      setErr('');
    } catch (e: any) {
      setErr(e.response?.data?.error || 'Impossible de charger la surveillance');
    }
  };

  useEffect(() => {
    load();
    timer.current = window.setInterval(load, 20000);
    const t2 = window.setInterval(() => force((x) => x + 1), 5000); // « il y a … » toujours juste
    return () => { if (timer.current) window.clearInterval(timer.current); window.clearInterval(t2); document.title = 'WeBoost'; };
  }, []);

  const down = (sites || []).filter((s) => s.state === 'down');
  const degraded = (sites || []).filter((s) => s.state === 'degraded');
  useEffect(() => {
    document.title = down.length ? `🔴 ${down.length} site${down.length > 1 ? 's' : ''} en panne · Weboost` : 'Surveillance · Weboost';
  }, [down.length]);

  const checkNow = async (id: number) => {
    setChecking(id);
    try { await axios.post(`/api/monitor/check/${id}`, {}, { timeout: 60000 }); await load(); }
    catch (e: any) { alert(e.response?.data?.error || 'Erreur'); }
    finally { setChecking(null); }
  };

  const shown = useMemo(() => (sites || [])
    .filter((s) => filter === 'all' || s.state === 'down' || s.state === 'degraded' || (s.ssl && s.ssl.days != null && s.ssl.days <= 14))
    .filter((s) => !q || `${s.domain} ${s.customer}`.toLowerCase().includes(q.toLowerCase())), [sites, q, filter]);

  if (err) return <div className="p-6 text-red-500">{err}</div>;
  if (!sites) return <div className="p-6 flex items-center gap-2 text-gray-500"><Loader2 size={18} className="animate-spin" /> Chargement de la surveillance…</div>;

  const withUptime = sites.filter((s) => s.uptime);
  const globalUptime = withUptime.length ? withUptime.reduce((t, s) => t + (s.uptime!.d1 ?? s.uptime!.d30), 0) / withUptime.length : null;
  const avg = sites.filter((s) => s.avgMs).map((s) => s.avgMs!) ;
  const avgMs = avg.length ? Math.round(avg.reduce((a, b) => a + b, 0) / avg.length) : null;
  const allGood = down.length === 0 && degraded.length === 0;

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 dark:text-white">Surveillance</h1>
          <p className="text-sm text-gray-500 mt-1">Chaque site est vérifié toutes les {Math.round(interval / 60)} min · une panne est confirmée par une 2ᵉ vérification avant l'alerte.</p>
        </div>
        <button onClick={() => { axios.post('/api/monitor/run'); setTimeout(load, 8000); }} className="flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold text-white" style={{ background: 'linear-gradient(135deg,#06b6d4,#6366f1)' }}>
          <RefreshCw size={15} /> Tout vérifier maintenant
        </button>
      </header>

      {/* bandeau d'état général */}
      <div className={`rounded-3xl p-5 flex flex-wrap items-center gap-4 border ${allGood ? 'border-green-500/30 bg-green-500/10' : down.length ? 'border-red-500/40 bg-red-500/10' : 'border-amber-500/40 bg-amber-500/10'}`}>
        {allGood ? <CheckCircle2 className="text-green-500" size={34} /> : <span className="relative flex h-8 w-8"><span className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-60 ${down.length ? 'bg-red-500' : 'bg-amber-400'}`} /><span className={`relative inline-flex h-8 w-8 rounded-full ${down.length ? 'bg-red-500' : 'bg-amber-400'}`} /></span>}
        <div className="flex-1 min-w-[220px]">
          <div className="text-lg font-bold text-gray-900 dark:text-white">
            {allGood ? 'Tous les sites sont en ligne' : down.length ? `${down.length} site${down.length > 1 ? 's' : ''} en panne` : `${degraded.length} site${degraded.length > 1 ? 's' : ''} dégradé${degraded.length > 1 ? 's' : ''}`}
          </div>
          <div className="text-sm text-gray-600 dark:text-gray-300">{sites.length} sites surveillés · dernière mise à jour {ago(sites.map((s) => s.last?.at).filter(Boolean).sort().pop() || null)}</div>
        </div>
        <div className="flex flex-wrap gap-6">
          {[
            { icon: Activity, label: 'Disponibilité 24 h', value: pct(globalUptime) },
            { icon: Timer, label: 'Temps de réponse', value: avgMs ? `${(avgMs / 1000).toFixed(2)} s` : '—' },
            { icon: AlertTriangle, label: 'Incidents 30 j', value: String(incidents.filter((i) => i.kind === 'down').length) },
          ].map(({ icon: I, label, value }) => (
            <div key={label}>
              <div className="text-[11px] font-bold tracking-wider text-gray-500 flex items-center gap-1"><I size={12} /> {label.toUpperCase()}</div>
              <div className="text-xl font-bold text-gray-900 dark:text-white">{value}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap gap-5 items-start">
        <div className="flex-[999_1_620px] min-w-0 space-y-3">
          <div className="flex flex-wrap gap-2 items-center">
            <div className="relative flex-1 min-w-[200px]">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chercher un site ou un client" className="w-full min-h-[40px] rounded-xl border border-gray-200 dark:border-white/10 bg-transparent pl-9 pr-3 text-sm text-gray-900 dark:text-white" />
            </div>
            {(['all', 'problems'] as const).map((f) => (
              <button key={f} onClick={() => setFilter(f)} className={`min-h-[40px] px-3 rounded-xl text-xs font-bold ${filter === f ? 'bg-primary-400 text-[#04121a]' : 'bg-gray-100 dark:bg-white/[0.06] text-gray-600 dark:text-gray-300'}`}>
                {f === 'all' ? `Tous (${sites.length})` : `À surveiller (${down.length + degraded.length})`}
              </button>
            ))}
          </div>

          {shown.length === 0 && <div className={`${card} p-8 text-center text-sm text-gray-400`}>{sites.length ? 'Aucun site dans ce filtre.' : 'Aucun site actif à surveiller. Ajoute des projets dans « Projects ».'}</div>}

          {shown.map((s) => {
            const st = STATE[s.state];
            return (
              <article key={s.id} className={`${card} p-4 ${s.state === 'down' ? 'ring-2 ring-red-500/50' : ''}`}>
                <div className="flex flex-wrap items-start gap-3">
                  <span className="relative flex h-3 w-3 mt-1.5">
                    {s.state !== 'up' && s.state !== 'unknown' && <span className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-60 ${st.dot}`} />}
                    <span className={`relative inline-flex h-3 w-3 rounded-full ${st.dot}`} />
                  </span>
                  <div className="flex-1 min-w-[200px]">
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      <a href={/^https?:/i.test(s.url) ? s.url : `https://${s.url}`} target="_blank" rel="noreferrer" className="font-bold text-gray-900 dark:text-white hover:underline inline-flex items-center gap-1">{s.domain} <ExternalLink size={12} className="opacity-50" /></a>
                      <span className="text-sm text-gray-500">{s.customer || '—'}</span>
                    </div>
                    <div className={`text-xs font-bold ${st.text}`}>
                      {st.label}
                      {s.incident ? ` · ${s.incident.label} · depuis ${ago(s.incident.since).replace('il y a ', '')}` : s.last?.cause && s.state !== 'up' ? ` · ${s.last.cause}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-4 text-xs text-gray-500">
                    <div><div className="font-bold text-gray-900 dark:text-white text-sm">{pct(s.uptime?.d1 ?? null)}</div>24 h</div>
                    <div><div className="font-bold text-gray-900 dark:text-white text-sm">{pct(s.uptime?.d30 ?? null)}</div>30 j</div>
                    <div><div className="font-bold text-gray-900 dark:text-white text-sm">{s.last?.ms != null ? `${(s.last.ms / 1000).toFixed(2)} s` : '—'}</div>réponse</div>
                    <button onClick={() => checkNow(s.id)} disabled={checking === s.id} aria-label={`Vérifier ${s.domain} maintenant`} title="Vérifier maintenant" className="w-9 h-9 rounded-xl border border-gray-200 dark:border-white/10 flex items-center justify-center text-gray-600 dark:text-gray-300">
                      {checking === s.id ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                    </button>
                  </div>
                </div>

                {s.incident && (
                  <div className={`mt-3 rounded-2xl p-3 text-sm ${s.incident.kind === 'down' ? 'bg-red-500/10 text-red-800 dark:text-red-200' : 'bg-amber-500/10 text-amber-800 dark:text-amber-200'}`}>
                    <div className="font-bold">{s.incident.label}</div>
                    {s.incident.detail && <div className="text-xs opacity-80 font-mono mt-0.5 break-all">{s.incident.detail}</div>}
                    {s.incident.advice && <div className="mt-1">💡 {s.incident.advice}</div>}
                  </div>
                )}

                <div className="mt-3 flex items-end gap-4">
                  <div className="flex-1 min-w-0">
                    <div className="flex gap-[2px] h-6" title="Dernières 24 h (une barre = 30 min)">
                      {s.bars.map((b, i) => <div key={i} className={`flex-1 rounded-sm ${BAR[b]}`} />)}
                    </div>
                    <div className="flex justify-between text-[10px] text-gray-400 mt-1"><span>il y a 24 h</span><span>maintenant</span></div>
                  </div>
                  <div className="w-28 hidden sm:block"><Spark data={s.spark} /><div className="text-[10px] text-gray-400 text-center">temps de réponse</div></div>
                </div>

                <div className="mt-2 flex flex-wrap gap-3 text-[11px] text-gray-500">
                  <span className="inline-flex items-center gap-1"><ShieldCheck size={12} className={s.ssl?.valid ? 'text-green-500' : 'text-gray-400'} />
                    {s.ssl ? (s.ssl.valid ? `SSL valide${s.ssl.days != null ? ` · ${s.ssl.days} j` : ''}` : /^http:/i.test(s.url) ? 'Pas de HTTPS' : 'SSL invalide') : 'SSL —'}
                  </span>
                  {s.domainExpires && <span>Domaine : expire le {new Date(s.domainExpires).toLocaleDateString('fr-FR')}</span>}
                  <span>Vérifié {ago(s.last?.at)}</span>
                  {s.customerId && <Link to={`/customers/${s.customerId}`} className="underline">Fiche client</Link>}
                </div>
              </article>
            );
          })}
        </div>

        <aside className="flex-[1_1_320px] min-w-[290px] space-y-5">
          <TelegramCard />
          <section className={`${card} p-4`}>
            <h2 className="text-sm font-bold text-gray-900 dark:text-white mb-2">Incidents · 30 jours</h2>
            {incidents.length === 0 && <p className="text-sm text-gray-400 py-4 text-center">Aucun incident 🎉</p>}
            <ol className="relative border-l border-gray-200 dark:border-white/10 ml-1.5 space-y-3 max-h-[640px] overflow-y-auto">
              {incidents.map((i) => (
                <li key={i.id} className="ml-4">
                  <span className={`absolute -left-[5px] mt-1.5 h-2.5 w-2.5 rounded-full ${!i.resolved_at ? 'bg-red-500 animate-pulse' : i.kind === 'down' ? 'bg-red-400' : 'bg-amber-400'}`} />
                  <div className="text-xs text-gray-400">{new Date(i.started_at).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</div>
                  <div className="text-sm font-semibold text-gray-900 dark:text-white">{i.customer_name || '—'} · {i.domain}</div>
                  <div className="text-xs text-gray-600 dark:text-gray-300">{i.label}</div>
                  <div className={`text-xs font-bold ${i.resolved_at ? 'text-green-600 dark:text-green-400' : 'text-red-500'}`}>{i.resolved_at ? `Rétabli après ${dur(i.seconds)}` : `En cours depuis ${dur(i.seconds)}`}</div>
                </li>
              ))}
            </ol>
          </section>
        </aside>
      </div>
    </div>
  );
}
