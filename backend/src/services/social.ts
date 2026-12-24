import axios from 'axios';
import cron from 'node-cron';
import path from 'path';
import fs from 'fs';
import { pool } from '../database/connection';
import { sendTelegram, escapeHtml } from './telegram';

// ============================================================
//  Calendrier des réseaux sociaux
//  Tal propose → Ouriel valide (et ajoute le visuel) → publication automatique à l'heure prévue
//  sur Facebook / Instagram via l'API Meta. Rien n'est publié sans validation.
//  Plateformes sans API branchée (TikTok, LinkedIn) : rappel Telegram « à publier à la main ».
// ============================================================

export const SOCIAL_UPLOAD_DIR = path.resolve('uploads/social');
if (!fs.existsSync(SOCIAL_UPLOAD_DIR)) fs.mkdirSync(SOCIAL_UPLOAD_DIR, { recursive: true });

export const PLATFORMS = ['instagram', 'facebook', 'tiktok', 'linkedin'];

export async function migrateSocial() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS social_posts (
      id SERIAL PRIMARY KEY,
      customer_id INTEGER REFERENCES customers(id) ON DELETE CASCADE,
      agent_id INTEGER REFERENCES agents(id) ON DELETE SET NULL,
      platform VARCHAR(20) NOT NULL DEFAULT 'instagram',
      format VARCHAR(20) DEFAULT 'post',
      scheduled_at TIMESTAMPTZ,
      caption TEXT DEFAULT '',
      hashtags JSONB DEFAULT '[]'::jsonb,
      visual_brief TEXT,
      image_prompt TEXT,
      why TEXT,
      media JSONB DEFAULT '[]'::jsonb,
      status VARCHAR(20) DEFAULT 'proposed',
      error TEXT,
      external_id TEXT,
      permalink TEXT,
      published_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_social_posts_sched ON social_posts(status, scheduled_at)`);
  console.log('✅ Migration réseaux sociaux : calendrier prêt');
}

const V = () => process.env.META_API_VERSION || 'v23.0';
const G = (p: string) => `${process.env.META_GRAPH_BASE || 'https://graph.facebook.com'}/${V()}/${p}`;
export const publicBase = () => (process.env.PUBLIC_BASE_URL || process.env.FRONTEND_URL || 'https://software.weboost-il.com').replace(/\/$/, '');
export const publicMediaUrl = (file: string) => `${publicBase()}/api/public/social/${encodeURIComponent(file)}`;

const cf = (v: any) => (typeof v === 'string' ? (() => { try { return JSON.parse(v); } catch { return {}; } })() : v || {});

// Jeton de la page Facebook (obtenu avec le jeton Meta du serveur, qui doit avoir pages_manage_posts)
const pageTokens: Record<string, { token: string; ig?: string; name?: string; exp: number }> = {};
export async function pageInfo(pageId: string) {
  const cached = pageTokens[pageId];
  if (cached && cached.exp > Date.now()) return cached;
  const r = await axios.get(G(pageId), { params: { fields: 'name,access_token,instagram_business_account{id,username}', access_token: process.env.META_ACCESS_TOKEN }, timeout: 20000 });
  if (!r.data.access_token) throw new Error("Pas de jeton de page : le jeton Meta n'a pas la permission pages_manage_posts sur cette page");
  const info = { token: r.data.access_token, ig: r.data.instagram_business_account?.id, igUsername: r.data.instagram_business_account?.username, name: r.data.name, exp: Date.now() + 30 * 60000 };
  pageTokens[pageId] = info;
  return info as any;
}

// État de connexion d'un compte (page Facebook + Instagram professionnel)
export async function socialConnection(customer: any) {
  const f = cf(customer.custom_fields);
  if (!process.env.META_ACCESS_TOKEN) return { ok: false, reason: 'Jeton Meta absent sur le serveur' };
  if (!f.facebook_page_id) return { ok: false, reason: 'Page Facebook non renseignée' };
  try {
    const p: any = await pageInfo(String(f.facebook_page_id));
    return { ok: true, page: p.name, instagram: p.igUsername || null, canInstagram: !!p.ig };
  } catch (e: any) {
    return { ok: false, reason: e.response?.data?.error?.message || e.message };
  }
}

// Derniers posts Instagram (pour que Tal voie ce qui marche) — meilleure tentative, silencieuse
export async function recentInstagramStats(customer: any) {
  const f = cf(customer.custom_fields);
  if (!f.facebook_page_id || !process.env.META_ACCESS_TOKEN) return null;
  try {
    const p: any = await pageInfo(String(f.facebook_page_id));
    if (!p.ig) return null;
    const r = await axios.get(G(`${p.ig}/media`), { params: { fields: 'caption,media_type,like_count,comments_count,timestamp,permalink', limit: 12, access_token: p.token }, timeout: 20000 });
    return (r.data?.data || []).map((m: any) => ({ date: m.timestamp?.slice(0, 10), type: m.media_type, likes: m.like_count, commentaires: m.comments_count, debut: String(m.caption || '').slice(0, 80) }));
  } catch { return null; }
}

function fullCaption(post: any) {
  const tags: string[] = Array.isArray(post.hashtags) ? post.hashtags : [];
  const t = tags.map((h) => (h.startsWith('#') ? h : `#${h}`)).join(' ');
  return [post.caption || '', t].filter(Boolean).join('\n\n');
}

