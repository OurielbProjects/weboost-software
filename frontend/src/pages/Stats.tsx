import { useEffect, useState } from 'react';
import axios from '../utils/api';
import { Loader2, Wallet, Users, Activity, Ticket, CheckSquare, Bot, AlertTriangle, Timer } from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, Legend, LineChart, Line } from 'recharts';

const card = 'rounded-3xl border border-gray-200 dark:border-white/[0.06] bg-white dark:bg-surface-800/70 p-4';
const label = 'text-[11px] font-bold tracking-widest text-gray-400';
const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

function money(n: number | null | undefined, cur = 'ILS') {
  try { return new Intl.NumberFormat('fr-FR', { style: 'currency', currency: cur, maximumFractionDigits: 0 }).format(n || 0); }
  catch { return `${Math.round(n || 0)} ${cur}`; }
}
const pct = (v: number | null | undefined) => (v == null ? '—' : v >= 0.99995 ? '100 %' : `${(v * 100).toFixed(2)} %`);
const mins = (m: number | null | undefined) => (m == null ? '—' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`);

function Kpi({ icon: I, title, value, sub, tone = 'text-gray-900 dark:text-white' }: { icon: any; title: string; value: string; sub?: string; tone?: string }) {
  return (
    <div className={`${card} flex-1 min-w-[170px]`}>
      <div className={`${label} flex items-center gap-1.5`}><I size={13} /> {title}</div>
      <div className={`text-2xl font-bold mt-1 ${tone}`}>{value}</div>
      {sub && <div className="text-xs text-gray-500 mt-0.5">{sub}</div>}
    </div>
  );
}

export default function Stats() {
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState('');
  const dark = typeof document !== 'undefined' && document.documentElement.classList.contains('dark');
  const axis = dark ? '#64748b' : '#94a3b8';
  const grid = dark ? 'rgba(255,255,255,0.06)' : '#e2e8f0';

  useEffect(() => {
    axios.get('/api/stats/overview', { timeout: 60000 }).then((r) => setD(r.data)).catch((e) => setErr(e.response?.data?.error || 'Erreur'));
  }, []);

  if (err) return <div className="p-6 text-red-500">{err}</div>;
  if (!d) return <div className="p-6 flex items-center gap-2 text-gray-500"><Loader2 size={18} className="animate-spin" /> Calcul des statistiques…</div>;

  const cur = d.currency || 'ILS';
  const revenue = d.revenue.map((r: any) => ({ ...r, label: `${MONTHS[Number(r.month.slice(5)) - 1]} ${r.month.slice(2, 4)}` }));
  const total12 = d.revenue.reduce((s: number, r: any) => s + r.billed, 0);
  const thisMonth = d.revenue[d.revenue.length - 1]?.billed || 0;
  const lastMonth = d.revenue[d.revenue.length - 2]?.billed || 0;
  const trend = lastMonth ? Math.round(((thisMonth - lastMonth) / lastMonth) * 100) : null;
  const m = d.monitoring;
  const weeks = (rows: any[]) => rows.map((w) => ({ ...w, label: new Date(w.week).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) }));
  const tooltipStyle = { background: dark ? '#0d1526' : '#fff', border: `1px solid ${grid}`, borderRadius: 12, fontSize: 12 };

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 dark:text-white">Statistiques</h1>
        <p className="text-sm text-gray-500 mt-1">Chiffre d'affaires {d.revenueSource === 'sumit' ? '(SUMIT)' : '(factures du logiciel)'}, clients, disponibilité des sites et activité.</p>
      </header>

      <div className="flex flex-wrap gap-3">
        <Kpi icon={Wallet} title="CA ce mois" value={money(thisMonth, cur)} sub={trend == null ? undefined : `${trend >= 0 ? '+' : ''}${trend} % vs mois dernier`} />
        <Kpi icon={Wallet} title="CA 12 mois" value={money(total12, cur)} />
        <Kpi icon={AlertTriangle} title="Impayés" value={money(d.outstanding.unpaid + d.outstanding.overdue, cur)} sub={`dont ${money(d.outstanding.overdue, cur)} en retard`} tone={d.outstanding.overdue ? 'text-red-500' : undefined} />
        <Kpi icon={Users} title="Clients actifs" value={String(d.clients.active ?? 0)} sub={`${d.clients.inactive ?? 0} inactif(s) · ${d.clients.new_this_month ?? 0} nouveau(x) ce mois`} />
        {d.billing && Object.keys(d.billing.mrr || {}).length > 0 && (
          <Kpi icon={Wallet} title="Facturé chaque mois (HT, prévu)"
            value={Object.entries(d.billing.mrr as Record<string, number>).map(([c, v]) => money(v, c)).join(' + ')}
            sub={`d'après les fiches clients${d.billing.missingFee ? ` · ${d.billing.missingFee} client(s) sans montant` : ''}`} />
        )}
        <Kpi icon={Activity} title="Disponibilité 30 j" value={pct(m.uptime30)} sub={`${m.incidents30} panne(s) · ${mins(m.downtimeMin)} d'arrêt`} tone={m.uptime30 != null && m.uptime30 < 0.995 ? 'text-amber-500' : 'text-green-600 dark:text-green-400'} />
      </div>

      <div className="flex flex-wrap gap-5">
        <section className={`${card} flex-[2_1_560px] min-w-0`}>
          <div className={label}>CHIFFRE D'AFFAIRES · 12 MOIS</div>
          <div className="h-72 mt-3">
            <ResponsiveContainer>
              <BarChart data={revenue} margin={{ left: 8, right: 8 }}>
                <CartesianGrid stroke={grid} vertical={false} />
                <XAxis dataKey="label" stroke={axis} fontSize={11} tickLine={false} />
                <YAxis stroke={axis} fontSize={11} tickLine={false} axisLine={false} tickFormatter={(v) => (v >= 1000 ? `${Math.round(v / 1000)}k` : v)} />
                <Tooltip contentStyle={tooltipStyle} formatter={(v: any) => money(v, cur)} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="billed" name="Facturé" fill="#6366f1" radius={[6, 6, 0, 0]} />
                <Bar dataKey="paid" name="Encaissé" fill="#22d3ee" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
        <section className={`${card} flex-[1_1_300px] min-w-0`}>
          <div className={label}>MEILLEURS CLIENTS · 12 MOIS</div>
          <div className="mt-3 space-y-2">
            {d.topCustomers.length === 0 && <p className="text-sm text-gray-400">Pas encore de factures.</p>}
            {d.topCustomers.map((c: any) => (
              <div key={c.name}>
                <div className="flex justify-between text-sm"><span className="truncate text-gray-800 dark:text-gray-100" dir="auto">{c.name}</span><span className="font-semibold text-gray-900 dark:text-white">{money(c.amount, cur)}</span></div>
                <div className="h-1.5 rounded-full bg-gray-100 dark:bg-white/[0.06] mt-1"><div className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-indigo-500" style={{ width: `${(c.amount / d.topCustomers[0].amount) * 100}%` }} /></div>
              </div>
            ))}
          </div>
        </section>
      </div>

      <div className="flex flex-wrap gap-5">
        <section className={`${card} flex-[1_1_420px] min-w-0`}>
          <div className={label}>DISPONIBILITÉ PAR SITE · 30 JOURS</div>
          <div className="mt-3 space-y-2">
            {m.sites.length === 0 && <p className="text-sm text-gray-400">La surveillance vient de démarrer : les chiffres arrivent.</p>}
            {m.sites.map((s: any) => (
              <div key={s.domain} className="flex items-center gap-3 text-sm">
                <span className="w-40 truncate text-gray-800 dark:text-gray-100">{s.domain}</span>
                <div className="flex-1 h-2 rounded-full bg-gray-100 dark:bg-white/[0.06]"><div className={`h-full rounded-full ${s.uptime >= 0.999 ? 'bg-green-500' : s.uptime >= 0.99 ? 'bg-amber-400' : 'bg-red-500'}`} style={{ width: `${Math.max(2, s.uptime * 100)}%` }} /></div>
                <span className="w-20 text-right font-semibold text-gray-900 dark:text-white whitespace-nowrap">{pct(s.uptime)}</span>
                <span className="w-14 text-right text-xs text-gray-500">{s.avg_ms ? `${(s.avg_ms / 1000).toFixed(1)} s` : '—'}</span>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-6 mt-4 text-sm">
            <div><div className={label}><Timer size={11} className="inline" /> TEMPS DE RÉTABLISSEMENT MOYEN</div><div className="font-bold text-gray-900 dark:text-white">{mins(m.mttrMin)}</div></div>
            <div><div className={label}>TEMPS DE RÉPONSE MOYEN</div><div className="font-bold text-gray-900 dark:text-white">{m.avgMs ? `${(m.avgMs / 1000).toFixed(2)} s` : '—'}</div></div>
          </div>
        </section>
        <section className={`${card} flex-[1_1_380px] min-w-0`}>
          <div className={label}>PANNES ET TICKETS PAR SEMAINE</div>
          <div className="h-64 mt-3">
            <ResponsiveContainer>
              <LineChart margin={{ left: -10, right: 8 }}>
                <CartesianGrid stroke={grid} vertical={false} />
                <XAxis dataKey="label" type="category" allowDuplicatedCategory={false} stroke={axis} fontSize={11} tickLine={false} />
                <YAxis stroke={axis} fontSize={11} tickLine={false} axisLine={false} allowDecimals={false} />
                <Tooltip contentStyle={tooltipStyle} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Line data={weeks(m.weeks)} dataKey="n" name="Pannes" stroke="#ef4444" strokeWidth={2} dot={{ r: 3 }} />
                <Line data={weeks(d.tickets.weeks)} dataKey="n" name="Tickets" stroke="#6366f1" strokeWidth={2} dot={{ r: 3 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      <div className="flex flex-wrap gap-3">
        <Kpi icon={Ticket} title="Tickets ouverts" value={String(d.tickets.open ?? 0)} sub={`${d.tickets.resolved30 ?? 0} résolus en 30 j · ${d.tickets.avg_hours != null ? `${d.tickets.avg_hours} h en moyenne` : '—'}`} />
        <Kpi icon={CheckSquare} title="Tâches à faire" value={String(d.tasks.open ?? 0)} sub={`${d.tasks.late ?? 0} en retard · ${d.tasks.done30 ?? 0} faites en 30 j`} tone={d.tasks.late ? 'text-amber-500' : undefined} />
        <Kpi icon={Bot} title="Actions des agents" value={String(d.agents.pending ?? 0)} sub={`en attente · ${d.agents.approved30 ?? 0} validées, ${d.agents.rejected30 ?? 0} refusées (30 j)`} />
        <div className={`${card} flex-[2_1_300px]`}>
          <div className={label}>SERVICES VENDUS (CLIENTS ACTIFS)</div>
          <div className="flex flex-wrap gap-2 mt-2">
            {d.services.length === 0 && <span className="text-sm text-gray-400">Coche les services dans les fiches clients.</span>}
            {d.services.map((s: any) => <span key={s.service} className="rounded-full bg-primary-400/15 text-primary-700 dark:text-primary-300 text-xs font-semibold px-3 py-1">{s.service} · {s.n}</span>)}
          </div>
        </div>
      </div>
    </div>
  );
}
