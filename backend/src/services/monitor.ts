import axios from 'axios';
import dns from 'dns';
import cron from 'node-cron';
import { pool } from '../database/connection';
import { getSetting, setSetting } from '../database/migrate-monitoring';
import { checkSSLCertificate } from './analyzer';
import { sendTelegram, escapeHtml } from './telegram';

// ============================================================
//  Surveillance des sites clients en temps réel
//  - toutes les 2 minutes (MONITOR_INTERVAL_SECONDS), chaque site actif est vérifié
//  - une panne est confirmée par une 2e vérification 20 s plus tard (pas de fausse alerte)
//  - la cause est identifiée : DNS, serveur arrêté, délai, SSL, erreur 5xx, erreur WordPress/PHP,
//    base de données, hébergement suspendu, 404, lenteur…
//  - alerte Telegram à la panne et au rétablissement (avec la durée)
//  - chaque matin : certificats SSL et noms de domaine qui expirent bientôt
// ============================================================

export type MonitorState = 'up' | 'degraded' | 'down';

export interface CheckResult {
  ok: boolean;
  state: MonitorState;
  statusCode: number | null;
  responseMs: number | null;
  cause: string | null;
  detail: string | null;
}

export const CAUSES: Record<string, string> = {
  dns: 'Nom de domaine introuvable (DNS)',
  timeout: 'Le serveur ne répond pas (délai dépassé)',
  refused: 'Connexion refusée : serveur web arrêté',
  network: 'Serveur injoignable (réseau)',
  ssl: 'Certificat SSL invalide ou expiré',
  server_error: 'Erreur serveur (HTTP 5xx)',
  app_error: 'Le site affiche une erreur (PHP / WordPress)',
  db_error: 'Erreur de connexion à la base de données',
  maintenance: 'Site en mode maintenance',
  not_found: 'Page introuvable (HTTP 404)',
  forbidden: 'Accès refusé au robot de surveillance (HTTP 401/403)',
  rate_limited: 'Trop de requêtes (HTTP 429)',
  suspended: 'Hébergement suspendu ou domaine expiré / parqué',
  empty: 'Page vide',
  slow: 'Site très lent',
  unknown: 'Erreur inconnue',
};

// Ce que ça veut dire et quoi faire : envoyé avec l'alerte pour agir vite
export const ADVICE: Record<string, string> = {
  dns: 'Vérifie que le domaine n\'a pas expiré et que les DNS pointent vers le bon serveur.',
  timeout: 'Serveur surchargé ou planté : regarde la charge chez l\'hébergeur, redémarre si besoin.',
  refused: 'Le service web (Apache/Nginx/LiteSpeed) est arrêté : redémarre-le chez l\'hébergeur.',
  network: 'Le serveur est injoignable : panne de l\'hébergeur ou serveur éteint.',
  ssl: 'Renouvelle le certificat SSL (Let\'s Encrypt / hébergeur). Les visiteurs voient un avertissement.',
  server_error: 'Regarde les logs d\'erreur du serveur (PHP, mémoire, .htaccess, plugin récent).',
  app_error: 'Souvent un plugin ou un thème après une mise à jour : désactive le dernier modifié.',
  db_error: 'La base de données est arrêtée ou les identifiants ont changé (wp-config.php).',
  maintenance: 'Le site est resté en maintenance : supprime le fichier .maintenance ou désactive le mode.',
  not_found: 'L\'adresse surveillée n\'existe plus : vérifie l\'URL du projet ou les redirections.',
  forbidden: 'Un pare-feu (Cloudflare, Wordfence…) bloque peut-être le robot : autorise l\'IP du serveur Weboost.',
  rate_limited: 'Le site limite les requêtes : vérifie le pare-feu.',
  suspended: 'Contacte l\'hébergeur ou renouvelle le domaine immédiatement.',
  empty: 'La page ne renvoie rien : vérifie le thème et les erreurs PHP.',
  slow: 'Vérifie le cache, l\'hébergement et les images lourdes.',
  unknown: 'Ouvre le site pour voir ce qui se passe.',
};

const SLOW_MS = Number(process.env.MONITOR_SLOW_MS || 8000);
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 WeboostMonitor/1.0';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function normalizeUrl(u: string) {
  const s = String(u || '').trim();
  return /^https?:\/\//i.test(s) ? s : `https://${s}`;
}

function lookup(host: string, ms = 8000): Promise<void> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(Object.assign(new Error('DNS timeout'), { code: 'DNS_TIMEOUT' })), ms);
    dns.lookup(host, (err) => {
      clearTimeout(t);
      if (err) reject(err);
      else resolve();
    });
  });
}

