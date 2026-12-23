import express from 'express';
import multer from 'multer';
import { pool } from '../database/connection';
import { authenticate, requireAdmin, AuthRequest } from '../middleware/auth';
import {
  ensureAgents, connectorsStatus, runMorningBriefing, runAgent, isRunning, chatWithAgent, analyzeFileWithAgent,
} from '../services/agents/agents';
import { isSumitConfigured, listSumitDocuments, summarizeDocuments } from '../services/connectors/sumit';

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });
router.use(authenticate, requireAdmin);

// Bureau : tous les agents, leur dernier point, la file de validation
router.get('/', async (req, res) => {
  try {
    await ensureAgents();
    const agents = await pool.query(`
      SELECT a.*, c.name AS customer_name,
        (SELECT row_to_json(r) FROM (SELECT summary, highlights, created_at, source FROM agent_reports WHERE agent_id = a.id ORDER BY created_at DESC LIMIT 1) r) AS last_report,
        (SELECT COUNT(*)::int FROM agent_queue_items q WHERE q.agent_id = a.id AND q.status = 'pending') AS pending_count,
        (SELECT COUNT(*)::int FROM monitor_incidents i JOIN projects p ON p.id = i.project_id
           WHERE p.customer_id = a.customer_id AND i.resolved_at IS NULL AND i.kind = 'down') AS sites_down
      FROM agents a LEFT JOIN customers c ON c.id = a.customer_id
      WHERE a.enabled = true OR a.type = 'client'
      ORDER BY CASE a.type WHEN 'secretary' THEN 0 WHEN 'client' THEN 1 WHEN 'accounting' THEN 2 ELSE 3 END, a.position, a.name`);
    const queue = await pool.query(`
      SELECT q.*, a.name AS agent_name, a.color AS agent_color, a.type AS agent_type
      FROM agent_queue_items q JOIN agents a ON a.id = q.agent_id
      WHERE q.status = 'pending' ORDER BY q.created_at DESC LIMIT 60`);
    const lastRun = await pool.query(`SELECT * FROM agent_runs ORDER BY started_at DESC LIMIT 1`);
    res.json({
      agents: agents.rows,
      queue: queue.rows,
      lastRun: lastRun.rows[0] || null,
      running: isRunning(),
      connectors: connectorsStatus(),
    });
  } catch (error: any) {
    console.error('Agents list error:', error);
    res.status(500).json({ error: 'Erreur lors du chargement des agents' });
  }
});

// Lancer le point du matin maintenant (tourne en arrière-plan)
router.post('/run', async (req, res) => {
  if (isRunning()) return res.status(202).json({ running: true });
  runMorningBriefing('manual').catch((e) => console.error('Agents run error:', e));
  res.status(202).json({ running: true });
});

router.get('/status', async (req, res) => {
  const lastRun = await pool.query(`SELECT * FROM agent_runs ORDER BY started_at DESC LIMIT 1`);
  res.json({ running: isRunning(), lastRun: lastRun.rows[0] || null });
});

// Compta : documents SUMIT (ou factures locales si SUMIT pas encore connecté)
router.get('/accounting/overview', async (req, res) => {
  try {
    if (isSumitConfigured()) {
      const docs = await listSumitDocuments(120, req.query.refresh === '1');
      return res.json({ source: 'sumit', documents: docs, summary: summarizeDocuments(docs) });
    }
    const local = await pool.query(`
      SELECT i.id, i.invoice_number AS number, i.amount, i.currency, i.invoice_date AS date, i.due_date AS "dueDate", i.status, c.name AS "customerName"
      FROM invoices i JOIN customers c ON c.id = i.customer_id ORDER BY i.invoice_date DESC LIMIT 200`).catch(() => ({ rows: [] as any[] }));
    const documents = local.rows.map((d: any) => {
      const late = d.dueDate && d.status !== 'paid' ? Math.floor((Date.now() - new Date(d.dueDate).getTime()) / 86400000) : 0;
      return { ...d, amount: Number(d.amount), status: d.status === 'paid' ? 'paid' : late > 0 ? 'overdue' : 'unpaid', daysLate: Math.max(0, late) };
    });
    res.json({ source: 'local', documents, summary: summarizeDocuments(documents as any) });
  } catch (error: any) {
    console.error('Accounting overview error:', error);
    res.status(502).json({ error: `Impossible de lire SUMIT : ${error.message}` });
  }
});

// File de validation : valider / refuser une action
router.post('/queue/:id/decision', async (req: AuthRequest, res) => {
  try {
    const { decision } = req.body as { decision: 'approve' | 'reject' };
    if (!['approve', 'reject'].includes(decision)) return res.status(400).json({ error: 'Décision invalide' });
    const item = (await pool.query(`SELECT q.*, a.name AS agent_name FROM agent_queue_items q JOIN agents a ON a.id = q.agent_id WHERE q.id = $1`, [req.params.id])).rows[0];
    if (!item) return res.status(404).json({ error: 'Action introuvable' });
    if (item.status !== 'pending') return res.json({ item });

    let result: any = {};
    if (decision === 'approve' && item.kind === 'task') {
      // la tâche validée arrive dans la CheckList
      const created = await pool.query(
        `INSERT INTO checklist_items (user_id, title, description, priority) VALUES ($1,$2,$3,'medium') RETURNING id`,
        [req.userId, item.title.slice(0, 255), `${item.detail || ''}\n(proposé par ${item.agent_name})`.trim()]
      );
      result.checklistId = created.rows[0].id;
    }
    if (decision === 'approve' && item.kind === 'message') {
      // le message est prêt à copier / envoyer : rien ne part automatiquement en V1
      result.message = item.payload?.message || item.detail;
      if (item.customer_id) {
        const c = (await pool.query(`SELECT phone, email FROM customers WHERE id = $1`, [item.customer_id])).rows[0];
        result.phone = c?.phone || null;
        result.email = c?.email || null;
      }
    }
    const updated = await pool.query(
      `UPDATE agent_queue_items SET status = $1, decided_at = NOW() WHERE id = $2 RETURNING *`,
      [decision === 'approve' ? 'approved' : 'rejected', item.id]
    );
    res.json({ item: updated.rows[0], result });
  } catch (error: any) {
    console.error('Queue decision error:', error);
    res.status(500).json({ error: 'Erreur lors de la décision' });
  }
});

