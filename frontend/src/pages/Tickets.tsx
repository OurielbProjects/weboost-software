import { useEffect, useMemo, useState } from 'react';
import axios from '../utils/api';
import {
  Plus, MessageSquare, AlertCircle, Clock, CheckCircle, XCircle, Edit2, Trash2, RotateCcw, Send, Loader2, X,
} from 'lucide-react';
import { useAuthStore } from '../store/authStore';

interface Ticket {
  id: number;
  customer_id: number | null;
  title: string;
  description: string;
  status: 'open' | 'in_progress' | 'resolved' | 'closed';
  priority: string;
  customer_name?: string;
  created_at: string;
  updated_at: string;
  resolved_at?: string | null;
}
interface Comment { id: number; comment: string; user_name?: string; created_at: string }

const STATUS: Record<Ticket['status'], { label: string; icon: JSX.Element; chip: string }> = {
  open: { label: 'Ouvert', icon: <AlertCircle size={16} className="text-blue-500" />, chip: 'bg-blue-500/10 text-blue-600 dark:text-blue-300' },
  in_progress: { label: 'En cours', icon: <Clock size={16} className="text-amber-500" />, chip: 'bg-amber-400/10 text-amber-600 dark:text-amber-300' },
  resolved: { label: 'Résolu', icon: <CheckCircle size={16} className="text-green-500" />, chip: 'bg-green-500/10 text-green-600 dark:text-green-400' },
  closed: { label: 'Fermé', icon: <XCircle size={16} className="text-gray-400" />, chip: 'bg-gray-500/10 text-gray-500 dark:text-gray-400' },
};
const PRIORITY: Record<string, { label: string; cls: string }> = {
  low: { label: 'Faible', cls: 'bg-gray-100 dark:bg-white/[0.06] text-gray-600 dark:text-gray-300' },
  medium: { label: 'Moyenne', cls: 'bg-blue-100 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300' },
  high: { label: 'Haute', cls: 'bg-orange-100 dark:bg-orange-500/15 text-orange-700 dark:text-orange-300' },
  urgent: { label: 'Urgente', cls: 'bg-red-100 dark:bg-red-500/15 text-red-700 dark:text-red-300' },
};
const isDone = (s: string) => s === 'resolved' || s === 'closed';
const EMPTY = { customer_id: '', title: '', description: '', priority: 'medium', status: 'open' };

