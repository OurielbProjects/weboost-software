import express from 'express';
import { pool } from '../database/connection';
import { authenticate, requireAdmin } from '../middleware/auth';
import { isSumitConfigured, listSumitDocuments } from '../services/connectors/sumit';
import { monthlyBilling } from '../database/migrate-business';

const router = express.Router();
router.use(authenticate, requireAdmin);

const safe = async <T,>(p: Promise<T>, fallback: T): Promise<T> => {
  try { return await p; } catch (e: any) { console.error('Stats:', e.message); return fallback; }
};

// Toutes les statistiques de l'activité, en une requête
router.get('/overview', async (_req, res) => {
  try {
    // ---------- Chiffre d'affaires (12 mois) ----------
    const months: string[] = [];
    const now = new Date();
    for (let i = 11; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
    }
    let revenueSource = 'local';
    let docs: { date: string | null; amount: number; currency: string; status: string; customerName: string }[] = [];
    if (isSumitConfigured()) {
      const sd = await safe(listSumitDocuments(365), []);
      if (sd.length) {
        revenueSource = 'sumit';
        docs = sd.map((d) => ({ date: d.date, amount: d.amount, currency: d.currency, status: d.status, customerName: d.customerName }));
      }
    }
    if (revenueSource === 'local') {
      const local = await safe(pool.query(`
        SELECT i.invoice_date AS date, i.amount, i.currency, i.status, c.name AS "customerName"
        FROM invoices i LEFT JOIN customers c ON c.id = i.customer_id
        WHERE i.invoice_date > NOW() - INTERVAL '13 months' AND i.status <> 'cancelled'`), { rows: [] } as any);
      docs = local.rows.map((d: any) => ({
        date: d.date ? new Date(d.date).toISOString() : null,
        amount: Number(d.amount),
        currency: d.currency || 'ILS',
        status: d.status === 'paid' ? 'paid' : d.status === 'overdue' ? 'overdue' : 'unpaid',
        customerName: d.customerName || '—',
      }));
    }
    const currencies = Array.from(new Set(docs.map((d) => d.currency)));
    const mainCurrency = currencies.sort((a, b) =>
      docs.filter((d) => d.currency === b).reduce((s, d) => s + d.amount, 0) - docs.filter((d) => d.currency === a).reduce((s, d) => s + d.amount, 0))[0] || 'ILS';
    const revenue = months.map((m) => {
      const inMonth = docs.filter((d) => d.date?.startsWith(m) && d.currency === mainCurrency);
      return {
        month: m,
        billed: Math.round(inMonth.reduce((s, d) => s + d.amount, 0)),
        paid: Math.round(inMonth.filter((d) => d.status === 'paid').reduce((s, d) => s + d.amount, 0)),
      };
    });
    const byCustomer: Record<string, number> = {};
    for (const d of docs) if (d.currency === mainCurrency) byCustomer[d.customerName] = (byCustomer[d.customerName] || 0) + d.amount;
    const topCustomers = Object.entries(byCustomer).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([name, amount]) => ({ name, amount: Math.round(amount) }));
    const outstanding = {
      unpaid: Math.round(docs.filter((d) => d.status === 'unpaid' && d.currency === mainCurrency).reduce((s, d) => s + d.amount, 0)),
      overdue: Math.round(docs.filter((d) => d.status === 'overdue' && d.currency === mainCurrency).reduce((s, d) => s + d.amount, 0)),
    };

    // ---------- Clients, tickets, tâches, agents ----------
    const [clients, tickets, ticketWeeks, tasks, queue, services] = await Promise.all([
      safe(pool.query(`
        SELECT COUNT(*) FILTER (WHERE COALESCE(is_active_client, true) AND COALESCE(account_type, 'client') = 'client')::int AS active,
               COUNT(*) FILTER (WHERE is_active_client = false AND COALESCE(account_type, 'client') = 'client')::int AS inactive,
               COUNT(*) FILTER (WHERE created_at > date_trunc('month', NOW()) AND COALESCE(account_type, 'client') = 'client')::int AS new_this_month,
               COUNT(*) FILTER (WHERE account_type = 'internal')::int AS internal
        FROM customers`), { rows: [{}] } as any),
      safe(pool.query(`
        SELECT COUNT(*) FILTER (WHERE status IN ('open','in_progress'))::int AS open,
               COUNT(*) FILTER (WHERE created_at > NOW() - INTERVAL '30 days')::int AS created30,
               COUNT(*) FILTER (WHERE resolved_at > NOW() - INTERVAL '30 days')::int AS resolved30,
               ROUND(AVG(EXTRACT(EPOCH FROM (resolved_at - created_at)) / 3600) FILTER (WHERE resolved_at > NOW() - INTERVAL '90 days'))::int AS avg_hours
        FROM tickets`), { rows: [{}] } as any),
      safe(pool.query(`
        SELECT to_char(date_trunc('week', created_at), 'YYYY-MM-DD') AS week, COUNT(*)::int AS n
        FROM tickets WHERE created_at > NOW() - INTERVAL '12 weeks' GROUP BY 1 ORDER BY 1`), { rows: [] } as any),
      safe(pool.query(`
        SELECT COUNT(*) FILTER (WHERE completed = false)::int AS open,
               COUNT(*) FILTER (WHERE completed = true AND completed_at > NOW() - INTERVAL '30 days')::int AS done30,
               COUNT(*) FILTER (WHERE completed = false AND deadline < CURRENT_DATE)::int AS late
        FROM checklist_items`), { rows: [{}] } as any),
      safe(pool.query(`
        SELECT COUNT(*) FILTER (WHERE status = 'pending')::int AS pending,
               COUNT(*) FILTER (WHERE status = 'approved' AND decided_at > NOW() - INTERVAL '30 days')::int AS approved30,
               COUNT(*) FILTER (WHERE status = 'rejected' AND decided_at > NOW() - INTERVAL '30 days')::int AS rejected30
        FROM agent_queue_items`), { rows: [{}] } as any),
      safe(pool.query(`
        SELECT s AS service, COUNT(*)::int AS n
        FROM customers, jsonb_array_elements_text(COALESCE(services, '[]'::jsonb)) AS s
        WHERE COALESCE(is_active_client, true) AND COALESCE(account_type, 'client') = 'client' GROUP BY s ORDER BY n DESC`), { rows: [] } as any),
    ]);

    // ---------- Facturation prévue (fiches clients) ----------
    const billingRows = await safe(pool.query(
      `SELECT id, name, monthly_fee, billing_currency, extra_services, price_basis, vat_rate FROM customers
       WHERE COALESCE(is_active_client, true) AND COALESCE(account_type, 'client') = 'client'`), { rows: [] } as any);
    const mrrByCurrency: Record<string, number> = {};
    const thisMonthByCurrency: Record<string, number> = {};
    const billingClients: any[] = [];
    let missingFee = 0;
    for (const c of billingRows.rows) {
      const b = monthlyBilling(c);
      if (!b.fee && !b.recurring && !b.oneOff) { missingFee++; continue; }
      mrrByCurrency[b.currency] = (mrrByCurrency[b.currency] || 0) + b.mrr;
      thisMonthByCurrency[b.currency] = (thisMonthByCurrency[b.currency] || 0) + b.total;
      billingClients.push({ name: c.name, mrr: b.mrr, total: b.total, currency: b.currency });
    }
    billingClients.sort((a, b) => b.mrr - a.mrr);
    const billing = { mrr: mrrByCurrency, thisMonth: thisMonthByCurrency, clients: billingClients, missingFee };

    // ---------- Disponibilité des sites ----------
    const [up, inc, incWeeks, perSite] = await Promise.all([
      safe(pool.query(`
        SELECT AVG(CASE WHEN state <> 'down' THEN 1.0 ELSE 0 END) AS u30,
               ROUND(AVG(response_ms) FILTER (WHERE state <> 'down'))::int AS avg_ms
        FROM monitor_checks WHERE checked_at > NOW() - INTERVAL '30 days'`), { rows: [{}] } as any),
      safe(pool.query(`
        SELECT COUNT(*)::int AS n,
               ROUND(AVG(EXTRACT(EPOCH FROM (resolved_at - started_at)) / 60) FILTER (WHERE resolved_at IS NOT NULL))::int AS mttr_min,
               ROUND(SUM(EXTRACT(EPOCH FROM (COALESCE(resolved_at, NOW()) - started_at)) / 60))::int AS downtime_min
        FROM monitor_incidents WHERE kind = 'down' AND started_at > NOW() - INTERVAL '30 days'`), { rows: [{}] } as any),
      safe(pool.query(`
        SELECT to_char(date_trunc('week', started_at), 'YYYY-MM-DD') AS week, COUNT(*)::int AS n
        FROM monitor_incidents WHERE kind = 'down' AND started_at > NOW() - INTERVAL '12 weeks' GROUP BY 1 ORDER BY 1`), { rows: [] } as any),
      safe(pool.query(`
        SELECT p.domain, c.name AS customer,
               AVG(CASE WHEN m.state <> 'down' THEN 1.0 ELSE 0 END) AS uptime,
               ROUND(AVG(m.response_ms) FILTER (WHERE m.state <> 'down'))::int AS avg_ms
        FROM monitor_checks m JOIN projects p ON p.id = m.project_id LEFT JOIN customers c ON c.id = p.customer_id
        WHERE m.checked_at > NOW() - INTERVAL '30 days'
        GROUP BY p.domain, c.name ORDER BY uptime ASC, avg_ms DESC LIMIT 20`), { rows: [] } as any),
    ]);

    res.json({
      currency: mainCurrency,
      revenueSource,
      revenue,
      topCustomers,
      outstanding,
      clients: clients.rows[0],
      billing,
      services: services.rows,
      tickets: { ...tickets.rows[0], weeks: ticketWeeks.rows },
      tasks: tasks.rows[0],
      agents: queue.rows[0],
      monitoring: {
        uptime30: up.rows[0]?.u30 != null ? Number(up.rows[0].u30) : null,
        avgMs: up.rows[0]?.avg_ms ?? null,
        incidents30: inc.rows[0]?.n ?? 0,
        mttrMin: inc.rows[0]?.mttr_min ?? null,
        downtimeMin: inc.rows[0]?.downtime_min ?? 0,
        weeks: incWeeks.rows,
        sites: perSite.rows.map((r: any) => ({ ...r, uptime: Number(r.uptime) })),
      },
    });
  } catch (e: any) {
    console.error('Stats overview error:', e);
    res.status(500).json({ error: 'Erreur lors du calcul des statistiques' });
  }
});

export default router;
