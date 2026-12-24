import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from '../utils/api';
import {
  CalendarDays, Loader2, Plus, Check, X, Send, Trash2, ImagePlus, Instagram, Facebook, Linkedin, Music2, Sparkles, Copy,
  ExternalLink, AlertTriangle, Link2, ChevronDown, Wand2, CheckCircle2, Clock,
} from 'lucide-react';

interface Media { file: string; type: 'image' | 'video'; name?: string; url: string }
interface Post {
  id: number;
  customer_id: number;
  customer_name: string;
  agent_name?: string | null;
  platform: 'instagram' | 'facebook' | 'tiktok' | 'linkedin';
  format: 'post' | 'carrousel' | 'story' | 'reel';
  scheduled_at: string | null;
  caption: string;
  hashtags: string[];
  visual_brief?: string | null;
  image_prompt?: string | null;
  why?: string | null;
  media: Media[];
  status: 'proposed' | 'approved' | 'published' | 'failed' | 'manual' | 'rejected';
  error?: string | null;
  permalink?: string | null;
}
interface Account { id: number; name: string; account_type: string; facebook_page_id: string | null }

const PLATFORM = {
  instagram: { label: 'Instagram', icon: Instagram, color: '#e1306c' },
  facebook: { label: 'Facebook', icon: Facebook, color: '#1877f2' },
  tiktok: { label: 'TikTok', icon: Music2, color: '#111827' },
  linkedin: { label: 'LinkedIn', icon: Linkedin, color: '#0a66c2' },
} as const;
const STATUS: Record<Post['status'], { label: string; cls: string }> = {
  proposed: { label: 'À valider', cls: 'bg-amber-400/15 text-amber-700 dark:text-amber-300' },
  approved: { label: 'Programmée', cls: 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300' },
  published: { label: 'Publiée', cls: 'bg-green-500/15 text-green-700 dark:text-green-400' },
  failed: { label: 'Échec', cls: 'bg-red-500/15 text-red-600 dark:text-red-400' },
  manual: { label: 'À publier à la main', cls: 'bg-violet-500/15 text-violet-700 dark:text-violet-300' },
  rejected: { label: 'Refusée', cls: 'bg-gray-500/15 text-gray-500' },
};
const card = 'rounded-3xl border border-gray-200 dark:border-white/[0.06] bg-white dark:bg-surface-800/70';

const toLocalInput = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
const dayKey = (iso: string | null) => (iso ? toLocalInput(iso).slice(0, 10) : 'none');
const dayLabel = (k: string) => {
  if (k === 'none') return 'Sans date';
  const d = new Date(`${k}T12:00:00`);
  const today = new Date(); today.setHours(12, 0, 0, 0);
  const diff = Math.round((d.getTime() - today.getTime()) / 86400000);
  const base = d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  return diff === 0 ? `Aujourd'hui · ${base}` : diff === 1 ? `Demain · ${base}` : base.charAt(0).toUpperCase() + base.slice(1);
};

function PostCard({ post, onChange, onRemove }: { post: Post; onChange: (p: Post) => void; onRemove: (id: number) => void }) {
  const [caption, setCaption] = useState(post.caption);
  const [tags, setTags] = useState((post.hashtags || []).join(' '));
  const [when, setWhen] = useState(toLocalInput(post.scheduled_at));
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [showBrief, setShowBrief] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const locked = post.status === 'published';
  const dirty = caption !== post.caption || tags !== (post.hashtags || []).join(' ') || when !== toLocalInput(post.scheduled_at);
  const P = PLATFORM[post.platform] || PLATFORM.instagram;

  useEffect(() => { setCaption(post.caption); setTags((post.hashtags || []).join(' ')); setWhen(toLocalInput(post.scheduled_at)); }, [post.id, post.caption, post.scheduled_at]);

  const call = async (k: string, f: () => Promise<any>) => {
    setBusy(k); setError('');
    try { const r = await f(); if (r?.data?.post) onChange(r.data.post); }
    catch (e: any) { setError(e.response?.data?.error || 'Erreur'); }
    finally { setBusy(''); }
  };
  const fields = () => ({ caption, hashtags: tags.split(/[\s,]+/).filter(Boolean), scheduled_at: when ? new Date(when).toISOString() : null });
  const save = () => call('save', () => axios.put(`/api/social/posts/${post.id}`, fields()));
  const approve = () => call('approve', () => axios.put(`/api/social/posts/${post.id}`, { ...fields(), status: 'approved' }));
  const reject = () => call('reject', async () => { const r = await axios.put(`/api/social/posts/${post.id}`, { status: 'rejected' }); onRemove(post.id); return r; });
  const backToDraft = () => call('draft', () => axios.put(`/api/social/posts/${post.id}`, { status: 'proposed' }));
  const publishNow = () => call('publish', () => axios.post(`/api/social/posts/${post.id}/publish`));
  const markDone = () => call('done', () => axios.post(`/api/social/posts/${post.id}/done`, {}));
  const remove = () => call('delete', async () => { await axios.delete(`/api/social/posts/${post.id}`); onRemove(post.id); });
  const upload = (files: FileList | null) => {
    if (!files?.length) return;
    const fd = new FormData();
    Array.from(files).forEach((f) => fd.append('files', f));
    call('upload', () => axios.post(`/api/social/posts/${post.id}/media`, fd, { timeout: 600000 }));
  };
  const removeMedia = (m: Media) => call('media', () => axios.delete(`/api/social/posts/${post.id}/media/${encodeURIComponent(m.file)}`));

  return (
    <article className={`${card} p-4 sm:p-5`}>
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <span className="inline-flex items-center gap-1.5 text-xs font-bold rounded-full px-2.5 py-1 text-white" style={{ background: P.color }}><P.icon size={13} /> {P.label}</span>
        <span className="text-xs font-semibold rounded-full px-2.5 py-1 bg-gray-100 dark:bg-white/[0.06] text-gray-600 dark:text-gray-300 capitalize">{post.format}</span>
        <span className="text-sm font-semibold text-gray-900 dark:text-gray-100">{post.customer_name}</span>
        <span className={`ml-auto text-xs font-bold rounded-full px-2.5 py-1 ${STATUS[post.status].cls}`}>{STATUS[post.status].label}</span>
      </div>

      <div className="grid gap-4 md:grid-cols-[180px_minmax(0,1fr)]">
        {/* visuels */}
        <div>
          <div className="grid grid-cols-2 gap-1.5">
            {post.media.map((m) => (
              <div key={m.file} className="relative group aspect-square rounded-xl overflow-hidden bg-gray-100 dark:bg-black/30">
                {m.type === 'video' ? <video src={m.url} className="w-full h-full object-cover" muted /> : <img src={m.url} alt="" className="w-full h-full object-cover" />}
                {!locked && <button onClick={() => removeMedia(m)} aria-label="Retirer" className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/60 text-white opacity-0 group-hover:opacity-100 flex items-center justify-center"><X size={13} /></button>}
              </div>
            ))}
            {!locked && (
              <button onClick={() => file.current?.click()} disabled={busy === 'upload'}
                className={`aspect-square rounded-xl border-2 border-dashed border-gray-300 dark:border-white/15 text-gray-500 hover:border-primary-400 hover:text-primary-500 flex flex-col items-center justify-center gap-1 text-[11px] font-semibold ${post.media.length ? '' : 'col-span-2 aspect-[4/3]'}`}>
                {busy === 'upload' ? <Loader2 size={18} className="animate-spin" /> : <ImagePlus size={18} />}
                {post.media.length ? 'Ajouter' : 'Ajouter le visuel'}
              </button>
            )}
          </div>
          <input ref={file} type="file" multiple accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime" className="hidden" onChange={(e) => { upload(e.target.files); e.target.value = ''; }} />
          {(post.visual_brief || post.image_prompt) && (
            <button onClick={() => setShowBrief(!showBrief)} className="mt-2 text-xs font-semibold text-violet-600 dark:text-violet-300 flex items-center gap-1">
              <Sparkles size={12} /> Brief visuel <ChevronDown size={12} className={showBrief ? 'rotate-180' : ''} />
            </button>
          )}
        </div>

        {/* texte */}
        <div className="space-y-2.5 min-w-0">
          {showBrief && (
            <div className="rounded-xl bg-violet-500/[0.07] p-3 text-xs text-gray-700 dark:text-gray-300 space-y-1.5">
              {post.visual_brief && <p dir="auto"><b>À montrer :</b> {post.visual_brief}</p>}
              {post.image_prompt && (
                <p className="flex gap-2"><span className="flex-1"><b>Prompt :</b> {post.image_prompt}</span>
                  <button onClick={() => { navigator.clipboard.writeText(post.image_prompt!); setCopied(true); setTimeout(() => setCopied(false), 1500); }} aria-label="Copier le prompt" className="text-gray-400 hover:text-primary-500 shrink-0">{copied ? <Check size={13} /> : <Copy size={13} />}</button>
                </p>
              )}
            </div>
          )}
          <textarea value={caption} onChange={(e) => setCaption(e.target.value)} disabled={locked} rows={5} dir="auto" className="input text-sm leading-relaxed" aria-label="Texte de la publication" />
          <input value={tags} onChange={(e) => setTags(e.target.value)} disabled={locked} dir="auto" className="input !py-2 text-sm text-primary-700 dark:text-primary-300" placeholder="#hashtags" aria-label="Hashtags" />
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-xs text-gray-500"><Clock size={14} />
              <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} disabled={locked} className="input !py-1.5 !w-auto text-sm" aria-label="Date et heure de publication" />
            </label>
            {post.why && <span className="text-xs text-gray-500 flex items-center gap-1" dir="auto"><Wand2 size={12} className="text-rose-400" /> {post.why}</span>}
          </div>
          {post.error && post.status === 'failed' && <p className="text-xs text-red-500 flex items-start gap-1"><AlertTriangle size={13} className="mt-0.5 shrink-0" /> {post.error}</p>}
          {error && <p className="text-xs text-red-500">{error}</p>}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            {(post.status === 'proposed' || post.status === 'failed') && (
              <>
                <button onClick={approve} disabled={!!busy} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-sm font-bold bg-green-500/15 text-green-700 dark:text-green-400 hover:bg-green-500/25">
                  {busy === 'approve' ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />} Valider et programmer
                </button>
                <button onClick={reject} disabled={!!busy} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm font-semibold bg-red-500/10 text-red-600 dark:text-red-300 hover:bg-red-500/20"><X size={15} /> Refuser</button>
              </>
            )}
            {['approved', 'failed', 'manual'].includes(post.status) && (
              <button onClick={publishNow} disabled={!!busy} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm font-semibold border border-gray-200 dark:border-white/10 text-gray-700 dark:text-gray-200">
                {busy === 'publish' ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />} Publier maintenant
              </button>
            )}
            {post.status === 'approved' && <button onClick={backToDraft} disabled={!!busy} className="text-sm text-gray-500 hover:underline">Repasser en brouillon</button>}
            {post.status === 'manual' && <button onClick={markDone} disabled={!!busy} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm font-semibold bg-violet-500/10 text-violet-700 dark:text-violet-300"><CheckCircle2 size={15} /> C'est publié</button>}
            {post.permalink && <a href={post.permalink} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-primary-600 dark:text-primary-400 hover:underline"><ExternalLink size={14} /> Voir la publication</a>}
            {dirty && !locked && <button onClick={save} disabled={!!busy} className="text-sm font-semibold text-primary-600 dark:text-primary-400 hover:underline">{busy === 'save' ? 'Enregistrement…' : 'Enregistrer les modifications'}</button>}
            {!locked && <button onClick={remove} disabled={!!busy} className="ml-auto p-2 rounded-lg text-gray-400 hover:text-red-500 hover:bg-red-500/10" aria-label="Supprimer"><Trash2 size={16} /></button>}
          </div>
        </div>
      </div>
    </article>
  );
}

function Connections({ accounts, onSaved, metaToken }: { accounts: Account[]; onSaved: () => void; metaToken: boolean }) {
  const [vals, setVals] = useState<Record<number, string>>({});
  const [state, setState] = useState<Record<number, any>>({});
  useEffect(() => { setVals(Object.fromEntries(accounts.map((a) => [a.id, a.facebook_page_id || '']))); }, [accounts]);
  const check = async (id: number, save: boolean) => {
    setState((s) => ({ ...s, [id]: { loading: true } }));
    const r = save ? await axios.put(`/api/social/accounts/${id}`, { facebook_page_id: vals[id] }) : await axios.get(`/api/social/accounts/${id}/connection`);
    setState((s) => ({ ...s, [id]: r.data }));
    if (save) onSaved();
  };
  return (
    <details className={`${card} p-4 sm:p-5 mb-6 group`}>
      <summary className="cursor-pointer list-none flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-gray-100">
        <Link2 size={16} className="text-primary-500" /> Connexion des comptes Facebook / Instagram
        <ChevronDown size={16} className="ml-auto text-gray-400 group-open:rotate-180 transition" />
      </summary>
      <p className="text-xs text-gray-500 mt-3 mb-4">
        Pour publier automatiquement, indique l'identifiant de la page Facebook de chaque compte (Paramètres de la page → À propos → ID de la page). Le compte Instagram professionnel relié à la page est détecté tout seul.
        {!metaToken && <b className="text-amber-600 dark:text-amber-300"> Le jeton Meta n'est pas encore sur le serveur.</b>}
        {' '}Sans connexion, la publication validée t'arrive sur Telegram au bon moment, prête à poster à la main.
      </p>
      <div className="space-y-2">
        {accounts.map((a) => {
          const st = state[a.id];
          return (
            <div key={a.id} className="flex flex-wrap items-center gap-2">
              <span className="w-44 text-sm font-medium text-gray-800 dark:text-gray-200 truncate">{a.name}{a.account_type === 'internal' ? ' · à moi' : ''}</span>
              <input value={vals[a.id] || ''} onChange={(e) => setVals({ ...vals, [a.id]: e.target.value })} placeholder="ID de la page Facebook" inputMode="numeric" className="input !py-1.5 !w-56 text-sm" />
              <button onClick={() => check(a.id, true)} className="btn btn-secondary !py-1.5 !px-3 text-sm">Enregistrer</button>
              {a.facebook_page_id && !st && <button onClick={() => check(a.id, false)} className="text-xs text-primary-600 dark:text-primary-400 hover:underline">Tester</button>}
              {st?.loading && <Loader2 size={14} className="animate-spin text-gray-400" />}
              {st && !st.loading && (st.ok
                ? <span className="text-xs text-green-600 dark:text-green-400 flex items-center gap-1"><Check size={13} /> {st.page}{st.instagram ? ` · Instagram @${st.instagram}` : ' · pas d’Instagram relié'}</span>
                : <span className="text-xs text-red-500">{st.reason}</span>)}
            </div>
          );
        })}
      </div>
    </details>
  );
}

export default function Social() {
  const [posts, setPosts] = useState<Post[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [metaToken, setMetaToken] = useState(false);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'todo' | 'scheduled' | 'published' | 'all'>('todo');
  const [account, setAccount] = useState('');
  const [tal, setTal] = useState<{ id: number; running: boolean } | null>(null);
  const [creating, setCreating] = useState(false);

  const load = async () => {
    const r = await axios.get('/api/social/posts', { params: { from: new Date(Date.now() - 30 * 86400000).toISOString(), to: new Date(Date.now() + 60 * 86400000).toISOString() } });
    setPosts(r.data.posts); setAccounts(r.data.accounts); setMetaToken(r.data.metaToken);
    setLoading(false);
  };
  useEffect(() => {
    load();
    axios.get('/api/agents').then((r) => { const t = r.data.agents.find((a: any) => a.type === 'social'); if (t) setTal({ id: t.id, running: false }); }).catch(() => {});
  }, []);

  const askTal = async () => {
    if (!tal) return;
    setTal({ ...tal, running: true });
    const before = posts.length;
    try {
      const r = await axios.post(`/api/agents/${tal.id}/run`);
      if (r.status === 202) {
        for (let i = 0; i < 40; i++) {
          await new Promise((res) => setTimeout(res, 6000));
          const p = await axios.get('/api/social/posts');
          if (p.data.posts.length !== before) break;
        }
      }
    } finally {
      await load();
      setTal((t) => (t ? { ...t, running: false } : t));
    }
  };

  const createPost = async () => {
    if (!accounts.length) return;
    setCreating(true);
    try {
      const r = await axios.post('/api/social/posts', { customer_id: Number(account) || accounts[0].id, platform: 'instagram', caption: '' });
      const name = accounts.find((a) => a.id === r.data.post.customer_id)?.name || '';
      setPosts((ps) => [{ ...r.data.post, customer_name: name }, ...ps]);
      setTab('todo');
    } finally { setCreating(false); }
  };

  const counts = useMemo(() => ({
    todo: posts.filter((p) => ['proposed', 'failed', 'manual'].includes(p.status)).length,
    scheduled: posts.filter((p) => p.status === 'approved').length,
    published: posts.filter((p) => p.status === 'published').length,
  }), [posts]);
  const shown = posts
    .filter((p) => !account || String(p.customer_id) === account)
    .filter((p) => tab === 'all' ? true : tab === 'todo' ? ['proposed', 'failed', 'manual'].includes(p.status) : tab === 'scheduled' ? p.status === 'approved' : p.status === 'published');
  const groups = useMemo(() => {
    const m = new Map<string, Post[]>();
    for (const p of [...shown].sort((a, b) => (a.scheduled_at || '').localeCompare(b.scheduled_at || ''))) {
      const k = dayKey(p.scheduled_at);
      m.set(k, [...(m.get(k) || []), p]);
    }
    return Array.from(m.entries()).sort(([a], [b]) => (a === 'none' ? -1 : b === 'none' ? 1 : tab === 'published' ? b.localeCompare(a) : a.localeCompare(b)));
  }, [shown, tab]);

  const onChange = (p: Post) => setPosts((ps) => ps.map((x) => (x.id === p.id ? { ...x, ...p, customer_name: x.customer_name } : x)));
  const onRemove = (id: number) => setPosts((ps) => ps.filter((x) => x.id !== id));

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
        <div>
          <h1 className="text-3xl font-bold text-gray-900 dark:text-gray-100 flex items-center gap-3"><CalendarDays className="text-rose-500" size={28} /> Réseaux sociaux</h1>
          <p className="text-gray-600 dark:text-gray-400 mt-2">Tal propose, tu valides et tu ajoutes le visuel : la publication part toute seule à l'heure prévue.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={createPost} disabled={creating || !accounts.length} className="btn btn-secondary flex items-center gap-2"><Plus size={18} /> Nouvelle publication</button>
          {tal && (
            <button onClick={askTal} disabled={tal.running} className="btn btn-primary flex items-center gap-2">
              {tal.running ? <Loader2 size={18} className="animate-spin" /> : <Sparkles size={18} />}
              {tal.running ? 'Tal cherche les tendances…' : 'Demander des idées à Tal'}
            </button>
          )}
        </div>
      </div>

      <Connections accounts={accounts} onSaved={load} metaToken={metaToken} />

      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div className="inline-flex rounded-xl bg-gray-100 dark:bg-white/[0.05] p-1 text-sm">
          {([['todo', `À valider (${counts.todo})`], ['scheduled', `Programmées (${counts.scheduled})`], ['published', `Publiées (${counts.published})`], ['all', 'Tout']] as const).map(([k, l]) => (
            <button key={k} onClick={() => setTab(k)} className={`px-3 py-1.5 rounded-lg transition ${tab === k ? 'bg-white dark:bg-white/10 shadow-sm font-semibold text-gray-900 dark:text-gray-100' : 'text-gray-500 dark:text-gray-400'}`}>{l}</button>
          ))}
        </div>
        <select value={account} onChange={(e) => setAccount(e.target.value)} className="input !py-2 !w-auto text-sm" aria-label="Filtrer par compte">
          <option value="">Tous les comptes</option>
          {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-gray-500"><Loader2 className="animate-spin" size={18} /> Chargement…</div>
      ) : groups.length === 0 ? (
        <div className={`${card} p-10 text-center`}>
          <CalendarDays className="mx-auto text-rose-400 mb-3" size={36} />
          <p className="font-semibold text-gray-900 dark:text-gray-100">{tab === 'todo' ? 'Rien à valider' : 'Aucune publication ici'}</p>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">Tal remplit le calendrier chaque matin pour les comptes qui ont le service « Réseaux sociaux » et pour tes projets. <Link to={tal ? `/agents/${tal.id}` : '/agents'} className="underline">Voir Tal</Link></p>
        </div>
      ) : (
        <div className="space-y-8">
          {groups.map(([k, list]) => (
            <section key={k}>
              <h2 className="text-sm font-bold text-gray-500 dark:text-gray-400 mb-3 sticky top-0 z-[1] py-1 bg-gray-50/90 dark:bg-surface-900/90 backdrop-blur">{dayLabel(k)} <span className="font-medium">· {list.length}</span></h2>
              <div className="space-y-4">
                {list.map((p) => <PostCard key={p.id} post={p} onChange={onChange} onRemove={onRemove} />)}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
