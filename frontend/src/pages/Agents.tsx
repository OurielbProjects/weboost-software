import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from '../utils/api';
import { Play, Loader2, ArrowLeft, ArrowRight, ExternalLink } from 'lucide-react';
import OfficeScene from '../components/agents/OfficeScene';
import QueueItem, { QueueEntry } from '../components/agents/QueueItem';
import { useAuthStore } from '../store/authStore';

interface Agent {
  id: number;
  slug: string;
  name: string;
  role: string;
  type: 'secretary' | 'client' | 'accounting' | 'marketing';
  color: string;
  customer_name?: string;
  pending_count: number;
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

function timeAgo(iso?: string) {
  if (!iso) return '';
  const d = new Date(iso);
  return d.toLocaleString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export default function Agents() {
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState('');
  const [idx, setIdx] = useState(0);
  const pollRef = useRef<number | null>(null);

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

  useEffect(() => {
    load().then((d) => { if (d?.running) startPolling(); });
    return () => { if (pollRef.current) window.clearInterval(pollRef.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const startPolling = () => {
    if (pollRef.current) window.clearInterval(pollRef.current);
    pollRef.current = window.setInterval(async () => {
      const d = await load();
      if (d && !d.running && pollRef.current) {
        window.clearInterval(pollRef.current);
        pollRef.current = null;
        setIdx(0);
      }
    }, 4000);
  };

  const runNow = async () => {
    await axios.post('/api/agents/run');
    setData((d) => (d ? { ...d, running: true } : d));
    startPolling();
  };

  // ordre du point du matin : Noa, puis les clients, puis la compta et le marketing
  const order = useMemo(() => {
    const a = data?.agents || [];
    return [
      ...a.filter((x) => x.type === 'secretary'),
      ...a.filter((x) => x.type === 'client'),
      ...a.filter((x) => x.type === 'accounting'),
      ...a.filter((x) => x.type === 'marketing'),
    ];
  }, [data]);

  const cur = order[idx % Math.max(order.length, 1)];
  const speech = !cur ? '' : cur.pending_count > 0
    ? `J'ai ${cur.pending_count} chose${cur.pending_count > 1 ? 's' : ''} à te faire valider.`
    : cur.last_report?.summary
      ? cur.last_report.summary.split(/(?<=[.!?])\s/)[0]
      : 'Pas encore de point. Lance le point du matin !';

  if (error) return <div className="p-6 text-red-500">{error}</div>;
  if (!data) return <div className="p-6 flex items-center gap-2 text-gray-500"><Loader2 className="animate-spin" size={18} /> Chargement du bureau…</div>;

  const t = new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  const today = t.charAt(0).toUpperCase() + t.slice(1);

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 dark:text-white">Bonjour {user?.name?.split(' ')[0] || 'Ouriel'}</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
            {today} · {order.length} agents
            {data.lastRun && <> · dernier point : {timeAgo(data.lastRun.finished_at || data.lastRun.started_at)}{data.lastRun.status === 'partial' ? ' (avec erreurs)' : ''}</>}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {CONNECTORS.map(([k, label]) => (
            <span key={k} className={`text-xs font-semibold rounded-full px-3 py-1.5 ${data.connectors[k] ? 'bg-green-500/15 text-green-600 dark:text-green-400' : 'bg-gray-200 dark:bg-white/[0.06] text-gray-500'}`}>
              {data.connectors[k] ? '● ' : '○ '}{label}
            </span>
          ))}
          <button
            onClick={runNow}
            disabled={data.running}
            className="flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold text-white disabled:opacity-60"
            style={{ background: 'linear-gradient(135deg,#06b6d4,#6366f1)' }}
          >
            {data.running ? <Loader2 size={16} className="animate-spin" /> : <Play size={16} />}
            {data.running ? 'Les agents travaillent…' : 'Lancer le point du matin'}
          </button>
        </div>
      </header>

      {data.lastRun?.status === 'partial' && data.lastRun.error && (
        <div className="text-xs rounded-xl bg-amber-500/10 text-amber-700 dark:text-amber-300 p-3 whitespace-pre-line">{data.lastRun.error}</div>
      )}

      <div className="flex flex-wrap gap-5 items-start">
        <section className="flex-[999_1_640px] min-w-0 rounded-3xl border border-gray-200 dark:border-white/[0.06] bg-white dark:bg-surface-800/70 p-4">
          <div className="flex justify-between items-center mb-3">
            <h2 className="text-sm font-bold text-gray-900 dark:text-white">Le bureau</h2>
            <span className="text-xs text-gray-500">Clique sur un agent pour l'écouter</span>
          </div>

          <div className="rounded-2xl overflow-x-auto bg-[#070c18]">
            <div className="min-w-[720px]">
              <OfficeScene agents={order} selectedId={cur?.id} running={data.running} speech={speech} onSelect={(id) => setIdx(order.findIndex((a) => a.id === id))} />
            </div>
          </div>

          {cur && (
            <div className="mt-4 rounded-2xl border p-4 bg-gray-50 dark:bg-surface-700/60" style={{ borderColor: `${cur.color}55` }}>
              <div className="flex flex-wrap gap-3 items-start">
                <div className="flex-1 min-w-[240px]">
                  <div className="text-[11px] font-bold tracking-widest" style={{ color: cur.color }}>{cur.name.toUpperCase()} · {cur.role.toUpperCase()}</div>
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
                </div>
                <div className="flex gap-2 flex-shrink-0">
                  <button aria-label="Agent précédent" onClick={() => setIdx((idx - 1 + order.length) % order.length)} className="w-11 h-11 rounded-xl border border-gray-300 dark:border-white/10 flex items-center justify-center text-gray-600 dark:text-gray-200"><ArrowLeft size={16} /></button>
                  <button onClick={() => navigate(`/agents/${cur.id}`)} className="h-11 px-3 rounded-xl border border-gray-300 dark:border-white/10 text-sm font-semibold flex items-center gap-1.5 text-gray-700 dark:text-gray-200"><ExternalLink size={15} /> Ouvrir</button>
                  <button onClick={() => setIdx((idx + 1) % order.length)} className="h-11 px-4 rounded-xl bg-primary-400 text-[#04121a] text-sm font-bold flex items-center gap-1.5">
                    {idx % order.length === order.length - 1 ? 'Terminer' : 'Agent suivant'} <ArrowRight size={15} />
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>

        <section className="flex-[1_1_340px] min-w-[300px] rounded-3xl border border-gray-200 dark:border-white/[0.06] bg-white dark:bg-surface-800/70 p-4 space-y-3">
          <div className="flex justify-between items-baseline">
            <h2 className="text-sm font-bold text-gray-900 dark:text-white">À valider</h2>
            <span className="text-2xl font-bold text-primary-400">{data.queue.length}</span>
          </div>
          <p className="text-xs text-gray-500">Rien ne part sans ton accord. Tu dis oui ou non.</p>
          {data.queue.length === 0 && <p className="text-sm text-gray-400 py-6 text-center">Tout est traité 👌</p>}
          <div className="space-y-2.5 max-h-[900px] overflow-y-auto pr-1">
            {data.queue.map((q) => <QueueItem key={q.id} item={q} />)}
          </div>
        </section>
      </div>
    </div>
  );
}
