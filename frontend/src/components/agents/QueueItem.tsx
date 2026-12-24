import { useState } from 'react';
import axios from '../../utils/api';
import { Check, X, Copy, MessageCircle, Mail } from 'lucide-react';

export interface QueueEntry {
  id: number;
  title: string;
  detail?: string;
  kind: 'task' | 'message' | 'info' | 'article' | 'creative' | 'design';
  status: 'pending' | 'approved' | 'rejected';
  payload?: { message?: string | null; brief?: string | null; account?: string | null };
  agent_name?: string;
  agent_color?: string;
}

const KIND: Record<string, string> = { task: 'Tâche', message: 'Message', info: 'Info', article: 'Article', creative: 'Visuel', design: 'Habillage site' };
// Ce que fait le bouton vert, selon le type de proposition
const APPROVE_LABEL: Record<string, string> = {
  task: 'Ajouter à ma CheckList', message: 'Préparer l’envoi', info: 'Bien noté',
  article: 'Lancer la rédaction', creative: 'Lancer la création', design: 'Lancer la création',
};
const HINT: Record<string, string> = {
  task: 'Une tâche pour toi : elle part dans ta CheckList, le logiciel ne la fait pas à ta place.',
  message: 'Rien n’est envoyé automatiquement : tu copies le message ou tu l’ouvres dans WhatsApp / ton e-mail.',
};
const PRODUCES: Record<string, string> = { article: 'Sofia rédige l’article', creative: 'Léa prépare le dossier créatif', design: 'Léa prépare la proposition' };

// Une action proposée par un agent : Valider / Refuser. Rien ne part sans ce clic.
export default function QueueItem({ item, onDone }: { item: QueueEntry; onDone?: () => void }) {
  const [state, setState] = useState(item.status);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [copied, setCopied] = useState(false);

  const decide = async (decision: 'approve' | 'reject') => {
    setBusy(true);
    try {
      const res = await axios.post(`/api/agents/queue/${item.id}/decision`, { decision });
      setState(res.data.item.status);
      setResult(res.data.result || null);
      onDone?.();
    } catch (e) {
      alert("Impossible d'enregistrer la décision.");
    } finally {
      setBusy(false);
    }
  };

  const message = result?.message || item.payload?.message;
  const phone = result?.phone ? String(result.phone).replace(/[^\d]/g, '') : '';

  return (
    <div className={`rounded-2xl border border-gray-200 dark:border-white/[0.07] bg-white dark:bg-surface-900/60 p-3 ${state !== 'pending' ? 'opacity-70' : ''}`}>
      {item.agent_name && (
        <div className="flex items-center gap-2 text-[11px] font-bold" style={{ color: item.agent_color || '#22d3ee' }}>
          <span className="w-2 h-2 rounded-full" style={{ background: item.agent_color || '#22d3ee' }} />
          {item.agent_name}
          <span className="ml-auto font-medium text-gray-400">{KIND[item.kind] || 'Info'}{item.payload?.account ? ` · ${item.payload.account}` : ''}</span>
        </div>
      )}
      <div className="mt-1 text-sm font-semibold text-gray-900 dark:text-gray-100 leading-snug">{item.title}</div>
      {item.detail && <div className="mt-1 text-xs text-gray-500 dark:text-gray-400 leading-snug">{item.detail}</div>}
      {item.payload?.brief && state === 'pending' && (
        <div className="mt-2 text-xs rounded-xl bg-violet-500/[0.07] p-2 text-gray-700 dark:text-gray-300 whitespace-pre-line" dir="auto">{item.payload.brief}</div>
      )}
      {item.kind === 'message' && message && state === 'pending' && (
        <div className="mt-2 text-xs rounded-xl bg-gray-50 dark:bg-surface-800 p-2 text-gray-700 dark:text-gray-300 whitespace-pre-line" dir="auto">{message}</div>
      )}

      {state === 'pending' && HINT[item.kind] && <div className="mt-2 text-[11px] text-gray-400 leading-snug">{HINT[item.kind]}</div>}
      {state === 'pending' ? (
        <div className="flex gap-2 mt-3">
          <button disabled={busy} onClick={() => decide('approve')} className="flex-1 min-h-[36px] rounded-xl bg-green-500/15 text-green-600 dark:text-green-400 text-xs font-bold flex items-center justify-center gap-1 hover:bg-green-500/25">
            <Check size={14} /> {APPROVE_LABEL[item.kind] || 'Valider'}
          </button>
          <button disabled={busy} onClick={() => decide('reject')} className="flex-1 min-h-[36px] rounded-xl bg-red-500/10 text-red-500 dark:text-red-300 text-xs font-bold flex items-center justify-center gap-1 hover:bg-red-500/20">
            <X size={14} /> Refuser
          </button>
        </div>
      ) : (
        <div className={`mt-2 text-xs font-bold ${state === 'approved' ? 'text-green-600 dark:text-green-400' : 'text-gray-400'}`}>
          {state === 'approved'
            ? item.kind === 'task' ? <>✓ Ajouté à ta CheckList · <a href="/checklist" className="underline">l’ouvrir</a></>
              : PRODUCES[item.kind] ? `✓ Validé : ${PRODUCES[item.kind]} (1 à 2 min), à retrouver dans « Livrables »`
              : '✓ Validé'
            : '✕ Refusé'}
        </div>
      )}

      {state === 'approved' && message && (
        <div className="mt-2 space-y-2">
          <div className="text-xs rounded-xl bg-gray-50 dark:bg-surface-800 p-2 text-gray-700 dark:text-gray-300 whitespace-pre-line" dir="auto">{message}</div>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => { navigator.clipboard.writeText(message); setCopied(true); }} className="min-h-[34px] px-3 rounded-xl border border-gray-200 dark:border-white/10 text-xs font-semibold flex items-center gap-1 text-gray-700 dark:text-gray-200">
              <Copy size={13} /> {copied ? 'Copié' : 'Copier'}
            </button>
            {phone && (
              <a href={`https://wa.me/${phone}?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer" className="min-h-[34px] px-3 rounded-xl bg-green-500/15 text-green-600 dark:text-green-400 text-xs font-semibold flex items-center gap-1">
                <MessageCircle size={13} /> WhatsApp
              </a>
            )}
            {result?.email && (
              <a href={`mailto:${result.email}?body=${encodeURIComponent(message)}`} className="min-h-[34px] px-3 rounded-xl border border-gray-200 dark:border-white/10 text-xs font-semibold flex items-center gap-1 text-gray-700 dark:text-gray-200">
                <Mail size={13} /> E-mail
              </a>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
