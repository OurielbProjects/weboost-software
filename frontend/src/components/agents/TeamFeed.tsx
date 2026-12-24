import { useEffect, useState } from 'react';
import axios from '../../utils/api';
import { MessagesSquare, ArrowRight } from 'lucide-react';

interface Memo {
  id: number;
  message: string;
  created_at: string;
  from_id: number; from_name: string; from_color: string;
  to_id: number | null; to_name: string | null; to_color: string | null;
  account: string | null;
}

const when = (iso: string) => {
  const d = new Date(iso);
  const days = Math.floor((Date.now() - d.getTime()) / 86400000);
  const t = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  return days === 0 ? `aujourd'hui ${t}` : days === 1 ? `hier ${t}` : d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
};

// Fil de l'équipe : ce que les agents se transmettent entre eux pour aboutir aux meilleures propositions
export default function TeamFeed({ onOpen, refreshKey }: { onOpen?: (agentId: number) => void; refreshKey?: string }) {
  const [memos, setMemos] = useState<Memo[] | null>(null);
  const [all, setAll] = useState(false);

  useEffect(() => {
    axios.get('/api/agents/team/feed').then((r) => setMemos(r.data.memos || [])).catch(() => setMemos([]));
  }, [refreshKey]);

  if (!memos) return null;
  const shown = all ? memos : memos.slice(0, 8);

  return (
    <section className="rounded-3xl border border-gray-200 dark:border-white/[0.06] bg-white dark:bg-surface-800/70 p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3 mb-1">
        <h2 className="text-sm font-bold text-gray-900 dark:text-white flex items-center gap-2"><MessagesSquare size={16} className="text-violet-500" /> Fil de l'équipe</h2>
        <span className="text-xs text-gray-500">{memos.length} échange{memos.length > 1 ? 's' : ''} sur 14 jours</span>
      </div>
      <p className="text-xs text-gray-500 mb-4">Ce que les agents se disent entre eux : chacun tient compte des messages reçus dans son prochain point.</p>
      {memos.length === 0 ? (
        <p className="text-sm text-gray-400 py-4 text-center">Pas encore d'échange. Lance le point du matin ou une réunion d'équipe.</p>
      ) : (
        <ol className="space-y-2.5">
          {shown.map((m) => (
            <li key={m.id} className="rounded-2xl bg-gray-50 dark:bg-white/[0.03] px-3.5 py-2.5">
              <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold">
                <button onClick={() => onOpen?.(m.from_id)} style={{ color: m.from_color }} className="hover:underline">{m.from_name}</button>
                <ArrowRight size={12} className="text-gray-400" />
                {m.to_id ? <button onClick={() => onOpen?.(m.to_id!)} style={{ color: m.to_color || undefined }} className="hover:underline">{m.to_name}</button> : <span className="text-gray-500">toute l'équipe</span>}
                {m.account && <span className="font-medium text-gray-500">· {m.account}</span>}
                <span className="ml-auto font-medium text-gray-400">{when(m.created_at)}</span>
              </div>
              <p className="mt-1 text-sm text-gray-700 dark:text-gray-300 leading-snug" dir="auto">{m.message}</p>
            </li>
          ))}
        </ol>
      )}
      {memos.length > 8 && (
        <button onClick={() => setAll(!all)} className="mt-3 text-xs font-semibold text-primary-600 dark:text-primary-400 hover:underline">
          {all ? 'Voir moins' : `Voir les ${memos.length} échanges`}
        </button>
      )}
    </section>
  );
}