async function waitContainer(id: string, token: string) {
  for (let i = 0; i < 24; i++) {
    const r = await axios.get(G(id), { params: { fields: 'status_code', access_token: token }, timeout: 15000 });
    if (r.data.status_code === 'FINISHED') return;
    if (r.data.status_code === 'ERROR') throw new Error('Instagram a refusé le média (format ou taille)');
    await new Promise((res) => setTimeout(res, 5000));
  }
  throw new Error('Instagram met trop de temps à traiter la vidéo');
}

async function publishInstagram(post: any, page: any) {
  if (!page.ig) throw new Error("Aucun compte Instagram professionnel n'est relié à cette page Facebook");
  const media: { url: string; type: string }[] = (post.media || []).map((m: any) => ({ url: publicMediaUrl(m.file), type: m.type }));
  if (!media.length) throw new Error('Ajoute un visuel avant de publier sur Instagram');
  const caption = fullCaption(post);
  const tok = page.token;
  let creation: string;
  if (media.length > 1) {
    const children: string[] = [];
    for (const m of media.slice(0, 10)) {
      const c = await axios.post(G(`${page.ig}/media`), null, { params: { [m.type === 'video' ? 'video_url' : 'image_url']: m.url, media_type: m.type === 'video' ? 'VIDEO' : undefined, is_carousel_item: true, access_token: tok }, timeout: 60000 });
      if (m.type === 'video') await waitContainer(c.data.id, tok);
      children.push(c.data.id);
    }
    const c = await axios.post(G(`${page.ig}/media`), null, { params: { media_type: 'CAROUSEL', children: children.join(','), caption, access_token: tok }, timeout: 60000 });
    creation = c.data.id;
  } else if (media[0].type === 'video') {
    const c = await axios.post(G(`${page.ig}/media`), null, { params: { media_type: post.format === 'story' ? 'STORIES' : 'REELS', video_url: media[0].url, caption, access_token: tok }, timeout: 60000 });
    creation = c.data.id;
  } else {
    const c = await axios.post(G(`${page.ig}/media`), null, { params: { image_url: media[0].url, caption: post.format === 'story' ? undefined : caption, media_type: post.format === 'story' ? 'STORIES' : undefined, access_token: tok }, timeout: 60000 });
    creation = c.data.id;
  }
  await waitContainer(creation, tok);
  const pub = await axios.post(G(`${page.ig}/media_publish`), null, { params: { creation_id: creation, access_token: tok }, timeout: 60000 });
  const link = await axios.get(G(pub.data.id), { params: { fields: 'permalink', access_token: tok }, timeout: 15000 }).catch(() => null);
  return { id: pub.data.id, permalink: link?.data?.permalink || null };
}

async function publishFacebook(post: any, pageId: string, page: any) {
  const caption = fullCaption(post);
  const media: any[] = post.media || [];
  const tok = page.token;
  let r;
  if (media.length === 1 && media[0].type === 'video') {
    r = await axios.post(G(`${pageId}/videos`), null, { params: { file_url: publicMediaUrl(media[0].file), description: caption, access_token: tok }, timeout: 120000 });
  } else if (media.length === 1) {
    r = await axios.post(G(`${pageId}/photos`), null, { params: { url: publicMediaUrl(media[0].file), caption, access_token: tok }, timeout: 60000 });
  } else if (media.length > 1) {
    const ids: string[] = [];
    for (const m of media.filter((x) => x.type !== 'video').slice(0, 10)) {
      const ph = await axios.post(G(`${pageId}/photos`), null, { params: { url: publicMediaUrl(m.file), published: false, access_token: tok }, timeout: 60000 });
      ids.push(ph.data.id);
    }
    r = await axios.post(G(`${pageId}/feed`), null, { params: { message: caption, attached_media: JSON.stringify(ids.map((id) => ({ media_fbid: id }))), access_token: tok }, timeout: 60000 });
  } else {
    r = await axios.post(G(`${pageId}/feed`), null, { params: { message: caption, access_token: tok }, timeout: 60000 });
  }
  const id = r.data.post_id || r.data.id;
  return { id, permalink: id ? `https://www.facebook.com/${id}` : null };
}

