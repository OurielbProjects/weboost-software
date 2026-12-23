import express from 'express';
import { pool } from '../database/connection';
import { authenticate, requireAdmin } from '../middleware/auth';
import { CAUSES, ADVICE, checkProjectNow, runMonitorCycle, runDailyWatch } from '../services/monitor';
import { telegramStatus, detectTelegramChat, sendTelegram } from '../services/telegram';
import { getSetting } from '../database/migrate-monitoring';

const router = express.Router();
router.use(authenticate, requireAdmin);

// Petit résumé pour le menu (pastille rouge si un site est en panne)
router.get('/summary', async (_req, res) => {
  try {
    const r = await pool.query(`
      SELECT
        COUNT(*) FILTER (WHERE i.kind = 'down')::int AS down,
        COUNT(*) FILTER (WHERE i.kind = 'degraded')::int AS degraded
      FROM monitor_incidents i
      JOIN projects p ON p.id = i.project_id
      LEFT JOIN customers c ON c.id = p.customer_id
      WHERE i.resolved_at IS NULL AND p.status = 'active' AND COALESCE(c.is_active_client, true) = true`);
    res.json(r.rows[0]);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// État de tous les sites : dernière vérification, disponibilité, temps de réponse, historique 24 h
router.get('/status', async (_req, res) => {
  try {
    const projects = (await pool.query(`
      SELECT p.id, p.domain, p.url, p.status, p.health_score, p.ssl_data, p.customer_id,
             c.name AS customer_name, c.services
      FROM projects p LEFT JOIN customers c ON c.id = p.customer_id
      WHERE p.status = 'active' AND COALESCE(c.is_active_client, true) = true
      ORDER BY c.name NULLS LAST, p.domain`)).rows;

    const [last, uptime, buckets, hourly, open, domains] = await Promise.all([
      pool.query(`
        SELECT DISTINCT ON (project_id) project_id, checked_at, ok, state, status_code, response_ms, cause, detail
        FROM monitor_checks ORDER BY project_id, checked_at DESC`),
      pool.query(`
        SELECT project_id,
          AVG(CASE WHEN state <> 'down' THEN 1.0 ELSE 0 END) FILTER (WHERE checked_at > NOW() - INTERVAL '24 hours') AS u24,
          AVG(CASE WHEN state <> 'down' THEN 1.0 ELSE 0 END) FILTER (WHERE checked_at > NOW() - INTERVAL '7 days') AS u7,
          AVG(CASE WHEN state <> 'down' THEN 1.0 ELSE 0 END) AS u30,
          AVG(response_ms) FILTER (WHERE checked_at > NOW() - INTERVAL '24 hours' AND state <> 'down') AS r24,
          COUNT(*)::int AS n
        FROM monitor_checks WHERE checked_at > NOW() - INTERVAL '30 days' GROUP BY project_id`),
      pool.query(`
        SELECT project_id, FLOOR(EXTRACT(EPOCH FROM (NOW() - checked_at)) / 1800)::int AS b,
          BOOL_OR(state = 'down') AS down, BOOL_OR(state = 'degraded') AS degraded
        FROM monitor_checks WHERE checked_at > NOW() - INTERVAL '24 hours' GROUP BY 1, 2`),
      pool.query(`
        SELECT project_id, FLOOR(EXTRACT(EPOCH FROM (NOW() - checked_at)) / 3600)::int AS h,
          ROUND(AVG(response_ms))::int AS ms
        FROM monitor_checks WHERE checked_at > NOW() - INTERVAL '24 hours' AND state <> 'down' GROUP BY 1, 2`),
      pool.query(`SELECT * FROM monitor_incidents WHERE resolved_at IS NULL`),
      getSetting<Record<string, any>>('domains'),
    ]);

    const by = <T,>(rows: any[]) => rows.reduce((m: Record<number, T[]>, r: any) => ((m[r.project_id] ||= []).push(r), m), {});
    const lastBy: Record<number, any> = Object.fromEntries(last.rows.map((r: any) => [r.project_id, r]));
    const upBy: Record<number, any> = Object.fromEntries(uptime.rows.map((r: any) => [r.project_id, r]));
    const bucketsBy = by<any>(buckets.rows);
    const hourlyBy = by<any>(hourly.rows);
    const openBy = by<any>(open.rows);

    const sites = projects.map((p: any) => {
      const l = lastBy[p.id];
      const u = upBy[p.id];
      const bars = Array.from({ length: 48 }, (_, i) => {
        const b = (bucketsBy[p.id] || []).find((x: any) => x.b === 47 - i);
        return b ? (b.down ? 'down' : b.degraded ? 'degraded' : 'up') : 'none';
      });
      const spark = Array.from({ length: 24 }, (_, i) => (hourlyBy[p.id] || []).find((x: any) => x.h === 23 - i)?.ms ?? null);
      const incidents = openBy[p.id] || [];
      const inc = incidents.find((x: any) => x.kind === 'down') || incidents[0] || null;
      let host = '';
      try { host = new URL(/^https?:/i.test(p.url) ? p.url : `https://${p.url}`).hostname.replace(/^www\./, ''); } catch { /* */ }
      const dom = domains ? Object.entries(domains).find(([d]) => host === d || host.endsWith(`.${d}`)) : null;
      return {
        id: p.id,
        domain: p.domain,
        url: p.url,
        customerId: p.customer_id,
        customer: p.customer_name,
        health: p.health_score,
        state: inc?.kind === 'down' ? 'down' : l?.state || 'unknown',
        last: l ? { at: l.checked_at, code: l.status_code, ms: l.response_ms, cause: l.cause, detail: l.detail } : null,
        incident: inc ? { kind: inc.kind, cause: inc.cause, label: CAUSES[inc.cause] || inc.cause, advice: ADVICE[inc.cause] || '', detail: inc.detail, since: inc.started_at } : null,
        uptime: u ? { d1: u.u24 != null ? Number(u.u24) : null, d7: u.u7 != null ? Number(u.u7) : null, d30: Number(u.u30), checks: u.n } : null,
        avgMs: u?.r24 ? Math.round(Number(u.r24)) : null,
        bars,
        spark,
        ssl: p.ssl_data && p.ssl_data.hasSSL !== undefined ? { valid: p.ssl_data.valid, days: p.ssl_data.daysUntilExpiry ?? null } : null,
        domainExpires: dom ? dom[1].expires : null,
      };
    });

    const order: Record<string, number> = { down: 0, degraded: 1, unknown: 2, up: 3 };
    sites.sort((a: any, b: any) => order[a.state] - order[b.state]);
    res.json({ sites, interval: Math.max(60, Number(process.env.MONITOR_INTERVAL_SECONDS || 120)) });
  } catch (e: any) {
    console.error('Monitor status error:', e);
    res.status(500).json({ error: 'Erreur lors du chargement de la surveillance' });
  }
});

// Historique des incidents
router.get('/incidents', async (req, res) => {
  try {
    const days = Math.min(90, Math.max(1, Number(req.query.days || 30)));
    const r = await pool.query(`
      SELECT i.*, p.domain, p.url, c.name AS customer_name,
        EXTRACT(EPOCH FROM (COALESCE(i.resolved_at, NOW()) - i.started_at))::int AS seconds
      FROM monitor_incidents i JOIN projects p ON p.id = i.project_id LEFT JOIN customers c ON c.id = p.customer_id
      WHERE i.started_at > NOW() - ($1 || ' days')::interval
      ORDER BY i.started_at DESC LIMIT 200`, [String(days)]);
    res.json({ incidents: r.rows.map((i: any) => ({ ...i, label: CAUSES[i.cause] || i.cause })) });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// Vérifier un site tout de suite
router.post('/check/:projectId', async (req, res) => {
  try {
    const r = await checkProjectNow(Number(req.params.projectId));
    res.json({ result: { ...r, label: r.cause ? CAUSES[r.cause] : null } });
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

router.post('/run', async (_req, res) => {
  runMonitorCycle().catch((e) => console.error('Monitor run:', e));
  res.status(202).json({ running: true });
});

router.post('/daily', async (_req, res) => {
  try {
    const warnings = await runDailyWatch();
    res.json({ warnings: warnings.length });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// ---------- Telegram ----------
router.get('/telegram', async (_req, res) => {
  res.json(await telegramStatus());
});

router.post('/telegram/detect', async (_req, res) => {
  try {
    const chat = await detectTelegramChat();
    if (!chat) return res.status(404).json({ error: "Aucun message reçu par le bot. Envoie « /start » à ton bot dans Telegram, puis réessaie." });
    await sendTelegram(`👋 <b>Weboost Software</b> est connecté à cette conversation.\nTu recevras ici les alertes de tes sites clients.`);
    res.json(chat);
  } catch (e: any) {
    res.status(400).json({ error: e.response?.data?.description || e.message });
  }
});

router.post('/telegram/test', async (_req, res) => {
  const ok = await sendTelegram(`🧪 <b>Test</b> : les alertes Weboost arrivent bien ici.`);
  if (!ok) return res.status(400).json({ error: "Envoi impossible : vérifie TELEGRAM_BOT_TOKEN et la connexion de la conversation." });
  res.json({ ok: true });
});

export default router;
