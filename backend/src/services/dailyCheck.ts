import cron from 'node-cron';
import { pool } from '../database/connection';
import { getSetting } from '../database/migrate-monitoring';
import { runLighthouse, perfFromLighthouse, updateProjectData, withTimeout } from './analyzer';
import { registrableDomain } from './monitor';
import { sendTelegram, escapeHtml } from './telegram';
import { askClaude, extractJson, isClaudeConfigured } from './ai/claude';

// Check du matin : chaque jour à 09:00 (heure d'Israël), bilan complet de chaque site des clients actifs.
// PageSpeed (gratuit) donne les notes, les signaux web essentiels, la capture de la page d'accueil et les conseils.
// L'IA n'intervient que pour un coup d'œil sur les captures (quelques centimes par jour, désactivable).

export async function migrateDailyCheck() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS daily_checks (
      id SERIAL PRIMARY KEY,
      project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE,
      check_date DATE NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      status VARCHAR(20) NOT NULL DEFAULT 'ok',
      data JSONB,
      shot_desktop TEXT,
      shot_mobile TEXT,
      UNIQUE (project_id, check_date)
    )
  `);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_daily_checks_date ON daily_checks(check_date DESC)`);
  console.log('✅ Migration check du matin: table prête');
}

const TZ = process.env.DAILY_CHECK_TZ || 'Asia/Jerusalem';
export const todayLocal = () => new Date().toLocaleDateString('en-CA', { timeZone: TZ }); // AAAA-MM-JJ

const ACTIVE_SQL = `
  SELECT p.id, p.domain, p.url, c.name AS customer_name, c.api_keys
  FROM projects p LEFT JOIN customers c ON c.id = p.customer_id
  WHERE p.status = 'active' AND COALESCE(c.is_active_client, true) = true
  ORDER BY c.name NULLS LAST, p.domain`;

function pagespeedKeyOf(apiKeys: any): string | undefined {
  try {
    const arr = typeof apiKeys === 'string' ? JSON.parse(apiKeys) : apiKeys;
    return Array.isArray(arr) ? arr.find((k: any) => k.type === 'pagespeed')?.key || undefined : undefined;
  } catch { return undefined; }
}

async function lighthouseWithRetry(url: string, strategy: 'mobile' | 'desktop', key?: string) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      return await withTimeout(runLighthouse(url, strategy, key), 110000, `PageSpeed ${strategy}`);
    } catch (e: any) {
      const msg = e.response?.data?.error?.message || e.message;
      if (attempt === 2) return { error: msg };
      await new Promise((r) => setTimeout(r, 8000));
    }
  }
  return { error: 'inconnu' };
}

// Coup d'œil IA sur les captures : la page a-t-elle l'air normale ?
async function visualReview(domain: string, desktop: string | null, mobile: string | null) {
  if (process.env.DAILY_VISUAL_AI === '0' || !isClaudeConfigured()) return null;
  const blocks: any[] = [];
  for (const [label, shot] of [['Ordinateur', desktop], ['Mobile', mobile]] as const) {
    if (!shot) continue;
    const m = shot.match(/^data:(image\/\w+);base64,(.+)$/);
    if (!m) continue;
    blocks.push({ type: 'text', text: `Capture ${label} :` });
    blocks.push({ type: 'image', source: { type: 'base64', media_type: m[1], data: m[2] } });
  }
  if (!blocks.length) return null;
  blocks.push({
    type: 'text',
    text: `Voici la page d'accueil du site ${domain}. Dis-moi si elle a l'air normale pour un visiteur : page blanche, message d'erreur, page de maintenance ou d'hébergeur, mise en page cassée, texte qui déborde, images manquantes, fenêtre qui cache tout, contenu sans rapport (piratage). Réponds uniquement en JSON : {"ok": true|false, "verdict": "une phrase en français", "issues": ["…"]}. Ne signale pas de simples choix de design.`,
  });
  try {
    const txt = await askClaude('Tu contrôles visuellement des sites web pour une agence. Tu es bref et factuel.', [{ role: 'user', content: blocks }], 300);
    const j = extractJson<any>(txt);
    return j ? { ok: j.ok !== false, verdict: String(j.verdict || ''), issues: Array.isArray(j.issues) ? j.issues.slice(0, 4).map(String) : [] } : null;
  } catch (e: any) {
    console.warn(`   ⚠️ Coup d'œil IA ${domain}:`, e.response?.data?.error?.message || e.message);
    return null;
  }
}