const PATTERNS: [RegExp, string][] = [
  [/Error establishing a database connection|Erreur lors de la connexion à la base de données|SQLSTATE\[HY000\]|Too many connections/i, 'db_error'],
  [/There has been a critical error on (this|your) website|Il y a eu une erreur critique|Fatal error<\/b>:|PHP Fatal error|Parse error<\/b>:/i, 'app_error'],
  [/Briefly unavailable for scheduled maintenance|Brièvement indisponible pour cause de maintenance/i, 'maintenance'],
  [/Account Suspended|This Account has been suspended|Compte suspendu|This domain has expired|domain (name )?is for sale|This domain is parked/i, 'suspended'],
];

export async function checkUrl(rawUrl: string): Promise<CheckResult> {
  const url = normalizeUrl(rawUrl);
  let host = '';
  try {
    host = new URL(url).hostname;
  } catch {
    return { ok: false, state: 'down', statusCode: null, responseMs: null, cause: 'dns', detail: 'Adresse du site invalide' };
  }

  try {
    await lookup(host);
  } catch (e: any) {
    if (['ENOTFOUND', 'ENODATA', 'EAI_AGAIN', 'DNS_TIMEOUT'].includes(e.code)) {
      // EAI_AGAIN peut venir de notre propre DNS : on le signale mais on retentera
      return { ok: false, state: 'down', statusCode: null, responseMs: null, cause: 'dns', detail: `${host} : ${e.code}` };
    }
  }

  const start = Date.now();
  try {
    const res = await axios.get(url, {
      timeout: 20000,
      maxRedirects: 5,
      maxContentLength: 4 * 1024 * 1024,
      responseType: 'text',
      transformResponse: (x) => x,
      validateStatus: () => true,
      headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml,*/*;q=0.8', 'Accept-Language': 'fr,he;q=0.9,en;q=0.8' },
    });
    const ms = Date.now() - start;
    const code = res.status;
    const body = typeof res.data === 'string' ? res.data.slice(0, 200000) : '';
    const found = PATTERNS.find(([re]) => re.test(body));

    if (found && (code >= 500 || found[1] !== 'maintenance' || code === 503)) {
      return { ok: false, state: 'down', statusCode: code, responseMs: ms, cause: found[1], detail: `HTTP ${code}` };
    }
    if (code >= 500) return { ok: false, state: 'down', statusCode: code, responseMs: ms, cause: code === 503 ? 'server_error' : 'server_error', detail: `HTTP ${code}` };
    if (code === 404 || code === 410) return { ok: false, state: 'down', statusCode: code, responseMs: ms, cause: 'not_found', detail: `HTTP ${code}` };
    if (code === 401 || code === 403) return { ok: true, state: 'degraded', statusCode: code, responseMs: ms, cause: 'forbidden', detail: `HTTP ${code}` };
    if (code === 429) return { ok: true, state: 'degraded', statusCode: code, responseMs: ms, cause: 'rate_limited', detail: 'HTTP 429' };
    if (code >= 400) return { ok: false, state: 'down', statusCode: code, responseMs: ms, cause: 'unknown', detail: `HTTP ${code}` };
    if (body.trim().length < 20) return { ok: true, state: 'degraded', statusCode: code, responseMs: ms, cause: 'empty', detail: 'Réponse vide' };
    if (ms > SLOW_MS) return { ok: true, state: 'degraded', statusCode: code, responseMs: ms, cause: 'slow', detail: `${(ms / 1000).toFixed(1)} s` };
    return { ok: true, state: 'up', statusCode: code, responseMs: ms, cause: null, detail: null };
  } catch (e: any) {
    const ms = Date.now() - start;
    const code: string = e.code || '';
    const msg: string = e.message || '';
    if (code === 'ERR_FR_MAX_CONTENT_LENGTH_EXCEEDED' || /maxContentLength/i.test(msg)) {
      return { ok: true, state: 'up', statusCode: 200, responseMs: ms, cause: null, detail: null };
    }
    let cause = 'unknown';
    if (code === 'ECONNABORTED' || code === 'ETIMEDOUT' || /timeout/i.test(msg)) cause = 'timeout';
    else if (code === 'ECONNREFUSED') cause = 'refused';
    else if (['ECONNRESET', 'EHOSTUNREACH', 'ENETUNREACH', 'EPIPE', 'ENOTFOUND'].includes(code)) cause = code === 'ENOTFOUND' ? 'dns' : 'network';
    else if (/CERT|SSL|TLS|self.signed|altname|UNABLE_TO_VERIFY/i.test(code + ' ' + msg)) cause = 'ssl';
    return { ok: false, state: 'down', statusCode: null, responseMs: ms, cause, detail: `${code || ''} ${msg}`.trim().slice(0, 300) };
  }
}

// ---------- Traitement d'un projet ----------
function fmtDuration(ms: number) {
  const m = Math.round(ms / 60000);
  if (m < 60) return `${Math.max(1, m)} min`;
  const h = Math.floor(m / 60);
  return `${h} h ${String(m % 60).padStart(2, '0')}`;
}

async function processProject(p: any, confirm = true): Promise<CheckResult> {
  let r = await checkUrl(p.url);
  if (r.state === 'down' && confirm) {
    await sleep(20000);
    r = await checkUrl(p.url);
  }

  await pool.query(
    `INSERT INTO monitor_checks (project_id, ok, state, status_code, response_ms, cause, detail) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [p.id, r.ok, r.state, r.statusCode, r.responseMs, r.cause, r.detail]
  );
  await pool.query(
    `UPDATE projects SET server_status = $1 WHERE id = $2`,
    [JSON.stringify({
      status: r.state === 'down' ? 'inactive' : 'active',
      state: r.state,
      responseTime: r.responseMs,
      httpStatus: r.statusCode,
      cause: r.cause,
      checkedAt: new Date().toISOString(),
    }), p.id]
  );

  const open = (await pool.query(
    `SELECT * FROM monitor_incidents WHERE project_id = $1 AND resolved_at IS NULL ORDER BY started_at DESC`, [p.id]
  )).rows;
  const openDown = open.find((i: any) => i.kind === 'down');
  const openDeg = open.find((i: any) => i.kind === 'degraded');
  const who = `<b>${escapeHtml(p.customer_name || 'Client')}</b> · ${escapeHtml(p.domain || p.url)}`;

  if (r.state === 'down') {
    if (openDeg) await pool.query(`UPDATE monitor_incidents SET resolved_at = NOW() WHERE id = $1`, [openDeg.id]);
    if (!openDown) {
      await pool.query(
        `INSERT INTO monitor_incidents (project_id, kind, cause, detail, notified) VALUES ($1,'down',$2,$3,true)`,
        [p.id, r.cause || 'unknown', r.detail]
      );
      await sendTelegram(
        `🔴 <b>Site en panne</b>\n${who}\n${escapeHtml(normalizeUrl(p.url))}\n\n` +
        `<b>Cause :</b> ${escapeHtml(CAUSES[r.cause || 'unknown'])}\n` +
        (r.detail ? `<i>${escapeHtml(r.detail)}</i>\n` : '') +
        `\n💡 ${escapeHtml(ADVICE[r.cause || 'unknown'])}\n\n<i>Confirmé par 2 vérifications à 20 s d'intervalle.</i>`
      );
    } else if (openDown.cause !== r.cause) {
      await pool.query(`UPDATE monitor_incidents SET cause = $1, detail = $2 WHERE id = $3`, [r.cause || 'unknown', r.detail, openDown.id]);
    }
    return r;
  }

  if (openDown) {
    await pool.query(`UPDATE monitor_incidents SET resolved_at = NOW() WHERE id = $1`, [openDown.id]);
    const dur = Date.now() - new Date(openDown.started_at).getTime();
    await sendTelegram(
      `✅ <b>Site rétabli</b>\n${who}\nPanne de <b>${fmtDuration(dur)}</b> (${escapeHtml(CAUSES[openDown.cause] || openDown.cause)}).` +
      (r.responseMs ? `\nTemps de réponse : ${(r.responseMs / 1000).toFixed(1)} s` : '')
    );
  }

  if (r.state === 'degraded') {
    // alerte seulement si le problème dure (3 vérifications de suite)
    if (!openDeg) {
      const last = await pool.query(
        `SELECT state FROM monitor_checks WHERE project_id = $1 ORDER BY checked_at DESC LIMIT 3`, [p.id]
      );
      if (last.rows.length === 3 && last.rows.every((x: any) => x.state === 'degraded')) {
        await pool.query(
          `INSERT INTO monitor_incidents (project_id, kind, cause, detail, notified) VALUES ($1,'degraded',$2,$3,true)`,
          [p.id, r.cause || 'unknown', r.detail]
        );
        await sendTelegram(
          `🟠 <b>Site dégradé</b>\n${who}\n<b>Problème :</b> ${escapeHtml(CAUSES[r.cause || 'unknown'])}` +
          (r.detail ? ` (${escapeHtml(r.detail)})` : '') + `\n\n💡 ${escapeHtml(ADVICE[r.cause || 'unknown'])}`
        );
      }
    }
  } else if (openDeg) {
    await pool.query(`UPDATE monitor_incidents SET resolved_at = NOW() WHERE id = $1`, [openDeg.id]);
  }
  return r;
}

const PROJECTS_SQL = `
  SELECT p.id, p.url, p.domain, c.name AS customer_name
  FROM projects p LEFT JOIN customers c ON c.id = p.customer_id
  WHERE p.status = 'active' AND COALESCE(c.is_active_client, true) = true`;

let cycleRunning = false;
export async function runMonitorCycle() {
  if (cycleRunning) return;
  cycleRunning = true;
  try {
    const projects = (await pool.query(PROJECTS_SQL)).rows;
    let i = 0;
    const worker = async () => {
      while (i < projects.length) {
        const p = projects[i++];
        try { await processProject(p); }
        catch (e: any) { console.error(`Monitor ${p.domain}:`, e.message); }
      }
    };
    await Promise.all(Array.from({ length: Math.min(6, projects.length) }, worker));
  } finally {
    cycleRunning = false;
  }
}

export async function checkProjectNow(projectId: number) {
  const p = (await pool.query(`${PROJECTS_SQL.replace("WHERE p.status = 'active' AND COALESCE(c.is_active_client, true) = true", 'WHERE p.id = $1')}`, [projectId])).rows[0];
  if (!p) throw new Error('Projet introuvable');
  return processProject(p, false);
}

// ---------- Veille quotidienne : SSL + nom de domaine ----------
const SECOND_LEVEL = /\.(co|org|net|ac|gov|muni|k12|com|edu)\.(il|uk|za|jp|nz|au|br|in)$/i;
export function registrableDomain(host: string) {
  const h = host.replace(/^www\./i, '').toLowerCase();
  const parts = h.split('.');
  return SECOND_LEVEL.test(h) ? parts.slice(-3).join('.') : parts.slice(-2).join('.');
}

async function domainExpiry(domain: string): Promise<string | null> {
  try {
    const r = await axios.get(`https://rdap.org/domain/${domain}`, { timeout: 15000, maxRedirects: 5, headers: { Accept: 'application/rdap+json' } });
    const ev = (r.data?.events || []).find((e: any) => /expiration/i.test(e.eventAction));
    return ev?.eventDate || null;
  } catch {
    return null; // certaines extensions (.co.il…) ne publient pas cette information
  }
}

export async function runDailyWatch() {
  const projects = (await pool.query(PROJECTS_SQL)).rows;
  const domains: Record<string, any> = (await getSetting('domains')) || {};
  const warnings: string[] = [];
  const seen = new Set<string>();

  for (const p of projects) {
    const url = normalizeUrl(p.url);
    try {
      const ssl = await checkSSLCertificate(url);
      await pool.query(`UPDATE projects SET ssl_data = $1 WHERE id = $2`, [JSON.stringify(ssl), p.id]);
      if (ssl.hasSSL && typeof ssl.daysUntilExpiry === 'number' && ssl.daysUntilExpiry <= 14) {
        warnings.push(`🔐 <b>${escapeHtml(p.customer_name || '')}</b> · ${escapeHtml(p.domain)} : certificat SSL ${ssl.daysUntilExpiry <= 0 ? '<b>expiré</b>' : `expire dans <b>${ssl.daysUntilExpiry} j</b>`}`);
      }
    } catch { /* ignore */ }

    let host = '';
    try { host = new URL(url).hostname; } catch { continue; }
    const d = registrableDomain(host);
    if (seen.has(d)) continue;
    seen.add(d);
    const exp = await domainExpiry(d);
    domains[d] = { expires: exp, checkedAt: new Date().toISOString() };
    if (exp) {
      const days = Math.floor((new Date(exp).getTime() - Date.now()) / 86400000);
      if (days <= 30) warnings.push(`🌐 <b>${escapeHtml(d)}</b> : le nom de domaine ${days <= 0 ? '<b>a expiré</b>' : `expire dans <b>${days} j</b>`}`);
    }
  }
  await setSetting('domains', domains);
  await pool.query(`DELETE FROM monitor_checks WHERE checked_at < NOW() - INTERVAL '40 days'`);
  if (warnings.length) await sendTelegram(`☀️ <b>Veille du matin</b>\n\n${warnings.join('\n')}`);
  return warnings;
}

// ---------- Démarrage ----------
export function startMonitoring() {
  if (process.env.MONITOR_DISABLED === '1') {
    console.log('🛰️  Surveillance désactivée (MONITOR_DISABLED=1)');
    return;
  }
  const every = Math.max(60, Number(process.env.MONITOR_INTERVAL_SECONDS || 120)) * 1000;
  setTimeout(() => runMonitorCycle().catch((e) => console.error('Monitor:', e)), 20000);
  setInterval(() => runMonitorCycle().catch((e) => console.error('Monitor:', e)), every);
  cron.schedule('0 9 * * *', () => { runDailyWatch().catch((e) => console.error('Veille:', e)); }, { timezone: 'Asia/Jerusalem' });
  console.log(`🛰️  Surveillance des sites : toutes les ${every / 1000} s, veille SSL/domaines à 09:00`);
}
