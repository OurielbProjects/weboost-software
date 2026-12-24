import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from '../../utils/api';
import { FileText, Loader2, Copy, Download, Trash2, Check, X, Sparkles, MessagesSquare, ArrowRight, CalendarDays, AlertTriangle } from 'lucide-react';

const card = 'rounded-3xl border border-gray-200 dark:border-white/[0.06] bg-white dark:bg-surface-800/70 p-4';
const label = 'text-[11px] font-bold tracking-widest text-gray-500';
const money = (n: any, cur = 'ILS') => (n == null ? '—' : `${Math.round(Number(n)).toLocaleString('fr-FR')} ${({ ILS: '₪', EUR: '€', USD: '$', GBP: '£' } as any)[cur] || cur || ''}`);
const KIND: Record<string, string> = { article: 'Article', creative: 'Visuel / vidéo', design: 'Habillage du site' };

// ---------- Adam : tableau des comptes publicitaires ----------
export function AdsExpertTable({ metrics }: { metrics: any }) {
  const rows: any[] = metrics?.comptes || [];
  if (!rows.length) return <p className="text-sm text-gray-400">Pas encore d'analyse. Adam a besoin des comptes publicitaires (act_…) dans les réglages des agents clients, puis d'un point.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead><tr className="text-left text-xs text-gray-500 border-b border-gray-100 dark:border-white/[0.06]">
          <th className="py-2 pr-3">Compte</th><th className="pr-3 text-right">Dépense 7 j</th><th className="pr-3 text-right">Leads</th><th className="pr-3 text-right">Coût / lead</th><th className="pr-3 text-right">vs 7 j avant</th><th className="text-right">Alertes</th>
        </tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.compte} className="border-b border-gray-50 dark:border-white/[0.03]">
              <td className="py-2 pr-3 font-semibold text-gray-800 dark:text-gray-100">{r.compte}</td>
              {r.erreur ? <td colSpan={5} className="text-xs text-red-500">{r.erreur}</td> : (
                <>
                  <td className="pr-3 text-right">{money(r.depense, r.devise)}</td>
                  <td className="pr-3 text-right">{r.leads ?? '—'}</td>
                  <td className="pr-3 text-right font-semibold">{r.cpl ? money(r.cpl, r.devise) : '—'}</td>
                  <td className={`pr-3 text-right font-semibold ${r.evolution_cpl == null ? 'text-gray-400' : r.evolution_cpl > 10 ? 'text-red-500' : r.evolution_cpl < -10 ? 'text-green-600 dark:text-green-400' : 'text-gray-500'}`}>
                    {r.evolution_cpl == null ? '—' : `${r.evolution_cpl > 0 ? '+' : ''}${r.evolution_cpl} %`}
                  </td>
                  <td className="text-right">{r.signaux ? <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-300 font-semibold"><AlertTriangle size={13} />{r.signaux}</span> : <span className="text-gray-400">0</span>}</td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-[11px] text-gray-400">« vs 7 j avant » = évolution du coût par lead. Le détail par ensemble de publicités est dans son point et dans ses actions.</p>
    </div>
  );
}

// ---------- Sofia : état SEO des sites ----------
export function SeoExpertTable({ metrics }: { metrics: any }) {
  const rows: any[] = metrics?.sites || [];
  if (!rows.length) return <p className="text-sm text-gray-400">Pas encore d'audit. Sofia analyse les sites des comptes qui ont le service « Site web » ou « SEO ».</p>;
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {rows.map((r) => (
        <div key={r.domaine} className="rounded-2xl bg-gray-50 dark:bg-white/[0.03] p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-sm text-gray-800 dark:text-gray-100 truncate">{r.domaine}</span>
            <span className={`text-xs font-bold rounded-full px-2 py-0.5 ${r.note_seo == null ? 'bg-gray-200 dark:bg-white/10 text-gray-500' : r.note_seo >= 90 ? 'bg-green-500/15 text-green-600' : r.note_seo >= 75 ? 'bg-amber-500/15 text-amber-600' : 'bg-red-500/15 text-red-500'}`}>SEO {r.note_seo ?? '—'}</span>
          </div>
          <div className="text-xs text-gray-500 mt-1">{r.compte} · {r.pages} page(s) analysée(s) · <b className={r.problemes ? 'text-amber-600 dark:text-amber-300' : ''}>{r.problemes} point(s) à corriger</b></div>
        </div>
      ))}
    </div>
  );
}