const base64Kb = (s: string | null) => (s ? Math.round((s.length * 3) / 4 / 1024) : 0);

export async function checkOneSite(p: any) {
  const key = pagespeedKeyOf(p.api_keys);
  const url = /^https?:\/\//i.test(p.url) ? p.url : `https://${p.url}`;

  const [mobile, desktop] = await Promise.all([lighthouseWithRetry(url, 'mobile', key), lighthouseWithRetry(url, 'desktop', key)]);
  const m: any = mobile, d: any = desktop;

  // Rafraîchit aussi la fiche du projet (liens, SSL, serveur) avec la mesure mobile, sans second appel PageSpeed
  let project: any = null;
  try {
    project = await withTimeout(updateProjectData(p.id, m.error ? { pagespeed: 'skip' } : { perf: perfFromLighthouse(m) }), 4 * 60 * 1000, 'analyse');
  } catch (e: any) {
    console.warn(`   ⚠️ ${p.domain}: ${e.message}`);
  }

  const up = (await pool.query(
    `SELECT COUNT(*)::int AS n, COUNT(*) FILTER (WHERE state = 'up')::int AS ok,
            ROUND(AVG(response_ms) FILTER (WHERE state <> 'down'))::int AS avg_ms
     FROM monitor_checks WHERE project_id = $1 AND checked_at > NOW() - INTERVAL '24 hours'`, [p.id])).rows[0];
  const incidents = (await pool.query(
    `SELECT COUNT(*)::int AS n FROM monitor_incidents WHERE project_id = $1 AND started_at > NOW() - INTERVAL '24 hours'`, [p.id])).rows[0].n;
  const uptime24 = up.n ? Math.round((up.ok / up.n) * 1000) / 10 : null;

  let domainExpiresDays: number | null = null;
  try {
    const domains: any = (await getSetting('domains')) || {};
    const exp = domains[registrableDomain(new URL(url).hostname)]?.expires;
    if (exp) domainExpiresDays = Math.floor((new Date(exp).getTime() - Date.now()) / 86400000);
  } catch { /* ignore */ }

  const shotDesktop = d.screenshot || null;
  const shotMobile = m.screenshot || null;
  const visual = await visualReview(p.domain, shotDesktop, shotMobile);

  // ----- Problèmes et conseils (sans IA) -----
  const issues: { level: 'critical' | 'warning'; text: string }[] = [];
  const ssl = project?.sslData;
  const server = project?.serverStatus;
  const broken = project?.brokenLinks || [];

  if (m.error && d.error) issues.push({ level: 'warning', text: `Analyse PageSpeed impossible : ${m.error}` });
  if (server && server.status !== 'active') issues.push({ level: 'critical', text: `Le site ne répond pas correctement (${server.httpStatus ? `HTTP ${server.httpStatus}` : server.error || 'pas de réponse'})` });
  if (ssl && !ssl.hasSSL) issues.push({ level: 'critical', text: 'Pas de HTTPS : le navigateur affiche « Non sécurisé »' });
  else if (ssl && typeof ssl.daysUntilExpiry === 'number' && ssl.daysUntilExpiry <= 14) issues.push({ level: ssl.daysUntilExpiry <= 3 ? 'critical' : 'warning', text: `Certificat SSL : expire dans ${ssl.daysUntilExpiry} j` });
  if (domainExpiresDays !== null && domainExpiresDays <= 30) issues.push({ level: domainExpiresDays <= 7 ? 'critical' : 'warning', text: `Nom de domaine : expire dans ${domainExpiresDays} j` });
  if (broken.length) issues.push({ level: 'warning', text: `${broken.length} lien(s) cassé(s) sur la page d'accueil` });
  if (uptime24 !== null && uptime24 < 99) issues.push({ level: uptime24 < 95 ? 'critical' : 'warning', text: `Disponibilité 24 h : ${String(uptime24).replace('.', ',')} % (${incidents} incident(s))` });
  if (!m.error && m.performance < 50) issues.push({ level: 'warning', text: `Vitesse mobile faible (${m.performance}/100)` });
  if (!m.error && m.seo < 80) issues.push({ level: 'warning', text: `SEO à améliorer (${m.seo}/100)` });
  if (visual && !visual.ok) issues.push({ level: 'critical', text: `Apparence : ${visual.verdict}` });
  if (!visual && shotDesktop && base64Kb(shotDesktop) < 6) issues.push({ level: 'warning', text: 'La capture est presque vide : page blanche possible' });

  const seen = new Set<string>();
  const advice = [...(m.advice || []), ...(d.advice || [])].filter((a: any) => (seen.has(a.id) ? false : (seen.add(a.id), true))).slice(0, 8);

  const status = issues.some((i) => i.level === 'critical') ? 'critical' : issues.length ? 'warning' : 'ok';
  const data = {
    domain: p.domain,
    url,
    customer: p.customer_name,
    mobile: m.error ? { error: m.error } : { ...m, screenshot: undefined, advice: undefined },
    desktop: d.error ? { error: d.error } : { ...d, screenshot: undefined, advice: undefined },
    healthScore: project?.healthScore ?? null,
    uptime24,
    avgResponseMs: up.avg_ms ?? null,
    incidents24: incidents,
    ssl: ssl ? { hasSSL: ssl.hasSSL, daysUntilExpiry: ssl.daysUntilExpiry ?? null, issuer: ssl.issuer || null } : null,
    domainExpiresDays,
    brokenLinks: broken.slice(0, 10),
    visual,
    issues,
    advice,
  };

  await pool.query(
    `INSERT INTO daily_checks (project_id, check_date, status, data, shot_desktop, shot_mobile, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, NOW())
     ON CONFLICT (project_id, check_date) DO UPDATE SET status = EXCLUDED.status, data = EXCLUDED.data,
       shot_desktop = COALESCE(EXCLUDED.shot_desktop, daily_checks.shot_desktop),
       shot_mobile = COALESCE(EXCLUDED.shot_mobile, daily_checks.shot_mobile), created_at = NOW()`,
    [p.id, todayLocal(), status, JSON.stringify(data), shotDesktop, shotMobile]
  );
  return { status, data };
}

