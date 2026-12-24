import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import axios from '../utils/api';
import {
  Play, Loader2, ArrowLeft, ArrowRight, ExternalLink, Volume2, Square, FileDown, ZoomIn, ZoomOut, Maximize2, Power, AlertTriangle,
  Users, CalendarDays, FileText,
} from 'lucide-react';
import TeamFeed from '../components/agents/TeamFeed';
import OfficeScene from '../components/agents/OfficeScene';
import QueueItem, { QueueEntry } from '../components/agents/QueueItem';
import { useAuthStore } from '../store/authStore';
import { webglAvailable } from '../utils/webgl';
import { profileFor, speakSequence, stopSpeaking, voiceAvailable } from '../utils/voice';
import { printReport } from '../utils/printReport';
import type { OfficeControls } from '../components/agents/office3d/Office3D';

const Office3D = lazy(() => import('../components/agents/office3d/Office3D'));

interface Agent {
  id: number;
  slug: string;
  name: string;
  role: string;
  type: 'secretary' | 'client' | 'accounting' | 'marketing' | 'design' | 'ads' | 'seo' | 'social';
  color: string;
  enabled: boolean;
  customer_id?: number | null;
  customer_name?: string;
  pending_count: number;
  sites_down?: number;
  last_report?: { summary: string; highlights: string[]; created_at: string; source: string } | null;
}

interface Overview {
  agents: Agent[];
  queue: QueueEntry[];
  lastRun: { status: string; started_at: string; finished_at?: string; error?: string } | null;
  running: boolean;
  connectors: { claude: boolean; sumit: boolean; meta: boolean; google: boolean };
}

const CONNECTORS: [keyof Overview['connectors'], string][] = [
  ['claude', 'IA Claude'], ['sumit', 'SUMIT'], ['meta', 'Meta Ads'], ['google', 'Google Ads'],
];

