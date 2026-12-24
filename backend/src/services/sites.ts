import { pool } from '../database/connection';

// Le site renseigné sur la fiche d'un compte devient automatiquement un site suivi
// (surveillance toutes les 2 min, analyse horaire, check du matin, experts).
const norm = (h: string) => h.toLowerCase().replace(/^www\./, '');

export function parseSite(raw: any): { url: string; domain: string } | null {
  const s = String(raw || '').trim();
  if (!s) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    if (!u.hostname.includes('.')) return null;
    return { url: `${u.protocol}//${u.host}${u.pathname === '/' ? '' : u.pathname}`.replace(/\/$/, ''), domain: norm(u.hostname) };
  } catch {
    return null;
  }
}

export async function ensureSiteForCustomer(customerId: number): Promise<{ created: boolean; projectId?: number }> {
  const c = (await pool.query(`SELECT id, website_url FROM customers WHERE id = $1`, [customerId])).rows[0];
  const site = parseSite(c?.website_url);
  if (!site) return { created: false };
  const existing = (await pool.query(`SELECT id, customer_id, domain, url FROM projects`)).rows
    .find((p: any) => norm(p.domain || '') === site.domain || parseSite(p.url)?.domain === site.domain);
  if (existing) return { created: false, projectId: existing.id };
  const r = await pool.query(
    `INSERT INTO projects (customer_id, domain, url, status) VALUES ($1, $2, $3, 'active') RETURNING id`,
    [customerId, site.domain, site.url]
  );
  const id = r.rows[0].id;
  console.log(`🌐 Site ajouté au suivi : ${site.domain}`);
  // premier contrôle tout de suite, en arrière-plan
  import('./monitor').then((m) => m.checkProjectNow(id)).catch(() => {});
  import('./analyzer').then((m) => m.updateProjectData(id, { pagespeed: 'auto' })).catch(() => {});
  return { created: true, projectId: id };
}

// Au démarrage : rattrape les comptes actifs dont le site n'était pas encore suivi
export async function backfillSites() {
  const r = await pool.query(`SELECT id FROM customers WHERE COALESCE(is_active_client, true) AND COALESCE(website_url, '') <> ''`);
  let n = 0;
  for (const c of r.rows) if ((await ensureSiteForCustomer(c.id).catch(() => ({ created: false }))).created) n++;
  if (n) console.log(`🌐 ${n} site(s) ajouté(s) au suivi depuis les fiches clients`);
}