// ---------- Échanges de l'agent avec ses collègues ----------
export function MemosPanel({ memos }: { memos: any[] }) {
  return (
    <section className={card + ' space-y-2'}>
      <div className={label + ' flex items-center gap-1.5'}><MessagesSquare size={13} /> ÉCHANGES AVEC L'ÉQUIPE</div>
      {memos.length === 0 && <p className="text-sm text-gray-400">Pas encore d'échange.</p>}
      {memos.slice(0, 12).map((m) => (
        <div key={m.id} className="text-sm rounded-xl bg-gray-50 dark:bg-white/[0.03] px-3 py-2">
          <div className="flex flex-wrap items-center gap-1 text-[11px] font-bold">
            <span style={{ color: m.from_color }}>{m.from_name}</span><ArrowRight size={11} className="text-gray-400" /><span className="text-gray-500">{m.to_name || "l'équipe"}</span>
            {m.account && <span className="font-medium text-gray-400">· {m.account}</span>}
          </div>
          <p className="mt-0.5 text-gray-700 dark:text-gray-300 leading-snug" dir="auto">{m.message}</p>
        </div>
      ))}
    </section>
  );
}

// ---------- Livrables : visionneuse ----------
const LABELS: Record<string, string> = {
  why: 'Pourquoi maintenant', dates: 'Dates', palette: 'Couleurs', changes: 'Changements', banner_html: 'Bandeau prêt à coller',
  image_prompts: "Prompts d'images", checklist: 'Étapes', format: 'Format', dimensions: 'Dimensions', hook: 'Accroche',
  slides_or_scenes: 'Slides / scènes', caption: 'Légende', hashtags: 'Hashtags', music_mood: 'Ambiance sonore', publish_when: 'Quand publier',
  mise_en_ligne: 'Mise en ligne', retrait: 'Retrait', zone: 'Zone', avant: 'Avant', apres: 'Après', texte: 'Texte',
  texte_a_l_ecran: "Texte à l'écran", visuel: 'Visuel', duree_s: 'Durée (s)',
};
const lab = (k: string) => LABELS[k] || k.replace(/_/g, ' ');
function KV({ obj }: { obj: Record<string, any> }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
      {Object.entries(obj).map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-gray-500">{lab(k)}</dt>
          <dd className="text-gray-800 dark:text-gray-200" dir="auto">{typeof v === 'object' ? JSON.stringify(v) : String(v)}</dd>
        </div>
      ))}
    </dl>
  );
}

function pretty(d: any) {
  if (d.kind === 'article') return d.content;
  try { return JSON.parse(d.content); } catch { return d.content; }
}