export async function publishPost(postId: number) {
  const post = (await pool.query(`SELECT sp.*, c.name AS customer_name, c.custom_fields FROM social_posts sp JOIN customers c ON c.id = sp.customer_id WHERE sp.id = $1`, [postId])).rows[0];
  if (!post) throw new Error('Publication introuvable');
  if (post.status === 'published') return post;
  const f = cf(post.custom_fields);
  try {
    if (!['instagram', 'facebook'].includes(post.platform) || !f.facebook_page_id || !process.env.META_ACCESS_TOKEN) {
      // pas de publication automatique possible : rappel à publier à la main
      await pool.query(`UPDATE social_posts SET status = 'manual', updated_at = NOW() WHERE id = $1`, [post.id]);
      await sendTelegram(`📣 <b>À publier maintenant</b> — ${escapeHtml(post.customer_name)} · ${escapeHtml(post.platform)}\n\n${escapeHtml(fullCaption(post)).slice(0, 3000)}\n\n👉 ${publicBase()}/social`);
      return { ...post, status: 'manual' };
    }
    const page = await pageInfo(String(f.facebook_page_id));
    const res = post.platform === 'instagram' ? await publishInstagram(post, page) : await publishFacebook(post, String(f.facebook_page_id), page);
    const u = await pool.query(
      `UPDATE social_posts SET status = 'published', external_id = $1, permalink = $2, published_at = NOW(), error = NULL, updated_at = NOW() WHERE id = $3 RETURNING *`,
      [res.id, res.permalink, post.id]
    );
    await sendTelegram(`✅ Publié sur ${escapeHtml(post.platform)} — <b>${escapeHtml(post.customer_name)}</b>${res.permalink ? `\n${res.permalink}` : ''}`);
    return u.rows[0];
  } catch (e: any) {
    const msg = e.response?.data?.error?.error_user_msg || e.response?.data?.error?.message || e.message;
    await pool.query(`UPDATE social_posts SET status = 'failed', error = $1, updated_at = NOW() WHERE id = $2`, [String(msg).slice(0, 1000), post.id]);
    await sendTelegram(`⚠️ Publication échouée — <b>${escapeHtml(post.customer_name)}</b> · ${escapeHtml(post.platform)}\n${escapeHtml(String(msg))}\n👉 ${publicBase()}/social`);
    throw new Error(msg);
  }
}

let publishing = false;
export async function publishDuePosts() {
  if (publishing) return;
  publishing = true;
  try {
    const due = await pool.query(`SELECT id FROM social_posts WHERE status = 'approved' AND scheduled_at <= NOW() ORDER BY scheduled_at LIMIT 10`);
    for (const p of due.rows) await publishPost(p.id).catch((e) => console.warn('Publication', p.id, e.message));
  } finally {
    publishing = false;
  }
}

export function scheduleSocialPublisher() {
  cron.schedule('*/5 * * * *', () => { publishDuePosts().catch((e) => console.error('Publisher:', e)); });
  console.log('📣 Publication des réseaux sociaux : vérification toutes les 5 min');
}

// « AAAA-MM-JJ HH:MM » heure d'Israël → date exacte, quel que soit le fuseau du serveur
export function israelTime(str: string): Date | null {
  const m = String(str || '').match(/(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})/);
  if (!m) return null;
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Jerusalem', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(new Date(guess)).map((p) => [p.type, p.value]));
  const asIsrael = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
  return new Date(guess - (asIsrael - guess));
}

// Enregistre les publications proposées par Tal (sans doublon)
export async function insertProposedPosts(agentId: number, posts: any[]) {
  let n = 0;
  for (const p of posts.slice(0, 16)) {
    if (!p?.caption || !p?.account) continue;
    const c = (await pool.query(`SELECT id FROM customers WHERE LOWER(name) = LOWER($1) LIMIT 1`, [String(p.account).trim()])).rows[0]
      || (await pool.query(`SELECT id FROM customers WHERE name ILIKE $1 LIMIT 1`, [`%${String(p.account).trim()}%`])).rows[0];
    if (!c) continue;
    const scheduled = israelTime(String(p.date || ''));
    const dup = await pool.query(
      `SELECT 1 FROM social_posts WHERE customer_id = $1 AND status <> 'rejected' AND (LEFT(caption, 60) = LEFT($2, 60) OR (scheduled_at IS NOT NULL AND $3::timestamptz IS NOT NULL AND ABS(EXTRACT(EPOCH FROM scheduled_at - $3::timestamptz)) < 3600 AND platform = $4))`,
      [c.id, String(p.caption), scheduled, PLATFORMS.includes(p.platform) ? p.platform : 'instagram']
    );
    if (dup.rowCount) continue;
    await pool.query(
      `INSERT INTO social_posts (customer_id, agent_id, platform, format, scheduled_at, caption, hashtags, visual_brief, image_prompt, why)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [c.id, agentId, PLATFORMS.includes(p.platform) ? p.platform : 'instagram', ['post', 'carrousel', 'story', 'reel'].includes(p.format) ? p.format : 'post',
        scheduled, String(p.caption).slice(0, 5000), JSON.stringify(Array.isArray(p.hashtags) ? p.hashtags.slice(0, 30) : []),
        p.visual_brief ? String(p.visual_brief).slice(0, 2000) : null, p.image_prompt ? String(p.image_prompt).slice(0, 2000) : null, p.why ? String(p.why).slice(0, 500) : null]
    );
    n++;
  }
  return n;
}