let running: Promise<any> | null = null;
export const isDailyCheckRunning = () => !!running;

export async function runDailyCheck(projectIds?: number[], notify = true) {
  if (running) return running;
  running = (async () => {
    const all = (await pool.query(ACTIVE_SQL)).rows;
    const list = projectIds?.length ? all.filter((p) => projectIds.includes(p.id)) : all;
    console.log(`☀️  Check du matin : ${list.length} site(s)`);
    const results: any[] = [];
    // 2 sites à la fois : PageSpeed limite le débit sans clé
    for (let i = 0; i < list.length; i += 2) {
      const batch = list.slice(i, i + 2);
      const done = await Promise.allSettled(batch.map((p) => checkOneSite(p)));
      done.forEach((r, k) => {
        if (r.status === 'fulfilled') results.push({ project: batch[k], ...r.value });
        else console.error(`   ❌ ${batch[k].domain}:`, (r.reason as any)?.message);
      });
    }
    await pool.query(`DELETE FROM daily_checks WHERE check_date < CURRENT_DATE - INTERVAL '30 days'`);
    if (notify && !projectIds?.length) await sendDigest(results);
    return results;
  })().finally(() => { running = null; });
  return running;
}

async function sendDigest(results: any[]) {
  if (!results.length) return;
  const icon = (s: string) => (s === 'critical' ? '🔴' : s === 'warning' ? '🟠' : '🟢');
  const lines = results.map((r) => {
    const d = r.data;
    const sc = d.mobile?.performance !== undefined ? ` · vitesse ${d.mobile.performance}/${d.desktop?.performance ?? '–'} · SEO ${d.mobile.seo}` : '';
    const first = d.issues[0] ? `\n   ↳ ${escapeHtml(d.issues[0].text)}` : '';
    return `${icon(r.status)} <b>${escapeHtml(d.customer || '')}</b> · ${escapeHtml(d.domain)}${sc}${first}`;
  });
  const bad = results.filter((r) => r.status !== 'ok').length;
  const head = bad ? `${bad} site(s) à regarder sur ${results.length}` : `Les ${results.length} sites sont en forme`;
  const link = `\n\n👉 ${(process.env.FRONTEND_URL || 'https://software.weboost-il.com').replace(/\/$/, '')}/check-du-matin`;
  await sendTelegram(`☀️ <b>Check du matin</b> — ${head}\n\n${lines.join('\n')}${link}`);
}

export function scheduleDailyCheck() {
  const when = process.env.DAILY_CHECK_CRON || '0 9 * * *';
  // un peu après la veille SSL/domaines (09:00) pour profiter de ses données
  cron.schedule(when, () => {
    setTimeout(() => runDailyCheck().catch((e) => console.error('Check du matin:', e)), 90 * 1000);
  }, { timezone: TZ });
  console.log(`☀️  Check du matin planifié (${when}, ${TZ})`);
}