export function DeliverableViewer({ id, onClose, onChanged }: { id: number; onClose: () => void; onChanged?: () => void }) {
  const [d, setD] = useState<any>(null);
  const [copied, setCopied] = useState('');
  useEffect(() => {
    let alive = true;
    const load = () => axios.get(`/api/agents/deliverables/${id}`).then((r) => {
      if (!alive) return;
      setD(r.data.deliverable);
      if (r.data.deliverable.status === 'generating') setTimeout(load, 5000);
    });
    load();
    return () => { alive = false; };
  }, [id]);

  const copy = (txt: string, k: string) => { navigator.clipboard.writeText(txt); setCopied(k); setTimeout(() => setCopied(''), 1500); };
  const download = () => {
    const isArticle = d.kind === 'article';
    const meta = d.meta || {};
    const body = isArticle
      ? `# ${d.title}\n\nTitle : ${meta.seo_title || ''}\nMeta description : ${meta.meta_description || ''}\nSlug : ${meta.slug || ''}\nMot-clé : ${meta.keyword || ''}\n\n${d.content}${Array.isArray(meta.faq) && meta.faq.length ? `\n\n## FAQ\n\n${meta.faq.map((f: any) => `**${f.q}**\n\n${f.a}`).join('\n\n')}` : ''}`
      : d.content;
    const blob = new Blob([body], { type: isArticle ? 'text/markdown' : 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${(d.meta?.slug || d.title).replace(/[^\p{L}\d]+/gu, '-').slice(0, 60)}.${isArticle ? 'md' : 'json'}`;
    a.click();
  };
  const setStatus = async (status: string) => { await axios.put(`/api/agents/deliverables/${id}`, { status }); setD({ ...d, status }); onChanged?.(); };
  const remove = async () => { await axios.delete(`/api/agents/deliverables/${id}`); onChanged?.(); onClose(); };

  const p = d ? pretty(d) : null;
  const meta = d?.meta || {};

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white dark:bg-surface-800 border border-gray-200 dark:border-white/10 rounded-2xl w-full max-w-3xl max-h-[90vh] overflow-y-auto shadow-2xl" onClick={(e) => e.stopPropagation()}>
        {!d ? <div className="p-8 flex items-center gap-2 text-gray-500"><Loader2 size={18} className="animate-spin" /> Chargement…</div> : (
          <>
            <div className="sticky top-0 z-10 bg-white/95 dark:bg-surface-800/95 backdrop-blur border-b border-gray-100 dark:border-white/[0.06] px-6 py-4 flex items-start gap-3">
              <div className="flex-1 min-w-0">
                <div className="text-[11px] font-bold tracking-widest text-violet-500">{(KIND[d.kind] || d.kind).toUpperCase()} · {d.agent_name}{d.customer_name ? ` · ${d.customer_name}` : ''}</div>
                <h2 className="text-xl font-bold text-gray-900 dark:text-white mt-0.5" dir="auto">{d.title}</h2>
              </div>
              <button onClick={onClose} className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100 dark:hover:bg-white/10" aria-label="Fermer"><X size={20} /></button>
            </div>
            <div className="px-6 py-5 space-y-5">
              {d.status === 'generating' && <div className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-300"><Loader2 size={16} className="animate-spin text-violet-500" /> {d.agent_name} y travaille… (1 à 2 minutes)</div>}
              {d.status === 'error' && <div className="text-sm text-red-500">{d.content}</div>}

              {d.kind === 'article' && d.status !== 'generating' && d.status !== 'error' && (
                <>
                  <div className="grid sm:grid-cols-2 gap-2 text-sm">
                    {[['Balise title', meta.seo_title], ['Meta description', meta.meta_description], ['Slug', meta.slug], ['Mot-clé', meta.keyword]].map(([k, v]) => v ? (
                      <div key={k} className="rounded-xl bg-gray-50 dark:bg-white/[0.03] p-2.5">
                        <div className="text-[11px] font-bold text-gray-500 flex items-center justify-between">{k}<button onClick={() => copy(String(v), k as string)} className="text-gray-400 hover:text-primary-500">{copied === k ? <Check size={12} /> : <Copy size={12} />}</button></div>
                        <div className="text-gray-800 dark:text-gray-200 mt-0.5" dir="auto">{v}</div>
                      </div>
                    ) : null)}
                  </div>
                  <article className="prose prose-sm dark:prose-invert max-w-none whitespace-pre-wrap text-gray-800 dark:text-gray-200 leading-relaxed" dir="auto">{p}</article>
                  {Array.isArray(meta.faq) && meta.faq.length > 0 && (
                    <div><h3 className="font-semibold text-sm mb-2">FAQ</h3>{meta.faq.map((f: any, i: number) => <div key={i} className="mb-2 text-sm" dir="auto"><b>{f.q}</b><p className="text-gray-600 dark:text-gray-300">{f.a}</p></div>)}</div>
                  )}
                  {meta.image_prompt && <Prompt text={meta.image_prompt} onCopy={() => copy(meta.image_prompt, 'img')} copied={copied === 'img'} />}
                </>
              )}

              {d.kind !== 'article' && typeof p === 'object' && p && (
                <div className="space-y-3 text-sm">
                  {Object.entries(p).filter(([k]) => !['title', 'request'].includes(k)).map(([k, v]) => (
                    <div key={k}>
                      <div className="text-[11px] font-bold tracking-wider text-gray-500 uppercase mb-1">{lab(k)}</div>
                      {k === 'banner_html' && typeof v === 'string' ? (
                        <div className="space-y-2">
                          <iframe title="Aperçu du bandeau" srcDoc={v} sandbox="" className="w-full h-40 rounded-xl border border-gray-200 dark:border-white/10 bg-white" />
                          <button onClick={() => copy(v, 'html')} className="text-xs font-semibold text-primary-600 dark:text-primary-400 flex items-center gap-1">{copied === 'html' ? <Check size={12} /> : <Copy size={12} />} Copier le code</button>
                        </div>
                      ) : Array.isArray(v) && /prompt/.test(k) ? (
                        (v as string[]).map((t, i) => <Prompt key={i} text={t} onCopy={() => copy(t, `${k}${i}`)} copied={copied === `${k}${i}`} />)
                      ) : typeof v === 'string' ? (
                        <p className="text-gray-800 dark:text-gray-200 whitespace-pre-wrap" dir="auto">{v}</p>
                      ) : k === 'palette' && Array.isArray(v) ? (
                        <div className="flex flex-wrap gap-2">{(v as string[]).map((c) => <span key={c} className="inline-flex items-center gap-1.5 text-xs font-mono rounded-lg border border-gray-200 dark:border-white/10 px-2 py-1"><span className="w-4 h-4 rounded" style={{ background: c }} />{c}</span>)}</div>
                      ) : Array.isArray(v) && v.every((x) => typeof x === 'string') ? (
                        <ul className="list-disc pl-5 text-gray-800 dark:text-gray-200">{(v as string[]).map((x, i) => <li key={i} dir="auto">{x}</li>)}</ul>
                      ) : Array.isArray(v) && v.every((x) => x && typeof x === 'object') ? (
                        <div className="space-y-2">{(v as any[]).map((x, i) => <div key={i} className="rounded-xl bg-gray-50 dark:bg-white/[0.03] p-3"><KV obj={x} /></div>)}</div>
                      ) : v && typeof v === 'object' ? (
                        <div className="rounded-xl bg-gray-50 dark:bg-white/[0.03] p-3"><KV obj={v as any} /></div>
                      ) : (
                        <pre className="text-xs rounded-xl bg-gray-50 dark:bg-white/[0.03] p-3 overflow-x-auto whitespace-pre-wrap" dir="auto">{JSON.stringify(v, null, 2)}</pre>
                      )}
                    </div>
                  ))}
                </div>
              )}
              {d.kind !== 'article' && typeof p === 'string' && d.status === 'draft' && <pre className="text-sm whitespace-pre-wrap">{p}</pre>}
            </div>
            {d.status !== 'generating' && (
              <div className="sticky bottom-0 bg-white/95 dark:bg-surface-800/95 backdrop-blur border-t border-gray-100 dark:border-white/[0.06] px-6 py-3 flex flex-wrap gap-2">
                {d.status !== 'error' && <button onClick={() => copy(d.kind === 'article' ? d.content : d.content, 'all')} className="btn btn-secondary !py-2 text-sm flex items-center gap-1.5">{copied === 'all' ? <Check size={15} /> : <Copy size={15} />} Copier</button>}
                {d.status !== 'error' && <button onClick={download} className="btn btn-secondary !py-2 text-sm flex items-center gap-1.5"><Download size={15} /> Télécharger</button>}
                {d.status === 'draft' && <button onClick={() => setStatus('done')} className="btn btn-primary !py-2 text-sm flex items-center gap-1.5"><Check size={15} /> Marquer comme utilisé</button>}
                {d.status === 'done' && <span className="text-sm text-green-600 dark:text-green-400 flex items-center gap-1 px-2"><Check size={15} /> Utilisé</span>}
                <button onClick={remove} className="ml-auto text-sm text-red-500 hover:text-red-600 flex items-center gap-1"><Trash2 size={15} /> Supprimer</button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function Prompt({ text, onCopy, copied }: { text: string; onCopy: () => void; copied: boolean }) {
  return (
    <div className="rounded-xl bg-violet-500/[0.07] p-2.5 text-xs text-gray-700 dark:text-gray-300 flex gap-2 mb-1.5">
      <Sparkles size={13} className="text-violet-500 shrink-0 mt-0.5" />
      <span className="flex-1">{text}</span>
      <button onClick={onCopy} className="text-gray-400 hover:text-primary-500 shrink-0" aria-label="Copier le prompt">{copied ? <Check size={13} /> : <Copy size={13} />}</button>
    </div>
  );
}

// ---------- Livrables d'un expert + commande ----------
export function DeliverablesPanel({ agent, deliverables, accounts, onChanged }: { agent: any; deliverables: any[]; accounts: any[]; onChanged: () => void }) {
  const kinds: string[] = agent.type === 'seo' ? ['article'] : agent.type === 'design' ? ['creative', 'design'] : agent.type === 'social' ? ['creative'] : [];
  const [kind, setKind] = useState(kinds[0]);
  const [customerId, setCustomerId] = useState('');
  const [request, setRequest] = useState('');
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const [error, setError] = useState('');

  const order = async () => {
    setBusy(true); setError('');
    try {
      const r = await axios.post(`/api/agents/${agent.id}/deliverables`, { kind, customerId: customerId || null, request });
      setRequest('');
      onChanged();
      setOpen(r.data.deliverable.id);
    } catch (e: any) {
      setError(e.response?.data?.error || 'Erreur');
    } finally { setBusy(false); }
  };

  const placeholder = kind === 'article'
    ? 'Ex. : article en hébreu sur « משלוח פרחים בהרצליה » pour Prahim Basade'
    : kind === 'design'
      ? 'Ex. : habillage Fêtes de fin d’année pour le site de GDE Énergie, du 20/12 au 3/01'
      : 'Ex. : Reel de 20 s pour Weboost sur « 3 erreurs qui ruinent vos pubs Meta »';

  return (
    <section className={card + ' space-y-3'}>
      <div className={label + ' flex items-center gap-1.5'}><FileText size={13} /> LIVRABLES</div>
      {kinds.length > 0 && (
        <div className="space-y-2 rounded-2xl bg-gray-50 dark:bg-white/[0.03] p-3">
          <div className="text-xs font-semibold text-gray-600 dark:text-gray-300">Commander à {agent.name}</div>
          <div className="flex flex-wrap gap-2">
            {kinds.length > 1 && (
              <select value={kind} onChange={(e) => setKind(e.target.value)} className="input !py-2 !w-auto text-sm" aria-label="Type">
                {kinds.map((k) => <option key={k} value={k}>{KIND[k]}</option>)}
              </select>
            )}
            <select value={customerId} onChange={(e) => setCustomerId(e.target.value)} className="input !py-2 !w-auto text-sm flex-1 min-w-[150px]" aria-label="Compte">
              <option value="">Weboost (moi)</option>
              {accounts.map((c) => <option key={c.id} value={c.id}>{c.name}{c.account_type === 'internal' ? ' (à moi)' : ''}</option>)}
            </select>
          </div>
          <textarea value={request} onChange={(e) => setRequest(e.target.value)} rows={2} className="input text-sm" placeholder={placeholder} />
          {error && <p className="text-xs text-red-500">{error}</p>}
          <button onClick={order} disabled={busy || request.trim().length < 5} className="btn btn-primary !py-2 text-sm w-full flex items-center justify-center gap-2">
            {busy ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />} Lancer
          </button>
        </div>
      )}
      {deliverables.length === 0 && <p className="text-sm text-gray-400">Aucun livrable pour l'instant. Valide une de ses propositions ou passe une commande.</p>}
      {deliverables.map((d) => (
        <button key={d.id} onClick={() => setOpen(d.id)} className="w-full text-left rounded-xl px-3 py-2 hover:bg-gray-50 dark:hover:bg-white/[0.03] flex items-center gap-2">
          {d.status === 'generating' ? <Loader2 size={14} className="animate-spin text-violet-500 shrink-0" /> : d.status === 'done' ? <Check size={14} className="text-green-500 shrink-0" /> : d.status === 'error' ? <X size={14} className="text-red-500 shrink-0" /> : <FileText size={14} className="text-gray-400 shrink-0" />}
          <span className="flex-1 min-w-0">
            <span className="block text-sm text-gray-800 dark:text-gray-100 truncate" dir="auto">{d.title}</span>
            <span className="block text-[11px] text-gray-500">{KIND[d.kind]}{d.customer_name ? ` · ${d.customer_name}` : ''} · {new Date(d.created_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}</span>
          </span>
        </button>
      ))}
      {open && <DeliverableViewer id={open} onClose={() => setOpen(null)} onChanged={onChanged} />}
    </section>
  );
}

export function SocialShortcut() {
  return (
    <Link to="/social" className={card + ' flex items-center gap-3 hover:border-rose-400/50 transition'}>
      <CalendarDays className="text-rose-500" size={22} />
      <span className="flex-1">
        <span className="block text-sm font-semibold text-gray-900 dark:text-white">Calendrier des publications</span>
        <span className="block text-xs text-gray-500">Valide, ajoute les visuels, et Tal publie à l'heure prévue.</span>
      </span>
      <ArrowRight size={16} className="text-gray-400" />
    </Link>
  );
}

// ---------- Page d'un agent client : le travail des experts pour ce compte ----------
const EXPERT_META: Record<string, { name: string; role: string; color: string; services: string[] }> = {
  ads: { name: 'Adam', role: 'Pubs', color: '#38bdf8', services: ['Publicité Meta', 'Publicité Google'] },
  seo: { name: 'Sofia', role: 'SEO', color: '#34d399', services: ['SEO', 'Site web'] },
  design: { name: 'Léa', role: 'UI/UX & créa', color: '#e879f9', services: ['Site web', 'Réseaux sociaux', 'Vidéo / contenu'] },
  social: { name: 'Tal', role: 'Réseaux sociaux', color: '#fb7185', services: ['Réseaux sociaux', 'Vidéo / contenu'] },
};
const PRIO: Record<string, [string, string]> = {
  haute: ['Priorité haute', 'bg-red-500/15 text-red-600 dark:text-red-400'],
  moyenne: ['À faire', 'bg-amber-400/15 text-amber-700 dark:text-amber-300'],
  basse: ['Plus tard', 'bg-gray-500/10 text-gray-500'],
  ok: ['Tout va bien', 'bg-green-500/15 text-green-700 dark:text-green-400'],
};

export function ClientWorkboard({ work, services, internal, QueueItemC, onChanged }: { work: any; services: string[]; internal: boolean; QueueItemC: any; onChanged: () => void }) {
  const [open, setOpen] = useState<number | null>(null);
  if (!work) return null;
  const known = services.length > 0;
  const types = (['ads', 'seo', 'design', 'social'] as const).filter((t) =>
    work.findings.some((f: any) => f.type === t) || work.queue.some((q: any) => q.agent_type === t) ||
    (t === 'design' && internal) || (t === 'social' && (internal || services.includes('Réseaux sociaux'))) ||
    (known ? EXPERT_META[t].services.some((x) => services.includes(x)) : t !== 'social'));
  const pendingTotal = work.queue.filter((q: any) => q.status === 'pending').length;

  return (
    <section className={card + ' space-y-4'}>
      <div className="flex items-center justify-between gap-3">
        <div className={label}>TRAVAIL DES EXPERTS POUR CE COMPTE</div>
        {pendingTotal > 0 && <span className="text-xs font-bold rounded-full px-2.5 py-1 bg-amber-400/15 text-amber-700 dark:text-amber-300">{pendingTotal} à valider</span>}
      </div>
      {work.ads && !work.ads.erreur && (
        <div className="flex flex-wrap gap-x-6 gap-y-1 rounded-2xl bg-sky-500/[0.06] px-4 py-3 text-sm">
          <span className="text-gray-500">Pub 7 jours :</span>
          <span><b>{money(work.ads.depense, work.ads.devise)}</b> dépensés</span>
          <span><b>{work.ads.leads ?? 0}</b> leads</span>
          {work.ads.cpl ? <span>coût par lead <b>{money(work.ads.cpl, work.ads.devise)}</b></span> : null}
          {work.ads.evolution_cpl != null && <span className={work.ads.evolution_cpl > 10 ? 'text-red-500 font-semibold' : work.ads.evolution_cpl < -10 ? 'text-green-600 dark:text-green-400 font-semibold' : 'text-gray-500'}>{work.ads.evolution_cpl > 0 ? '+' : ''}{work.ads.evolution_cpl} % vs semaine d'avant</span>}
        </div>
      )}
      {types.length === 0 && <p className="text-sm text-gray-400">Aucun expert concerné par les services cochés.</p>}
      <div className="grid gap-3 lg:grid-cols-2">
        {types.map((t) => {
          const m = EXPERT_META[t];
          const f = work.findings.find((x: any) => x.type === t);
          const actions = work.queue.filter((q: any) => q.agent_type === t && q.status === 'pending');
          const done = work.queue.filter((q: any) => q.agent_type === t && q.status !== 'pending').length;
          const prio = f ? PRIO[f.priority] || PRIO.moyenne : null;
          return (
            <div key={t} className="rounded-2xl border p-3.5 space-y-2.5" style={{ borderColor: `${m.color}40` }}>
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full" style={{ background: m.color }} />
                <span className="text-sm font-bold" style={{ color: m.color }}>{m.name}</span>
                <span className="text-xs text-gray-500">{m.role}</span>
                {prio && <span className={`ml-auto text-[11px] font-bold rounded-full px-2 py-0.5 ${prio[1]}`}>{prio[0]}</span>}
              </div>
              {f ? (
                <>
                  <ul className="space-y-1">{(f.findings || []).map((x: string, i: number) => <li key={i} className="text-sm text-gray-700 dark:text-gray-300 flex gap-2" dir="auto"><span style={{ color: m.color }}>•</span>{x}</li>)}</ul>
                  {f.next_step && <p className="text-sm text-gray-900 dark:text-gray-100" dir="auto"><b>Prochaine étape :</b> {f.next_step}</p>}
                  <p className="text-[11px] text-gray-400">Analyse du {new Date(f.created_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}{done ? ` · ${done} action(s) déjà traitée(s)` : ''}</p>
                </>
              ) : <p className="text-sm text-gray-400">{m.name} n'a pas encore analysé ce compte : il le fera au prochain point.</p>}
              {actions.map((q: any) => <QueueItemC key={q.id} item={q} onDone={onChanged} />)}
              {t === 'social' && work.posts.length > 0 && (
                <div className="space-y-1">
                  {work.posts.slice(0, 4).map((p: any) => (
                    <div key={p.id} className="text-xs text-gray-600 dark:text-gray-300 flex gap-2">
                      <span className="text-gray-400 shrink-0 w-20">{p.scheduled_at ? new Date(p.scheduled_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) : 'sans date'}</span>
                      <span className="capitalize shrink-0">{p.platform}</span>
                      <span className="truncate" dir="auto">{p.caption}</span>
                    </div>
                  ))}
                  <Link to="/social" className="text-xs font-semibold text-rose-500 hover:underline inline-flex items-center gap-1">Ouvrir le calendrier <ArrowRight size={12} /></Link>
                </div>
              )}
              {(t === 'seo' || t === 'design') && work.deliverables.filter((d: any) => d.agent_name === m.name).slice(0, 3).map((d: any) => (
                <button key={d.id} onClick={() => setOpen(d.id)} className="w-full text-left text-xs flex items-center gap-2 rounded-lg px-2 py-1.5 bg-gray-50 dark:bg-white/[0.03] hover:bg-gray-100 dark:hover:bg-white/[0.06]">
                  <FileText size={13} className="text-gray-400" /><span className="truncate flex-1" dir="auto">{d.title}</span><span className="text-gray-400">{d.status === 'generating' ? 'en cours…' : d.status === 'done' ? 'utilisé' : 'prêt'}</span>
                </button>
              ))}
            </div>
          );
        })}
      </div>
      {open && <DeliverableViewer id={open} onClose={() => setOpen(null)} onChanged={onChanged} />}
    </section>
  );
}