// Détail d'un agent
router.get('/:id', async (req, res) => {
  try {
    const agent = (await pool.query(`SELECT a.*, c.name AS customer_name, c.custom_fields, c.services, c.phone AS customer_phone, c.email AS customer_email, c.website_url FROM agents a LEFT JOIN customers c ON c.id = a.customer_id WHERE a.id = $1`, [req.params.id])).rows[0];
    if (!agent) return res.status(404).json({ error: 'Agent introuvable' });
    const [reports, messages, queue] = await Promise.all([
      pool.query(`SELECT * FROM agent_reports WHERE agent_id = $1 ORDER BY created_at DESC LIMIT 10`, [agent.id]),
      pool.query(`SELECT * FROM agent_messages WHERE agent_id = $1 ORDER BY created_at DESC LIMIT 40`, [agent.id]),
      pool.query(`SELECT * FROM agent_queue_items WHERE agent_id = $1 ORDER BY created_at DESC LIMIT 30`, [agent.id]),
    ]);
    let extra: any = {};
    if (agent.customer_id) {
      const [projects, tickets] = await Promise.all([
        pool.query(`SELECT id, domain, url, status, health_score, alerts FROM projects WHERE customer_id = $1`, [agent.customer_id]),
        pool.query(`SELECT id, title, status, priority, created_at FROM tickets WHERE customer_id = $1 AND status IN ('open','in_progress') ORDER BY created_at DESC`, [agent.customer_id]),
      ]);
      extra = { projects: projects.rows, tickets: tickets.rows };
    }
    res.json({ agent, reports: reports.rows, messages: messages.rows.reverse(), queue: queue.rows, ...extra, connectors: connectorsStatus() });
  } catch (error: any) {
    console.error('Agent detail error:', error);
    res.status(500).json({ error: "Erreur lors du chargement de l'agent" });
  }
});

// Relancer un seul agent
router.post('/:id/run', async (req, res) => {
  try {
    const report = await runAgent(Number(req.params.id));
    res.json({ report });
  } catch (error: any) {
    res.status(502).json({ error: error.response?.data?.error?.message || error.message });
  }
});

// Donner un fichier à analyser à un agent
router.post('/:id/analyze', upload.single('file'), async (req: any, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Aucun fichier reçu' });
    const answer = await analyzeFileWithAgent(Number(req.params.id), req.file, String(req.body?.question || '').slice(0, 2000));
    res.json({ answer });
  } catch (error: any) {
    console.error('Agent analyze error:', error);
    res.status(400).json({ error: error.response?.data?.error?.message || error.message });
  }
});

// Parler à un agent
router.post('/:id/chat', async (req, res) => {
  try {
    const message = String(req.body?.message || '').trim();
    if (!message) return res.status(400).json({ error: 'Message vide' });
    const answer = await chatWithAgent(Number(req.params.id), message.slice(0, 4000));
    res.json({ answer });
  } catch (error: any) {
    console.error('Agent chat error:', error);
    res.status(502).json({ error: error.response?.data?.error?.message || error.message });
  }
});

// Réglages d'un agent : consignes, activation, comptes publicitaires du client
router.put('/:id', async (req, res) => {
  try {
    const { instructions, enabled, meta_ad_account_id, google_ads_customer_id, services } = req.body || {};
    const agent = (await pool.query(`SELECT * FROM agents WHERE id = $1`, [req.params.id])).rows[0];
    if (!agent) return res.status(404).json({ error: 'Agent introuvable' });
    await pool.query(
      `UPDATE agents SET instructions = COALESCE($1, instructions), enabled = COALESCE($2, enabled), updated_at = NOW() WHERE id = $3`,
      [instructions ?? null, typeof enabled === 'boolean' ? enabled : null, agent.id]
    );
    if (agent.customer_id && Array.isArray(services)) {
      const clean = services.filter((x: any) => typeof x === 'string').map((x: string) => x.slice(0, 60)).slice(0, 20);
      await pool.query(`UPDATE customers SET services = $1::jsonb, updated_at = NOW() WHERE id = $2`, [JSON.stringify(clean), agent.customer_id]);
    }
    if (agent.customer_id && (meta_ad_account_id !== undefined || google_ads_customer_id !== undefined)) {
      const patch: any = {};
      if (meta_ad_account_id !== undefined) patch.meta_ad_account_id = String(meta_ad_account_id).trim();
      if (google_ads_customer_id !== undefined) patch.google_ads_customer_id = String(google_ads_customer_id).trim();
      await pool.query(
        `UPDATE customers SET custom_fields = COALESCE(custom_fields, '{}'::jsonb) || $1::jsonb, updated_at = NOW() WHERE id = $2`,
        [JSON.stringify(patch), agent.customer_id]
      );
    }
    res.json({ ok: true });
  } catch (error: any) {
    console.error('Agent update error:', error);
    res.status(500).json({ error: "Erreur lors de la mise à jour de l'agent" });
  }
});

export default router;