const fmtDate = (iso?: string) => (iso ? new Date(iso).toLocaleString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
const firstSentence = (s: string) => s.split(/(?<=[.!?])\s/)[0];

export default function Agents() {
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState('');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [speakingId, setSpeakingId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const use3D = useMemo(() => webglAvailable(), []);
  const officeCtl = useRef<OfficeControls | null>(null);
  const timer = useRef<number | null>(null);

  const load = async () => {
    try {
      const res = await axios.get('/api/agents');
      setData(res.data);
      setError('');
      return res.data as Overview;
    } catch (e: any) {
      setError(e.response?.data?.error || 'Impossible de charger les agents');
      return null;
    }
  };

  // actualisation : toutes les 4 s pendant un point, sinon toutes les 30 s (pannes, validations…)
  useEffect(() => {
    let alive = true;
    const tick = async () => {
      const d = await load();
      if (!alive) return;
      timer.current = window.setTimeout(tick, d?.running ? 4000 : 30000);
    };
    tick();
    return () => { alive = false; if (timer.current) window.clearTimeout(timer.current); stopSpeaking(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const order = useMemo(() => {
    const a = data?.agents || [];
    const on = a.filter((x) => x.enabled);
    return [
      ...on.filter((x) => x.type === 'secretary'),
      ...on.filter((x) => x.type === 'client'),
      ...on.filter((x) => x.type === 'accounting'),
      ...on.filter((x) => x.type === 'marketing'),
      ...['design', 'ads', 'seo', 'social'].flatMap((t) => on.filter((x) => x.type === t)),
      ...a.filter((x) => !x.enabled),
    ];
  }, [data]);

  const cur = order.find((a) => a.id === selectedId) || order[0];
  const idx = cur ? order.indexOf(cur) : 0;
  const offCount = order.filter((a) => !a.enabled).length;
  const downAgents = order.filter((a) => a.enabled && (a.sites_down || 0) > 0);

  const runNow = async (what: 'run' | 'meeting' = 'run') => {
    await axios.post(`/api/agents/${what}`);
    setData((d) => (d ? { ...d, running: true } : d));
    if (timer.current) window.clearTimeout(timer.current);
    const tick = async () => {
      const d = await load();
      timer.current = window.setTimeout(tick, d?.running ? 4000 : 30000);
    };
    timer.current = window.setTimeout(tick, 2500);
  };

  const speechFor = (a?: Agent) => {
    if (!a) return '';
    if (!a.enabled) return 'Je suis déconnecté : ce client est inactif.';
    if ((a.sites_down || 0) > 0) return `Alerte : ${a.sites_down} site${(a.sites_down || 0) > 1 ? 's' : ''} en panne !`;
    if (a.pending_count > 0) return `J'ai ${a.pending_count} chose${a.pending_count > 1 ? 's' : ''} à te faire valider.`;
    return a.last_report?.summary ? firstSentence(a.last_report.summary) : 'Pas encore de point. Lance le point du matin !';
  };

  const listen = (only?: Agent) => {
    if (speakingId) { stopSpeaking(); setSpeakingId(null); return; }
    const list = only ? [only] : order.filter((a) => a.enabled && a.last_report?.summary);
    const items = list.map((a) => ({
      id: a.id,
      text: only || a.type === 'secretary' ? a.last_report?.summary || speechFor(a) : `${a.name}. ${a.last_report!.summary}`,
      profile: profileFor(a.type, a.id),
    }));
    speakSequence(items, (id) => {
      setSpeakingId(id);
      if (id) setSelectedId(id);
    });
  };

  const exportPdf = () => {
    printReport('Point du matin', order.filter((a) => a.enabled).map((a) => ({
      title: a.name,
      subtitle: `${a.role}${a.last_report ? ` · ${fmtDate(a.last_report.created_at)}` : ''}`,
      color: a.color,
      summary: a.last_report?.summary || 'Pas encore de point.',
      highlights: a.last_report?.highlights || [],
    })).concat(data?.queue.length ? [{
      title: 'À valider',
      subtitle: `${data.queue.length} action(s) en attente`,
      color: '#f59e0b',
      summary: '',
      highlights: data.queue.map((q) => `${q.agent_name} — ${q.title}`),
    }] : []));
  };

  const setClientActive = async (a: Agent, active: boolean) => {
    if (!a.customer_id) return;
    if (!active && !window.confirm(`Déconnecter l'agent de ${a.name} ? Le client passera en « inactif » et ses sites ne seront plus surveillés.`)) return;
    setBusy(true);
    try {
      await axios.put(`/api/customers/${a.customer_id}`, { is_active_client: active });
      await load();
    } finally {
      setBusy(false);
    }
  };

  if (error) return <div className="p-6 text-red-500">{error}</div>;
  if (!data) return <div className="p-6 flex items-center gap-2 text-gray-500"><Loader2 className="animate-spin" size={18} /> Chargement du bureau…</div>;

  const today = (() => { const t = new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }); return t.charAt(0).toUpperCase() + t.slice(1); })();
  const officeAgents = order.map((a) => ({ id: a.id, name: a.name, type: a.type, color: a.color, pending_count: a.pending_count, enabled: a.enabled, sites_down: a.sites_down }));

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 dark:text-white">Bonjour {user?.name?.split(' ')[0] || 'Ouriel'}</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
            {today} · {order.length - offCount} agents actifs
            {data.lastRun && <> · dernier point : {fmtDate(data.lastRun.finished_at || data.lastRun.started_at)}{data.lastRun.status === 'partial' ? ' (avec erreurs)' : ''}</>}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {CONNECTORS.map(([k, label]) => (
            <span key={k} className={`text-xs font-semibold rounded-full px-3 py-1.5 ${data.connectors[k] ? 'bg-green-500/15 text-green-600 dark:text-green-400' : 'bg-gray-200 dark:bg-white/[0.06] text-gray-500'}`}>
              {data.connectors[k] ? '● ' : '○ '}{label}
            </span>
          ))}
          <Link to="/social" className="flex items-center gap-2 rounded-xl px-3.5 py-2.5 text-sm font-semibold border border-gray-200 dark:border-white/10 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-white/[0.04]">
            <CalendarDays size={16} /> Calendrier social
          </Link>
          <Link to="/livrables" className="flex items-center gap-2 rounded-xl px-3.5 py-2.5 text-sm font-semibold border border-gray-200 dark:border-white/10 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-white/[0.04]">
            <FileText size={16} /> Livrables
          </Link>
          <button onClick={() => runNow('meeting')} disabled={data.running} title="Les experts et Max refont leur analyse, se transmettent leurs infos, puis Noa fait la synthèse"
            className="flex items-center gap-2 rounded-xl px-3.5 py-2.5 text-sm font-semibold border border-violet-400/40 text-violet-700 dark:text-violet-300 bg-violet-500/10 hover:bg-violet-500/15 disabled:opacity-60">
            <Users size={16} /> Réunion d'équipe
          </button>
          <button onClick={() => runNow('run')} disabled={data.running} className="flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold text-white disabled:opacity-60" style={{ background: 'linear-gradient(135deg,#06b6d4,#6366f1)' }}>
            {data.running ? <Loader2 size={16} className="animate-spin" /> : <Play size={16} />}
            {data.running ? 'Les agents travaillent…' : 'Lancer le point du matin'}
          </button>
        </div>
      </header>

      {downAgents.length > 0 && (
        <Link to="/monitoring" className="flex items-center gap-3 rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-300 hover:bg-red-500/15">
          <span className="relative flex h-3 w-3"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-500 opacity-75" /><span className="relative inline-flex h-3 w-3 rounded-full bg-red-500" /></span>
          <span className="font-semibold">Site en panne chez {downAgents.map((a) => a.name).join(', ')}</span>
          <span className="ml-auto underline">Voir la surveillance</span>
        </Link>
      )}

      {data.lastRun?.status === 'partial' && data.lastRun.error && (
        <details className="text-xs rounded-xl bg-amber-500/10 text-amber-700 dark:text-amber-300 p-3">
          <summary className="cursor-pointer font-semibold">Certains agents n'ont pas pu utiliser l'IA (ils ont fait un point simple)</summary>
          <div className="mt-2 whitespace-pre-line">{data.lastRun.error}</div>
        </details>
      )}

      <section className="rounded-3xl border border-gray-200 dark:border-white/[0.06] bg-white dark:bg-surface-800/70 p-3 sm:p-4">
        <div className="flex flex-wrap justify-between items-center gap-2 mb-3 px-1">
          <div className="flex items-center gap-3">
            <h2 className="text-sm font-bold text-gray-900 dark:text-white">Le bureau</h2>
            {offCount > 0 && <span className="text-[11px] font-semibold rounded-full px-2 py-0.5 bg-red-500/10 text-red-500">{offCount} déconnecté{offCount > 1 ? 's' : ''}</span>}
          </div>
          <div className="flex items-center gap-1.5">
            {voiceAvailable() && (
              <button onClick={() => listen()} className="h-9 px-3 rounded-xl border border-gray-200 dark:border-white/10 text-xs font-semibold flex items-center gap-1.5 text-gray-700 dark:text-gray-200">
                {speakingId ? <><Square size={13} /> Arrêter</> : <><Volume2 size={14} /> Écouter le point</>}
              </button>
            )}
            <button onClick={exportPdf} className="h-9 px-3 rounded-xl border border-gray-200 dark:border-white/10 text-xs font-semibold flex items-center gap-1.5 text-gray-700 dark:text-gray-200">
              <FileDown size={14} /> PDF
            </button>
          </div>
        </div>

        <div className="relative rounded-2xl overflow-hidden bg-[#060b16]" style={{ height: use3D ? 'clamp(380px, 70vh, 760px)' : undefined }}>
          {use3D ? (
            <>
              <Suspense fallback={<div className="absolute inset-0 flex items-center justify-center text-sm text-slate-400 gap-2"><Loader2 size={16} className="animate-spin" /> Ouverture du bureau…</div>}>
                <Office3D
                  agents={officeAgents}
                  selectedId={cur?.id}
                  speakingId={speakingId}
                  running={data.running}
                  speech={speechFor(cur)}
                  onSelect={(id) => setSelectedId(id)}
                  controlsRef={officeCtl}
                />
              </Suspense>
              <div className="absolute right-3 bottom-3 flex flex-col gap-1.5">
                {[
                  { icon: ZoomIn, label: 'Zoomer', f: () => officeCtl.current?.zoom(0.8) },
                  { icon: ZoomOut, label: 'Dézoomer', f: () => officeCtl.current?.zoom(1.25) },
                  { icon: Maximize2, label: 'Vue d\'ensemble', f: () => officeCtl.current?.reset() },
                ].map(({ icon: I, label, f }) => (
                  <button key={label} aria-label={label} title={label} onClick={f} className="w-10 h-10 rounded-xl bg-slate-900/80 border border-white/10 text-slate-200 flex items-center justify-center backdrop-blur hover:bg-slate-800">
                    <I size={16} />
                  </button>
                ))}
              </div>
            </>
          ) : (
            <div className="overflow-x-auto"><div className="min-w-[720px]">
              <OfficeScene agents={order.filter((a) => a.enabled)} selectedId={cur?.id} running={data.running} speech={speechFor(cur)} onSelect={(id) => setSelectedId(id)} />
            </div></div>
          )}
        </div>
      </section>

      <div className="flex flex-wrap gap-5 items-start">
        {cur && (
            <div className="flex-[2_1_520px] min-w-0 rounded-3xl border p-4 bg-white dark:bg-surface-800/70" style={{ borderColor: `${cur.enabled ? cur.color : '#ef4444'}55` }}>
              <div className="flex flex-wrap gap-3 items-start">
                <div className="flex-1 min-w-[240px]">
                  <div className="text-[11px] font-bold tracking-widest" style={{ color: cur.enabled ? cur.color : '#ef4444' }}>
                    {cur.name.toUpperCase()} · {cur.enabled ? cur.role.toUpperCase() : 'DÉCONNECTÉ'}
                  </div>
                  {cur.enabled ? (
                    <>
                      <p className="mt-1.5 text-[15px] leading-relaxed text-gray-800 dark:text-gray-100 whitespace-pre-line">
                        {cur.last_report?.summary || "Pas encore de point pour cet agent. Lance le point du matin pour qu'il se mette au travail."}
                      </p>
                      {!!cur.last_report?.highlights?.length && (
                        <ul className="mt-2 space-y-1">
                          {cur.last_report.highlights.slice(0, 6).map((h, i) => (
                            <li key={i} className="text-sm text-gray-600 dark:text-gray-300 flex gap-2"><span style={{ color: cur.color }}>•</span>{h}</li>
                          ))}
                        </ul>
                      )}
                    </>
                  ) : (
                    <p className="mt-1.5 text-[15px] text-gray-700 dark:text-gray-300">Ce client est inactif : son agent est éteint et ses sites ne sont plus surveillés.</p>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button aria-label="Agent précédent" onClick={() => setSelectedId(order[(idx - 1 + order.length) % order.length].id)} className="w-11 h-11 rounded-xl border border-gray-300 dark:border-white/10 flex items-center justify-center text-gray-600 dark:text-gray-200"><ArrowLeft size={16} /></button>
                  {cur.enabled && voiceAvailable() && cur.last_report?.summary && (
                    <button onClick={() => listen(cur)} className="h-11 px-3 rounded-xl border border-gray-300 dark:border-white/10 text-sm font-semibold flex items-center gap-1.5 text-gray-700 dark:text-gray-200">
                      {speakingId === cur.id ? <><Square size={14} /> Stop</> : <><Volume2 size={15} /> Écouter</>}
                    </button>
                  )}
                  {cur.enabled ? (
                    <button onClick={() => navigate(`/agents/${cur.id}`)} className="h-11 px-3 rounded-xl border border-gray-300 dark:border-white/10 text-sm font-semibold flex items-center gap-1.5 text-gray-700 dark:text-gray-200"><ExternalLink size={15} /> Ouvrir</button>
                  ) : (
                    <button disabled={busy} onClick={() => setClientActive(cur, true)} className="h-11 px-3 rounded-xl bg-green-500/15 text-green-600 dark:text-green-400 text-sm font-bold flex items-center gap-1.5"><Power size={15} /> Réactiver le client</button>
                  )}
                  {cur.enabled && cur.type === 'client' && (
                    <button disabled={busy} title="Le client n'est plus client : éteindre son agent" onClick={() => setClientActive(cur, false)} className="h-11 px-3 rounded-xl border border-red-500/30 text-red-500 text-sm font-semibold flex items-center gap-1.5"><Power size={15} /> Déconnecter</button>
                  )}
                  <button onClick={() => setSelectedId(order[(idx + 1) % order.length].id)} className="h-11 px-4 rounded-xl bg-primary-400 text-[#04121a] text-sm font-bold flex items-center gap-1.5">
                    Suivant <ArrowRight size={15} />
                  </button>
                </div>
              </div>
            </div>
          )}
        <section className="flex-[1_1_340px] min-w-[290px] rounded-3xl border border-gray-200 dark:border-white/[0.06] bg-white dark:bg-surface-800/70 p-4 space-y-3">
          <div className="flex justify-between items-baseline">
            <h2 className="text-sm font-bold text-gray-900 dark:text-white">À valider</h2>
            <span className="text-2xl font-bold text-primary-400">{data.queue.length}</span>
          </div>
          <p className="text-xs text-gray-500">Rien ne part sans ton accord. Tu dis oui ou non.</p>
          {data.queue.length === 0 && <p className="text-sm text-gray-400 py-6 text-center">Tout est traité 👌</p>}
          <div className="space-y-2.5 max-h-[900px] overflow-y-auto pr-1">
            {data.queue.map((q) => <QueueItem key={q.id} item={q} onDone={load} />)}
          </div>
          {downAgents.length === 0 && (
            <div className="pt-2 border-t border-gray-100 dark:border-white/[0.06] text-xs text-gray-500 flex items-center gap-2">
              <AlertTriangle size={13} className="text-gray-400" /> Les sites des clients sont surveillés en continu. <Link to="/monitoring" className="underline">Surveillance</Link>
            </div>
          )}
        </section>
      </div>

      <TeamFeed onOpen={(id) => navigate(`/agents/${id}`)} refreshKey={data.lastRun?.finished_at || ''} />
    </div>
  );
}