export default function Tickets() {
  const { user } = useAuthStore();
  const isAdmin = user?.role === 'admin';
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editingTicket, setEditingTicket] = useState<Ticket | null>(null);
  const [formData, setFormData] = useState({ ...EMPTY });
  const [customers, setCustomers] = useState<any[]>([]);
  const [tab, setTab] = useState<'active' | 'done' | 'all'>('active');
  const [confirmDelete, setConfirmDelete] = useState<Ticket | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [comments, setComments] = useState<Comment[]>([]);
  const [newComment, setNewComment] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    fetchTickets();
    if (isAdmin) axios.get('/api/customers').then((r) => setCustomers(r.data.customers || [])).catch(() => {});
  }, [user]);

  const fetchTickets = async () => {
    try {
      const response = await axios.get('/api/tickets');
      setTickets(response.data.tickets || []);
    } catch (e) {
      console.error('Error fetching tickets:', e);
    } finally {
      setLoading(false);
    }
  };

  const closeModal = () => {
    setShowModal(false);
    setEditingTicket(null);
    setFormData({ ...EMPTY });
    setComments([]);
    setNewComment('');
    setError('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      if (editingTicket) {
        const { status, ...rest } = formData;
        await axios.put(`/api/tickets/${editingTicket.id}`, isAdmin ? formData : rest);
      } else {
        await axios.post('/api/tickets', formData);
      }
      closeModal();
      fetchTickets();
    } catch (err: any) {
      setError(err.response?.data?.error || 'Erreur lors de la sauvegarde du ticket');
    }
  };

  const openEdit = (ticket: Ticket) => {
    setEditingTicket(ticket);
    setFormData({
      customer_id: ticket.customer_id ? String(ticket.customer_id) : '',
      title: ticket.title,
      description: ticket.description,
      priority: ticket.priority,
      status: ticket.status,
    });
    setShowModal(true);
    axios.get(`/api/tickets/${ticket.id}`).then((r) => setComments(r.data.comments || [])).catch(() => setComments([]));
  };

  const setStatus = async (ticket: Ticket, status: Ticket['status']) => {
    setBusy(ticket.id);
    try {
      await axios.put(`/api/tickets/${ticket.id}`, { status });
      setTickets((list) => list.map((t) => (t.id === ticket.id ? { ...t, status } : t)));
    } finally {
      setBusy(null);
    }
  };

  const doDelete = async () => {
    if (!confirmDelete) return;
    setBusy(confirmDelete.id);
    try {
      await axios.delete(`/api/tickets/${confirmDelete.id}`);
      setTickets((list) => list.filter((t) => t.id !== confirmDelete.id));
      if (editingTicket?.id === confirmDelete.id) closeModal();
    } finally {
      setBusy(null);
      setConfirmDelete(null);
    }
  };

  const addComment = async () => {
    if (!editingTicket || !newComment.trim()) return;
    setSending(true);
    try {
      await axios.post(`/api/tickets/${editingTicket.id}/comments`, { comment: newComment.trim() });
      const r = await axios.get(`/api/tickets/${editingTicket.id}`);
      setComments(r.data.comments || []);
      setNewComment('');
    } finally {
      setSending(false);
    }
  };

  const counts = useMemo(() => ({
    active: tickets.filter((t) => !isDone(t.status)).length,
    done: tickets.filter((t) => isDone(t.status)).length,
  }), [tickets]);
  const shown = tickets.filter((t) => (tab === 'all' ? true : tab === 'done' ? isDone(t.status) : !isDone(t.status)));

  // Dans la liste des clients : les clients actifs, plus le client actuel du ticket s'il ne l'est plus
  const customerOptions = customers.filter((c) => c.is_active_client !== false || String(c.id) === formData.customer_id);

  if (loading) return <div className="text-center py-12">Chargement...</div>;

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-4 mb-8">
        <div>
          <h1 className="text-3xl font-bold text-gray-900 dark:text-gray-100">Tickets</h1>
          <p className="text-gray-600 dark:text-gray-400 mt-2">Gestion du support client</p>
        </div>
        <button onClick={() => { setFormData({ ...EMPTY }); setShowModal(true); }} className="btn btn-primary flex items-center gap-2">
          <Plus size={20} />
          Nouveau ticket
        </button>
      </div>

      <div className="inline-flex rounded-xl bg-gray-100 dark:bg-white/[0.05] p-1 text-sm mb-5">
        {([['active', `À traiter (${counts.active})`], ['done', `Traités (${counts.done})`], ['all', `Tous (${tickets.length})`]] as const).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={`px-3 py-1.5 rounded-lg transition ${tab === k ? 'bg-white dark:bg-white/10 shadow-sm font-semibold text-gray-900 dark:text-gray-100' : 'text-gray-500 dark:text-gray-400'}`}>
            {l}
          </button>
        ))}
      </div>

      <div className="space-y-4">
        {shown.map((ticket) => {
          const st = STATUS[ticket.status] || STATUS.open;
          const pr = PRIORITY[ticket.priority] || PRIORITY.medium;
          const done = isDone(ticket.status);
          return (
            <div key={ticket.id} className={`card cursor-pointer hover:shadow-lg transition ${done ? 'opacity-70 hover:opacity-100' : ''}`} onClick={() => openEdit(ticket)}>
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-3 mb-2 flex-wrap">
                    {st.icon}
                    <h3 className={`text-lg font-semibold text-gray-900 dark:text-gray-100 ${done ? 'line-through decoration-gray-400/60' : ''}`}>{ticket.title}</h3>
                    <span className={`px-2 py-0.5 rounded-md text-xs font-medium ${pr.cls}`}>{pr.label}</span>
                    <span className={`px-2 py-0.5 rounded-md text-xs font-medium ${st.chip}`}>{st.label}</span>
                  </div>
                  <p className="text-sm text-gray-600 dark:text-gray-400 mb-2 line-clamp-2">{ticket.description}</p>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-500 dark:text-gray-400">
                    {ticket.customer_name && <span>Client : {ticket.customer_name}</span>}
                    <span>Créé le {new Date(ticket.created_at).toLocaleDateString('fr-FR')}</span>
                    {done && ticket.resolved_at && <span>Traité le {new Date(ticket.resolved_at).toLocaleDateString('fr-FR')}</span>}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap" onClick={(e) => e.stopPropagation()}>
                  {isAdmin && !done && (
                    <button onClick={() => setStatus(ticket, 'resolved')} disabled={busy === ticket.id}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium bg-green-500/10 text-green-700 dark:text-green-400 hover:bg-green-500/20 transition">
                      {busy === ticket.id ? <Loader2 size={15} className="animate-spin" /> : <CheckCircle size={15} />} Marquer traité
                    </button>
                  )}
                  {isAdmin && done && (
                    <button onClick={() => setStatus(ticket, 'open')} disabled={busy === ticket.id}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium bg-gray-500/10 text-gray-700 dark:text-gray-300 hover:bg-gray-500/20 transition">
                      <RotateCcw size={15} /> Rouvrir
                    </button>
                  )}
                  <button onClick={() => openEdit(ticket)} className="p-2 rounded-lg text-blue-600 dark:text-blue-400 hover:bg-blue-500/10" title="Modifier / commentaires" aria-label="Modifier">
                    <Edit2 size={17} />
                  </button>
                  {isAdmin && (
                    <button onClick={() => setConfirmDelete(ticket)} className="p-2 rounded-lg text-red-500 hover:bg-red-500/10" title="Supprimer" aria-label="Supprimer">
                      <Trash2 size={17} />
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {shown.length === 0 && (
        <div className="card text-center py-12">
          <p className="text-gray-600 dark:text-gray-400">
            {tab === 'active' ? 'Aucun ticket à traiter 🎉' : tab === 'done' ? 'Aucun ticket traité' : 'Aucun ticket pour le moment'}
          </p>
        </div>
      )}

      {showModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4" onClick={closeModal}>
          <div className="bg-white dark:bg-surface-800 border border-gray-200 dark:border-white/10 rounded-2xl p-6 max-w-lg w-full max-h-[90vh] overflow-y-auto shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-5">
              <h2 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{editingTicket ? 'Modifier le ticket' : 'Nouveau ticket'}</h2>
              <button onClick={closeModal} className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100 dark:hover:bg-white/10" aria-label="Fermer"><X size={20} /></button>
            </div>
            <form onSubmit={handleSubmit} className="space-y-4">
              {isAdmin && (
                <div>
                  <label className="block text-sm font-medium mb-2">Client *</label>
                  <select value={formData.customer_id} onChange={(e) => setFormData({ ...formData, customer_id: e.target.value })} className="input" required>
                    <option value="">Sélectionner un client</option>
                    {customerOptions.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}{c.is_active_client === false ? ' (ancien client)' : ''}</option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label className="block text-sm font-medium mb-2">Titre *</label>
                <input type="text" value={formData.title} onChange={(e) => setFormData({ ...formData, title: e.target.value })} className="input" required />
              </div>
              <div>
                <label className="block text-sm font-medium mb-2">Description *</label>
                <textarea value={formData.description} onChange={(e) => setFormData({ ...formData, description: e.target.value })} className="input" rows={4} required />
              </div>
              <div className={`grid gap-4 ${isAdmin && editingTicket ? 'grid-cols-2' : 'grid-cols-1'}`}>
                <div>
                  <label className="block text-sm font-medium mb-2">Priorité</label>
                  <select value={formData.priority} onChange={(e) => setFormData({ ...formData, priority: e.target.value })} className="input">
                    {Object.entries(PRIORITY).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                  </select>
                </div>
                {isAdmin && editingTicket && (
                  <div>
                    <label className="block text-sm font-medium mb-2">Statut</label>
                    <select value={formData.status} onChange={(e) => setFormData({ ...formData, status: e.target.value })} className="input">
                      {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                    </select>
                  </div>
                )}
              </div>

              {error && <p className="text-sm text-red-500">{error}</p>}

              <div className="flex gap-3 pt-1">
                <button type="submit" className="btn btn-primary flex-1">{editingTicket ? 'Enregistrer' : 'Créer'}</button>
                <button type="button" onClick={closeModal} className="btn btn-secondary flex-1">Annuler</button>
              </div>
            </form>

            {editingTicket && (
              <div className="mt-6 pt-5 border-t border-gray-100 dark:border-white/[0.06]">
                <h3 className="text-sm font-semibold mb-3 flex items-center gap-2 text-gray-900 dark:text-gray-100"><MessageSquare size={16} /> Suivi ({comments.length})</h3>
                <div className="space-y-2 mb-3">
                  {comments.length === 0 && <p className="text-sm text-gray-500 dark:text-gray-400">Pas encore de note sur ce ticket.</p>}
                  {comments.map((c) => (
                    <div key={c.id} className="rounded-xl bg-gray-50 dark:bg-white/[0.04] px-3 py-2">
                      <p className="text-sm text-gray-800 dark:text-gray-200 whitespace-pre-wrap">{c.comment}</p>
                      <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-1">{c.user_name || '—'} · {new Date(c.created_at).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</p>
                    </div>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input value={newComment} onChange={(e) => setNewComment(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addComment(); } }}
                    className="input" placeholder="Ajouter une note (ex. : fait le 23/12, envoyé au client)" />
                  <button type="button" onClick={addComment} disabled={sending || !newComment.trim()} className="btn btn-secondary !px-3" aria-label="Ajouter la note">
                    {sending ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
                  </button>
                </div>
                {isAdmin && (
                  <button type="button" onClick={() => setConfirmDelete(editingTicket)} className="mt-5 inline-flex items-center gap-1.5 text-sm text-red-500 hover:text-red-600">
                    <Trash2 size={15} /> Supprimer ce ticket
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {confirmDelete && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-[60] p-4" onClick={() => setConfirmDelete(null)}>
          <div className="bg-white dark:bg-surface-800 border border-gray-200 dark:border-white/10 rounded-2xl p-6 max-w-sm w-full shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-bold text-gray-900 dark:text-gray-100 mb-2">Supprimer ce ticket ?</h3>
            <p className="text-sm text-gray-600 dark:text-gray-400 mb-5">« {confirmDelete.title} » et ses notes seront supprimés définitivement. Pour le garder dans l'historique, utilisez plutôt « Marquer traité ».</p>
            <div className="flex gap-3">
              <button onClick={doDelete} disabled={busy === confirmDelete.id} className="btn btn-danger flex-1">Supprimer</button>
              <button onClick={() => setConfirmDelete(null)} className="btn btn-secondary flex-1">Annuler</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
