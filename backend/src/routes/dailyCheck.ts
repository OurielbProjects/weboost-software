import express from 'express';
import { pool } from '../database/connection';
import { authenticate, requireAdmin } from '../middleware/auth';
import { runDailyCheck, isDailyCheckRunning, todayLocal } from '../services/dailyCheck';

const router = express.Router();
router.use(authenticate, requireAdmin);

// Jours disponibles (30 derniers)
router.get('/dates', async (_req, res) => {
  try {
    const r = await pool.query(`SELECT to_char(check_date, 'YYYY-MM-DD') AS d, COUNT(*)::int AS n FROM daily_checks GROUP BY check_date ORDER BY check_date DESC LIMIT 30`);
    res.json({ dates: r.rows, running: isDailyCheckRunning(), today: todayLocal(), pagespeedKey: !!process.env.PAGESPEED_API_KEY, visualAi: process.env.DAILY_VISUAL_AI !== '0' && !!process.env.ANTHROPIC_API_KEY });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// Bilan d'un jour (par défaut le dernier), clients actifs uniquement, captures comprises
router.get('/', async (req, res) => {
  try {
    let date = String(req.query.date || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      const last = await pool.query(`SELECT to_char(MAX(check_date), 'YYYY-MM-DD') AS d FROM daily_checks`);
      date = last.rows[0]?.d || todayLocal();
    }
    const r = await pool.query(
      `SELECT dc.id, dc.project_id, dc.status, dc.data, dc.shot_desktop, dc.shot_mobile, dc.created_at,
              prev.data AS prev_data
       FROM daily_checks dc
       JOIN projects p ON p.id = dc.project_id
       LEFT JOIN customers c ON c.id = p.customer_id
       LEFT JOIN LATERAL (
         SELECT data FROM daily_checks x WHERE x.project_id = dc.project_id AND x.check_date < dc.check_date
         ORDER BY x.check_date DESC LIMIT 1) prev ON true
       WHERE dc.check_date = $1 AND p.status = 'active' AND COALESCE(c.is_active_client, true) = true
       ORDER BY CASE dc.status WHEN 'critical' THEN 0 WHEN 'warning' THEN 1 ELSE 2 END, c.name, p.domain`,
      [date]
    );
    const items = r.rows.map((row: any) => {
      const pv = row.prev_data;
      const delta = (k: 'mobile' | 'desktop') =>
        pv?.[k]?.performance !== undefined && row.data?.[k]?.performance !== undefined ? row.data[k].performance - pv[k].performance : null;
      return { ...row, prev_data: undefined, trend: { mobile: delta('mobile'), desktop: delta('desktop') } };
    });
    res.json({ date, running: isDailyCheckRunning(), items });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// Relancer maintenant (tous les sites, ou un seul) — tourne en arrière-plan
router.post('/run', async (req, res) => {
  const id = Number(req.body?.projectId) || null;
  if (isDailyCheckRunning()) return res.json({ started: false, running: true });
  runDailyCheck(id ? [id] : undefined, !id).catch((e) => console.error('Check du matin:', e));
  res.json({ started: true, running: true });
});

export default router;
