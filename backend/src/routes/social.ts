import express from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { pool } from '../database/connection';
import { authenticate, requireAdmin } from '../middleware/auth';
import { SOCIAL_UPLOAD_DIR, PLATFORMS, publishPost, socialConnection, publicMediaUrl } from '../services/social';

const router = express.Router();
router.use(authenticate, requireAdmin);

const ALLOWED = /^(image\/(jpeg|png|webp)|video\/(mp4|quicktime))$/;
const upload = multer({
  storage: multer.diskStorage({
    destination: SOCIAL_UPLOAD_DIR,
    filename: (_req, file, cb) => cb(null, `${crypto.randomBytes(16).toString('hex')}${path.extname(file.originalname).toLowerCase().replace(/[^.a-z0-9]/g, '') || '.jpg'}`),
  }),
  limits: { fileSize: 200 * 1024 * 1024, files: 10 },
  fileFilter: (_req, file, cb) => cb(null, ALLOWED.test(file.mimetype)),
});

const withUrls = (p: any) => ({ ...p, media: (p.media || []).map((m: any) => ({ ...m, url: publicMediaUrl(m.file) })) });

// Calendrier : publications entre deux dates (par défaut -7 j / +30 j)
router.get('/posts', async (req, res) => {
  try {
    const from = String(req.query.from || '') || new Date(Date.now() - 7 * 86400000).toISOString();
    const to = String(req.query.to || '') || new Date(Date.now() + 30 * 86400000).toISOString();
    const r = await pool.query(
      `SELECT sp.*, c.name AS customer_name, a.name AS agent_name
       FROM social_posts sp JOIN customers c ON c.id = sp.customer_id LEFT JOIN agents a ON a.id = sp.agent_id
       WHERE sp.status <> 'rejected' AND (sp.scheduled_at IS NULL OR sp.scheduled_at BETWEEN $1 AND $2)
       ORDER BY sp.scheduled_at NULLS FIRST, sp.id`, [from, to]);
    const accounts = await pool.query(
      `SELECT id, name, COALESCE(account_type, 'client') AS account_type, custom_fields->>'facebook_page_id' AS facebook_page_id
       FROM customers WHERE COALESCE(is_active_client, true) ORDER BY name`);
    res.json({ posts: r.rows.map(withUrls), accounts: accounts.rows, metaToken: !!process.env.META_ACCESS_TOKEN });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// Nouvelle publication à la main
router.post('/posts', async (req, res) => {
  try {
    const { customer_id, platform = 'instagram', format = 'post', scheduled_at, caption = '', hashtags = [] } = req.body || {};
    if (!customer_id) return res.status(400).json({ error: 'Choisis un compte' });
    const r = await pool.query(
      `INSERT INTO social_posts (customer_id, platform, format, scheduled_at, caption, hashtags, status) VALUES ($1,$2,$3,$4,$5,$6,'proposed') RETURNING *`,
      [customer_id, PLATFORMS.includes(platform) ? platform : 'instagram', format, scheduled_at || null, String(caption), JSON.stringify(Array.isArray(hashtags) ? hashtags : [])]);
    res.json({ post: withUrls(r.rows[0]) });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// Modifier (texte, date, plateforme…) ou changer le statut : approve / reject / back to proposed
router.put('/posts/:id', async (req, res) => {
  try {
    const cur = (await pool.query(`SELECT * FROM social_posts WHERE id = $1`, [req.params.id])).rows[0];
    if (!cur) return res.status(404).json({ error: 'Publication introuvable' });
    if (cur.status === 'published') return res.status(400).json({ error: 'Déjà publiée' });
    const b = req.body || {};
    const sets: string[] = []; const vals: any[] = [];
    const set = (col: string, v: any) => { vals.push(v); sets.push(`${col} = $${vals.length}`); };
    if (b.caption !== undefined) set('caption', String(b.caption).slice(0, 5000));
    if (b.hashtags !== undefined) set('hashtags', JSON.stringify(Array.isArray(b.hashtags) ? b.hashtags.slice(0, 30) : String(b.hashtags).split(/[\s,]+/).filter(Boolean)));
    if (b.scheduled_at !== undefined) set('scheduled_at', b.scheduled_at || null);
    if (b.platform !== undefined && PLATFORMS.includes(b.platform)) set('platform', b.platform);
    if (b.format !== undefined && ['post', 'carrousel', 'story', 'reel'].includes(b.format)) set('format', b.format);
    if (b.status !== undefined) {
      if (!['proposed', 'approved', 'rejected'].includes(b.status)) return res.status(400).json({ error: 'Statut invalide' });
      const nextPlatform = b.platform || cur.platform;
      const media = cur.media || [];
      if (b.status === 'approved') {
        if (!(b.scheduled_at ?? cur.scheduled_at)) return res.status(400).json({ error: "Choisis une date et une heure avant de valider" });
        if (nextPlatform === 'instagram' && !media.length) return res.status(400).json({ error: 'Instagram demande un visuel : ajoute une image ou une vidéo avant de valider' });
      }
      set('status', b.status);
      set('error', null);
    }
    if (!sets.length) return res.json({ post: withUrls(cur) });
    vals.push(cur.id);
    const r = await pool.query(`UPDATE social_posts SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $${vals.length} RETURNING *`, vals);
    res.json({ post: withUrls(r.rows[0]) });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.delete('/posts/:id', async (req, res) => {
  const r = await pool.query(`DELETE FROM social_posts WHERE id = $1 AND status <> 'published' RETURNING media`, [req.params.id]);
  for (const m of r.rows[0]?.media || []) fs.promises.unlink(path.join(SOCIAL_UPLOAD_DIR, path.basename(m.file))).catch(() => {});
  res.json({ ok: !!r.rowCount });
});

// Ajouter des visuels (images ou vidéos)
router.post('/posts/:id/media', upload.array('files', 10), async (req: any, res) => {
  try {
    const files = (req.files || []) as Express.Multer.File[];
    if (!files.length) return res.status(400).json({ error: 'Formats acceptés : JPG, PNG, WebP, MP4, MOV' });
    const add = files.map((f) => ({ file: f.filename, type: f.mimetype.startsWith('video') ? 'video' : 'image', name: f.originalname.slice(0, 120) }));
    const r = await pool.query(`UPDATE social_posts SET media = COALESCE(media, '[]'::jsonb) || $1::jsonb, updated_at = NOW() WHERE id = $2 RETURNING *`, [JSON.stringify(add), req.params.id]);
    res.json({ post: withUrls(r.rows[0]) });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.delete('/posts/:id/media/:file', async (req, res) => {
  const file = path.basename(req.params.file);
  const cur = (await pool.query(`SELECT media FROM social_posts WHERE id = $1`, [req.params.id])).rows[0];
  if (!cur) return res.status(404).json({ error: 'Publication introuvable' });
  const media = (cur.media || []).filter((m: any) => m.file !== file);
  const r = await pool.query(`UPDATE social_posts SET media = $1, updated_at = NOW() WHERE id = $2 RETURNING *`, [JSON.stringify(media), req.params.id]);
  fs.promises.unlink(path.join(SOCIAL_UPLOAD_DIR, file)).catch(() => {});
  res.json({ post: withUrls(r.rows[0]) });
});

// Publier tout de suite (après validation)
router.post('/posts/:id/publish', async (req, res) => {
  try {
    const cur = (await pool.query(`SELECT status FROM social_posts WHERE id = $1`, [req.params.id])).rows[0];
    if (!cur) return res.status(404).json({ error: 'Publication introuvable' });
    if (!['approved', 'failed', 'manual'].includes(cur.status)) return res.status(400).json({ error: "Valide d'abord la publication" });
    const post = await publishPost(Number(req.params.id));
    res.json({ post: withUrls(post) });
  } catch (e: any) { res.status(502).json({ error: e.message }); }
});

// Marquer « publiée à la main » (TikTok, LinkedIn…)
router.post('/posts/:id/done', async (req, res) => {
  const r = await pool.query(`UPDATE social_posts SET status = 'published', published_at = NOW(), permalink = COALESCE($1, permalink), updated_at = NOW() WHERE id = $2 RETURNING *`, [req.body?.permalink || null, req.params.id]);
  res.json({ post: r.rows[0] ? withUrls(r.rows[0]) : null });
});

// Connexion d'un compte : page Facebook (l'Instagram relié est détecté)
router.get('/accounts/:customerId/connection', async (req, res) => {
  const c = (await pool.query(`SELECT * FROM customers WHERE id = $1`, [req.params.customerId])).rows[0];
  if (!c) return res.status(404).json({ error: 'Compte introuvable' });
  res.json(await socialConnection(c));
});

router.put('/accounts/:customerId', async (req, res) => {
  const pageId = String(req.body?.facebook_page_id || '').replace(/[^\d]/g, '');
  await pool.query(`UPDATE customers SET custom_fields = COALESCE(custom_fields, '{}'::jsonb) || $1::jsonb, updated_at = NOW() WHERE id = $2`,
    [JSON.stringify({ facebook_page_id: pageId }), req.params.customerId]);
  const c = (await pool.query(`SELECT * FROM customers WHERE id = $1`, [req.params.customerId])).rows[0];
  res.json(await socialConnection(c));
});

export default router;
