import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from '../utils/api';
import { FileText, Loader2, Check, X, ArrowLeft } from 'lucide-react';
import { DeliverableViewer } from '../components/agents/ExpertPanels';

const KIND: Record<string, string> = { article: 'Article', creative: 'Visuel / vidéo', design: 'Habillage du site' };
const card = 'rounded-3xl border border-gray-200 dark:border-white/[0.06] bg-white dark:bg-surface-800/70';

// Tous les livrables des experts : articles de Sofia, dossiers créatifs et habillages de Léa
export default function Deliverables() {
  const [items, setItems] = useState<any[] | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [kind, setKind] = useState('');
  const load = () => axios.get('/api/agents/deliverables/all').then((r) => setItems(r.data.deliverables));
  useEffect(() => { load(); }, []);
  const shown = (items || []).filter((d) => !kind || d.kind === kind);

  return (
    <div>
      <Link to="/agents" className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-primary-500 mb-4"><ArrowLeft size={15} /> Le bureau</Link>
      <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
        <div>
          <h1 className="text-3xl font-bold text-gray-900 dark:text-gray-100 flex items-center gap-3"><FileText className="text-violet-500" size={28} /> Livrables</h1>
          <p className="text-gray-600 dark:text-gray-400 mt-2">Articles rédigés, dossiers créatifs et propositions d'habillage prêts à utiliser.</p>
        </div>
        <div className="inline-flex rounded-xl bg-gray-100 dark:bg-white/[0.05] p-1 text-sm">
          {[['', 'Tout'], ['article', 'Articles'], ['creative', 'Visuels'], ['design', 'Habillages']].map(([k, l]) => (
            <button key={k} onClick={() => setKind(k)} className={`px-3 py-1.5 rounded-lg transition ${kind === k ? 'bg-white dark:bg-white/10 shadow-sm font-semibold text-gray-900 dark:text-gray-100' : 'text-gray-500 dark:text-gray-400'}`}>{l}</button>
          ))}
        </div>
      </div>
      {!items ? <div className="flex items-center gap-2 text-gray-500"><Loader2 className="animate-spin" size={18} /> Chargement…</div>
        : shown.length === 0 ? (
          <div className={`${card} p-10 text-center`}>
            <FileText className="mx-auto text-violet-400 mb-3" size={36} />
            <p className="font-semibold text-gray-900 dark:text-gray-100">Pas encore de livrable</p>
            <p className="text-sm text-gray-500 mt-1">Valide une proposition d'article, de visuel ou d'habillage dans « À valider », ou passe commande depuis la page de Léa, Sofia ou Tal.</p>
          </div>
        ) : (
          <div className={`${card} divide-y divide-gray-100 dark:divide-white/[0.05]`}>
            {shown.map((d) => (
              <button key={d.id} onClick={() => setOpen(d.id)} className="w-full text-left px-5 py-3.5 flex items-center gap-3 hover:bg-gray-50 dark:hover:bg-white/[0.02]">
                {d.status === 'generating' ? <Loader2 size={16} className="animate-spin text-violet-500 shrink-0" /> : d.status === 'done' ? <Check size={16} className="text-green-500 shrink-0" /> : d.status === 'error' ? <X size={16} className="text-red-500 shrink-0" /> : <FileText size={16} className="text-gray-400 shrink-0" />}
                <span className="flex-1 min-w-0">
                  <span className="block font-medium text-gray-900 dark:text-gray-100 truncate" dir="auto">{d.title}</span>
                  <span className="block text-xs text-gray-500"><span style={{ color: d.agent_color }} className="font-semibold">{d.agent_name}</span> · {KIND[d.kind]}{d.customer_name ? ` · ${d.customer_name}` : ''}</span>
                </span>
                <span className="text-xs text-gray-400 shrink-0">{new Date(d.created_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}</span>
              </button>
            ))}
          </div>
        )}
      {open && <DeliverableViewer id={open} onClose={() => setOpen(null)} onChanged={load} />}
    </div>
  );
}
