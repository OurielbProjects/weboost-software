import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import axios from '../utils/api';
import { ArrowLeft, Loader2, RefreshCw, Send, Save, Paperclip, Volume2, Square, FileDown, X } from 'lucide-react';
import Robot from '../components/agents/Robot';
import QueueItem from '../components/agents/QueueItem';
import { AdsExpertTable, SeoExpertTable, MemosPanel, DeliverablesPanel, SocialShortcut } from '../components/agents/ExpertPanels';
import ServicePicker from '../components/ServicePicker';
import { profileFor, speakSequence, stopSpeaking, voiceAvailable } from '../utils/voice';
import { printReport } from '../utils/printReport';

type Tab = 'all' | 'paid' | 'unpaid' | 'overdue';

const card = 'rounded-3xl border border-gray-200 dark:border-white/[0.06] bg-white dark:bg-surface-800/70 p-4';
const label = 'text-[11px] font-bold tracking-widest text-gray-400';

function money(n: number, cur = 'ILS') {
  try { return new Intl.NumberFormat('fr-FR', { style: 'currency', currency: cur, maximumFractionDigits: 0 }).format(n || 0); }
  catch { return `${Math.round(n || 0)} ${cur}`; }
}
function dateFr(iso?: string) {
  return iso ? new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) : '—';
}

// ---------- Tableau des factures (Ezra) ----------
function Accounting() {
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState('');
  const [tab, setTab] = useState<Tab>('all');
  const load = (refresh = false) => {
    setData(null);
    axios.get(`/api/agents/accounting/overview${refresh ? '?refresh=1' : ''}`).then((r) => setData(r.data)).catch((e) => setErr(e.response?.data?.error || 'Erreur'));
  };
  useEffect(() => { load(); }, []);

  if (err) return <div className={card + ' text-red-500 text-sm'}>{err}</div>;
  if (!data) return <div className={card + ' text-sm text-gray-500 flex gap-2 items-center'}><Loader2 size={16} className="animate-spin" /> Lecture des factures…</div>;

  const docs: any[] = data.documents || [];
  const shown = tab === 'all' ? docs : docs.filter((d) => d.status === tab);
  const totals: Record<string, any> = data.summary?.totals || {};
  const counts = {
    all: docs.length,
    paid: docs.filter((d) => d.status === 'paid').length,
    unpaid: docs.filter((d) => d.status === 'unpaid').length,
    overdue: docs.filter((d) => d.status === 'overdue').length,
  };
  const STATUS: Record<string, [string, string]> = {
    paid: ['Payée', 'bg-green-500/15 text-green-600 dark:text-green-400'],
    unpaid: ['En attente', 'bg-amber-500/15 text-amber-600 dark:text-amber-300'],
    overdue: ['En retard', 'bg-red-500/15 text-red-500 dark:text-red-300'],
    unknown: ['?', 'bg-gray-200 dark:bg-white/10 text-gray-500'],
  };

  return (
    <div className={card + ' space-y-4'}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className={label}>FACTURES · {data.source === 'sumit' ? 'SUMIT (120 derniers jours)' : 'LOGICIEL (SUMIT pas encore connecté)'}</div>
        <button onClick={() => load(true)} className="text-xs font-semibold flex items-center gap-1 text-primary-500"><RefreshCw size={13} /> Actualiser</button>
      </div>
      <div className="flex flex-wrap gap-3">
        {Object.entries(totals).map(([cur, t]: any) => (
          <div key={cur} className="flex-1 min-w-[200px] rounded-2xl bg-gray-50 dark:bg-surface-700/60 p-3 text-sm">
            <div className="font-bold text-gray-900 dark:text-white">{cur}</div>
            <div className="text-green-600 dark:text-green-400">Encaissé : {money(t.paid, cur)}</div>
            <div className="text-amber-600 dark:text-amber-300">En attente : {money(t.unpaid, cur)}</div>
            <div className="text-red-500 dark:text-red-300">En retard : {money(t.overdue, cur)}</div>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        {(['all', 'overdue', 'unpaid', 'paid'] as Tab[]).map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`min-h-[34px] px-3 rounded-xl text-xs font-bold ${tab === t ? 'bg-primary-400 text-[#04121a]' : 'bg-gray-100 dark:bg-white/[0.06] text-gray-600 dark:text-gray-300'}`}>
            {{ all: 'Toutes', overdue: 'En retard', unpaid: 'En attente', paid: 'Payées' }[t]} ({counts[t]})
          </button>
        ))}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-gray-400">
              <th className="py-2 pr-3">Client</th><th className="pr-3">N°</th><th className="pr-3">Date</th><th className="pr-3">Échéance</th><th className="pr-3 text-right">Montant</th><th>Statut</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((d, i) => (
              <tr key={d.id || i} className="border-t border-gray-100 dark:border-white/[0.05] text-gray-800 dark:text-gray-200">
                <td className="py-2 pr-3" dir="auto">{d.customerName || '—'}</td>
                <td className="pr-3">{d.downloadUrl ? <a href={d.downloadUrl} target="_blank" rel="noreferrer" className="text-primary-500 underline">{d.number}</a> : d.number}</td>
                <td className="pr-3">{dateFr(d.date)}</td>
                <td className="pr-3">{dateFr(d.dueDate)}</td>
                <td className="pr-3 text-right font-semibold">{money(d.amount, d.currency)}</td>
                <td>
                  <span className={`text-[11px] font-bold rounded-full px-2 py-0.5 ${(STATUS[d.status] || STATUS.unknown)[1]}`}>{(STATUS[d.status] || STATUS.unknown)[0]}{d.status === 'overdue' && d.daysLate ? ` · ${d.daysLate} j` : ''}</span>
                </td>
              </tr>
            ))}
            {shown.length === 0 && <tr><td colSpan={6} className="py-6 text-center text-gray-400">Aucune facture</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------- Publicité d'un client ----------
function AdsBlock({ metrics }: { metrics: any }) {
  const entries = Object.entries(metrics || {}) as [string, any][];
  if (!entries.length) return <p className="text-sm text-gray-400">Pas encore de données publicitaires. Renseigne les comptes Meta / Google Ads ci-dessous puis relance l'agent.</p>;
  return (
    <div className="flex flex-wrap gap-3">
      {entries.map(([k, m]) => (
        <div key={k} className="flex-1 min-w-[180px] rounded-2xl bg-gray-50 dark:bg-surface-700/60 p-3 text-sm">
          <div className="text-xs font-bold text-gray-500">{({ meta_7_jours: 'Meta · 7 jours', meta_hier: 'Meta · hier', google_7_jours: 'Google Ads · 7 jours', google_hier: 'Google Ads · hier' } as Record<string, string>)[k] || k}</div>
          {m.error ? <div className="text-xs text-red-500 mt-1">{m.error}</div> : (
            <div className="mt-1 space-y-0.5 text-gray-800 dark:text-gray-200">
              <div><b>{m.leads ?? 0}</b> leads · <b>{m.clicks ?? 0}</b> clics</div>
              <div>Dépense : <b>{money(m.spend, m.currency || 'ILS')}</b></div>
              {m.costPerLead ? <div>Coût par lead : <b>{money(m.costPerLead, m.currency || 'ILS')}</b></div> : null}
              {m.purchases ? <div><b>{m.purchases}</b> achat{m.purchases > 1 ? 's' : ''}{m.purchaseValue ? <> · {money(m.purchaseValue, m.currency || 'ILS')}</> : null}{m.roas ? <> · ROAS <b>{m.roas}</b></> : null}</div> : null}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

export default function AgentDetail() {
  const { id } = useParams();
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState('');
  const [running, setRunning] = useState(false);
  const [msg, setMsg] = useState('');
  const [sending, setSending] = useState(false);
  const [settings, setSettings] = useState({ instructions: '', meta: '', google: '', services: [] as string[] });
  const [saved, setSaved] = useState(false);
  const chatEnd = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [speaking, setSpeaking] = useState(false);
  useEffect(() => () => stopSpeaking(), []);

  const load = async () => {
    try {
      const r = await axios.get(`/api/agents/${id}`);
      setData(r.data);
      const cf = r.data.agent.custom_fields || {};
      setSettings({ instructions: r.data.agent.instructions || '', meta: cf.meta_ad_account_id || '', google: cf.google_ads_customer_id || '', services: Array.isArray(r.data.agent.services) ? r.data.agent.services : [] });
    } catch (e: any) {
      setErr(e.response?.data?.error || 'Agent introuvable');
    }
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [id]);
  useEffect(() => { chatEnd.current?.scrollIntoView({ block: 'nearest' }); }, [data?.messages?.length]);

  const last = data?.reports?.[0];
  const pending = useMemo(() => (data?.queue || []).filter((q: any) => q.status === 'pending'), [data]);

  if (err) return <div className="p-6 text-red-500">{err}</div>;
  if (!data) return <div className="p-6 flex gap-2 items-center text-gray-500"><Loader2 className="animate-spin" size={18} /> Chargement…</div>;
  const a = data.agent;
  // ce que Weboost gère pour ce client (vide = pas encore renseigné : on montre tout)
  const svc: string[] = Array.isArray(a.services) ? a.services : [];
  const known = svc.length > 0;
  const showMeta = !known || svc.includes('Publicité Meta');
  const showGoogle = !known || svc.includes('Publicité Google');
  const showAds = showMeta || showGoogle;
  const showSites = !known || svc.includes('Site web') || svc.includes('SEO');

  const rerun = async () => {
    setRunning(true);
    try {
      const before = data?.reports?.[0]?.id;
      const r = await axios.post(`/api/agents/${id}/run`);
      if (r.status === 202) {
        // analyse longue : on attend que le nouveau point arrive (3 min max)
        for (let i = 0; i < 36; i++) {
          await new Promise((res) => setTimeout(res, 5000));
          const d = await axios.get(`/api/agents/${id}`);
          if (d.data.reports?.[0]?.id !== before) break;
        }
      }
      await load();
    }
    catch (e: any) { alert(e.response?.data?.error || 'Erreur'); }
    finally { setRunning(false); }
  };
  const expert = ['design', 'ads', 'seo', 'social'].includes(a.type);

  const send = async () => {
    const text = msg.trim();
    if (!text && !file) return;
    setSending(true);
    setData((d: any) => ({ ...d, messages: [...d.messages, { id: `tmp`, role: 'user', content: file ? `📎 ${file.name}\n${text}` : text }] }));
    setMsg('');
    try {
      if (file) {
        const fd = new FormData();
        fd.append('file', file);
        fd.append('question', text);
        setFile(null);
        await axios.post(`/api/agents/${id}/analyze`, fd, { timeout: 180000 });
      } else {
        await axios.post(`/api/agents/${id}/chat`, { message: text });
      }
      await load();
    } catch (e: any) {
      alert(e.response?.data?.error || 'Erreur');
      await load();
    } finally { setSending(false); }
  };

  const listen = () => {
    if (speaking) { stopSpeaking(); setSpeaking(false); return; }
    const text = [last?.summary, ...(last?.highlights || [])].filter(Boolean).join('. ');
    if (!text) return;
    speakSequence([{ id: a.id, text, profile: profileFor(a.type, a.id) }], (sid) => setSpeaking(!!sid));
  };

  const exportPdf = () => {
    const msgs = (data.messages || []).slice(-12);
    printReport(`${a.name} — ${a.role}`, [
      { title: 'Son point', subtitle: last ? new Date(last.created_at).toLocaleString('fr-FR') : '', color: a.color, summary: last?.summary || 'Pas encore de point.', highlights: last?.highlights || [] },
      ...(pending.length ? [{ title: 'À valider', color: '#f59e0b', highlights: pending.map((q: any) => `${q.title}${q.detail ? ` — ${q.detail}` : ''}`) }] : []),
      ...(a.type === 'client' && (data.tickets || []).length ? [{ title: 'Tickets ouverts', color: '#6366f1', highlights: data.tickets.map((t: any) => t.title) }] : []),
      ...(msgs.length ? [{ title: 'Dernières conversations', color: '#64748b', highlights: msgs.map((m: any) => `${m.role === 'user' ? 'Toi' : a.name} : ${m.content}`) }] : []),
    ]);
  };

  const saveSettings = async () => {
    await axios.put(`/api/agents/${id}`, {
      instructions: settings.instructions,
      ...(a.customer_id ? { meta_ad_account_id: settings.meta, google_ads_customer_id: settings.google, services: settings.services } : {}),
    });
    await load();
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  return (
    <div className="space-y-5">
      <Link to="/agents" className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-primary-500"><ArrowLeft size={15} /> Le bureau</Link>

      <header className="flex flex-wrap items-center gap-4">
        <Robot color={a.color} size={64} off={!a.enabled} />
        <div className="flex-1 min-w-[200px]">
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">{a.name}</h1>
          {known && <div className="flex flex-wrap gap-1 mb-1">{svc.map((x) => <span key={x} className="text-[11px] font-semibold rounded-full px-2 py-0.5 bg-primary-400/15 text-primary-600 dark:text-primary-300">{x}</span>)}</div>}
          <p className="text-sm text-gray-500">{a.role}{a.website_url ? ` · ${a.website_url}` : ''}{last ? ` · dernier point ${new Date(last.created_at).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}</p>
        </div>
        {voiceAvailable() && last?.summary && (
          <button onClick={listen} className="flex items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-semibold border border-gray-200 dark:border-white/10 text-gray-700 dark:text-gray-200">
            {speaking ? <><Square size={15} /> Stop</> : <><Volume2 size={16} /> Écouter</>}
          </button>
        )}
        <button onClick={exportPdf} className="flex items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-semibold border border-gray-200 dark:border-white/10 text-gray-700 dark:text-gray-200">
          <FileDown size={16} /> PDF
        </button>
        <button onClick={rerun} disabled={running} className="flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold text-white disabled:opacity-60" style={{ background: 'linear-gradient(135deg,#06b6d4,#6366f1)' }}>
          {running ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />} {running ? 'Il travaille…' : 'Refaire son point'}
        </button>
      </header>

      {!a.enabled && (
        <div className="rounded-2xl border border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300 text-sm p-3">
          Agent déconnecté : ce client est inactif. Il ne fait plus de point et ses sites ne sont plus surveillés. Tu peux le réactiver depuis le bureau ou la fiche client.
        </div>
      )}
      <div className="flex flex-wrap gap-5 items-start">
        <div className="flex-[999_1_600px] min-w-0 space-y-5">
          <section className={card} style={{ borderColor: `${a.color}55` }}>
            <div className={label} style={{ color: a.color }}>SON POINT</div>
            <p className="mt-1.5 text-[15px] leading-relaxed text-gray-800 dark:text-gray-100 whitespace-pre-line">{last?.summary || 'Pas encore de point. Clique sur « Refaire son point ».'}</p>
            {!!last?.highlights?.length && (
              <ul className="mt-2 space-y-1">{last.highlights.map((h: string, i: number) => <li key={i} className="text-sm text-gray-600 dark:text-gray-300 flex gap-2"><span style={{ color: a.color }}>•</span>{h}</li>)}</ul>
            )}
          </section>

          {a.type === 'accounting' && <Accounting />}
          {a.type === 'ads' && (
            <section className={card + ' space-y-3'}>
              <div className={label}>COMPTES PUBLICITAIRES · 7 DERNIERS JOURS</div>
              <AdsExpertTable metrics={last?.metrics} />
            </section>
          )}
          {a.type === 'seo' && (
            <section className={card + ' space-y-3'}>
              <div className={label}>RÉFÉRENCEMENT DES SITES</div>
              <SeoExpertTable metrics={last?.metrics} />
            </section>
          )}
          {a.type === 'social' && <SocialShortcut />}

          {a.type === 'client' && (
            <>
              {!known && (
                <div className="rounded-2xl bg-amber-500/10 text-amber-700 dark:text-amber-300 text-sm p-3">
                  Les services gérés pour ce client ne sont pas encore cochés : l'agent parle de tout. Coche-les dans « Réglages » pour qu'il ne te parle que de ce que tu gères.
                </div>
              )}
              {showAds && (
              <section className={card + ' space-y-3'}>
                <div className={label}>PUBLICITÉ</div>
                <AdsBlock metrics={last?.metrics?.publicite} />
              </section>
              )}
              {showSites && (
              <section className={card + ' space-y-3'}>
                <div className={label}>SITES</div>
                {(data.projects || []).length === 0 && <p className="text-sm text-gray-400">Aucun site suivi pour ce client.</p>}
                {(data.projects || []).map((p: any) => (
                  <div key={p.id} className="flex flex-wrap items-center gap-3 text-sm">
                    <span className="font-semibold text-gray-800 dark:text-gray-100">{p.domain || p.url}</span>
                    <span className={`text-xs font-bold rounded-full px-2 py-0.5 ${p.health_score >= 80 ? 'bg-green-500/15 text-green-600' : p.health_score >= 50 ? 'bg-amber-500/15 text-amber-600' : 'bg-red-500/15 text-red-500'}`}>santé {p.health_score ?? '—'}/100</span>
                    {Array.isArray(p.alerts) && p.alerts.length > 0 && <span className="text-xs text-red-500">{p.alerts.length} alerte(s)</span>}
                    <Link to={`/projects/${p.id}`} className="text-xs text-primary-500 underline">voir</Link>
                  </div>
                ))}
              </section>
              )}
              <section className={card + ' space-y-2'}>
                <div className={label}>TICKETS OUVERTS</div>
                {(data.tickets || []).length === 0 && <p className="text-sm text-gray-400">Aucun ticket ouvert.</p>}
                {(data.tickets || []).map((t: any) => (
                  <div key={t.id} className="text-sm text-gray-800 dark:text-gray-200 flex gap-2"><span className="text-gray-400">{dateFr(t.created_at)}</span>{t.title}</div>
                ))}
              </section>
            </>
          )}

          <section className={card + ' space-y-3'}>
            <div className={label}>DISCUTER AVEC {a.name.toUpperCase()}</div>
            <div className="space-y-2 max-h-[420px] overflow-y-auto">
              {data.messages.length === 0 && <p className="text-sm text-gray-400">Pose-lui une question : « Prépare-moi un message de relance », « Qu'est-ce que tu ferais ce mois-ci ? »…</p>}
              {data.messages.map((m: any) => (
                <div key={m.id} className={`text-sm rounded-2xl px-3 py-2 whitespace-pre-line max-w-[85%] ${m.role === 'user' ? 'ml-auto bg-primary-400/20 text-gray-900 dark:text-white' : 'bg-gray-100 dark:bg-surface-700 text-gray-800 dark:text-gray-100'}`} dir="auto">{m.content}</div>
              ))}
              {sending && <div className="text-xs text-gray-400 flex items-center gap-1"><Loader2 size={12} className="animate-spin" /> {a.name} {file ? 'analyse le fichier' : 'réfléchit'}…</div>}
              <div ref={chatEnd} />
            </div>
            {file && (
              <div className="flex items-center gap-2 text-xs rounded-xl bg-primary-400/10 text-primary-700 dark:text-primary-300 px-3 py-2">
                <Paperclip size={13} /> <span className="truncate">{file.name}</span> <span className="text-gray-400">({Math.ceil(file.size / 1024)} Ko)</span>
                <button aria-label="Retirer le fichier" onClick={() => setFile(null)} className="ml-auto"><X size={14} /></button>
              </div>
            )}
            <div className="flex gap-2">
              <input ref={fileInput} type="file" className="hidden" accept=".pdf,.xlsx,.csv,.tsv,.txt,.json,.md,.html,.xml,.png,.jpg,.jpeg,.webp,.gif" onChange={(e) => { const f = e.target.files?.[0]; if (f) setFile(f); e.target.value = ''; }} />
              <button aria-label="Joindre un fichier à analyser" title="Joindre un fichier à analyser (PDF, Excel, CSV, image…)" onClick={() => fileInput.current?.click()} className="w-11 h-11 rounded-xl border border-gray-200 dark:border-white/10 flex items-center justify-center text-gray-600 dark:text-gray-300"><Paperclip size={16} /></button>
              <input value={msg} onChange={(e) => setMsg(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') send(); }} placeholder={file ? 'Que veux-tu savoir sur ce fichier ?' : `Écrire à ${a.name}…`} className="flex-1 min-w-0 min-h-[42px] rounded-xl border border-gray-200 dark:border-white/10 bg-transparent px-3 text-sm text-gray-900 dark:text-white" />
              <button aria-label="Envoyer" onClick={send} disabled={sending} className="w-11 h-11 rounded-xl bg-primary-400 text-[#04121a] flex items-center justify-center"><Send size={16} /></button>
            </div>
          </section>
        </div>

        <div className="flex-[1_1_320px] min-w-[290px] space-y-5">
          <section className={card + ' space-y-3'}>
            <div className="flex justify-between items-baseline"><div className={label}>À VALIDER</div><span className="text-xl font-bold text-primary-400">{pending.length}</span></div>
            {pending.length === 0 && <p className="text-sm text-gray-400">Rien en attente.</p>}
            {pending.map((q: any) => <QueueItem key={q.id} item={q} />)}
          </section>

          {['design', 'seo', 'social'].includes(a.type) && (
            <DeliverablesPanel agent={a} deliverables={data.deliverables || []} accounts={data.accounts || []} onChanged={load} />
          )}
          {(expert || ['marketing', 'secretary', 'client', 'accounting'].includes(a.type)) && (data.memos || []).length > 0 && <MemosPanel memos={data.memos} />}

          <section className={card + ' space-y-3'}>
            <div className={label}>RÉGLAGES</div>
            <label className="block text-xs text-gray-500">Consignes pour {a.name}
              <textarea value={settings.instructions} onChange={(e) => setSettings({ ...settings, instructions: e.target.value })} rows={4} placeholder={({
                client: 'Ex. : client exigeant sur le coût par lead, objectif 40 ₪ max. Il parle hébreu.',
                accounting: 'Ex. : relance seulement après 10 jours de retard, ton très poli.',
                ads: 'Ex. : objectif GDE 25 € par lead max ; Elad Solar 60 ₪. Ne coupe jamais un ensemble avant 3 jours.',
                seo: 'Ex. : Prahim Basade vise « משלוח פרחים » à Herzliya et Raanana. Articles de 1000 mots.',
                design: 'Ex. : GDE aime le vert et le doré ; pas d’animations lourdes sur mobile.',
                social: 'Ex. : Weboost 3 posts par semaine, ton expert mais accessible ; pas de publication le Chabbat.',
              } as Record<string, string>)[a.type] || 'Ex. : sois bref, trois points maximum.'} className="mt-1 w-full rounded-xl border border-gray-200 dark:border-white/10 bg-transparent p-2 text-sm text-gray-900 dark:text-white" />
            </label>
            {a.customer_id && (
              <>
                <div className="text-xs text-gray-500">Services gérés par Weboost
                  <div className="mt-1"><ServicePicker compact value={settings.services} onChange={(v) => setSettings({ ...settings, services: v })} /></div>
                </div>
                {(settings.services.length === 0 || settings.services.includes('Publicité Meta')) && (
                <label className="block text-xs text-gray-500">Compte publicitaire Meta (act_…)
                  <input value={settings.meta} onChange={(e) => setSettings({ ...settings, meta: e.target.value })} placeholder="act_1234567890" className="mt-1 w-full min-h-[40px] rounded-xl border border-gray-200 dark:border-white/10 bg-transparent px-2 text-sm text-gray-900 dark:text-white" />
                </label>
                )}
                {(settings.services.length === 0 || settings.services.includes('Publicité Google')) && (
                <label className="block text-xs text-gray-500">Compte Google Ads (10 chiffres)
                  <input value={settings.google} onChange={(e) => setSettings({ ...settings, google: e.target.value })} placeholder="123-456-7890" className="mt-1 w-full min-h-[40px] rounded-xl border border-gray-200 dark:border-white/10 bg-transparent px-2 text-sm text-gray-900 dark:text-white" />
                </label>
                )}
              </>
            )}
            <button onClick={saveSettings} className="w-full min-h-[40px] rounded-xl border border-gray-200 dark:border-white/10 text-sm font-semibold flex items-center justify-center gap-2 text-gray-700 dark:text-gray-200">
              <Save size={15} /> {saved ? 'Enregistré ✓' : 'Enregistrer'}
            </button>
          </section>

          {data.reports.length > 1 && (
            <section className={card + ' space-y-2'}>
              <div className={label}>POINTS PRÉCÉDENTS</div>
              {data.reports.slice(1).map((r: any) => (
                <details key={r.id} className="text-sm">
                  <summary className="cursor-pointer text-gray-600 dark:text-gray-300">{new Date(r.created_at).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })}</summary>
                  <p className="mt-1 text-gray-700 dark:text-gray-300 whitespace-pre-line">{r.summary}</p>
                </details>
              ))}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
