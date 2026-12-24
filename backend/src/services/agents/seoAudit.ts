import axios from 'axios';
import * as cheerio from 'cheerio';
import { pool } from '../../database/connection';

// Audit SEO « on-page » d'un site : page d'accueil + pages du sitemap (12 max).
// Lecture seule, aucun appel payant. Résultat gardé 3 jours pour ne pas recharger les sites tous les jours.

export async function migrateSeo() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS seo_audits (
      id SERIAL PRIMARY KEY,
      project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      data JSONB
    )`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_seo_audits_project ON seo_audits(project_id, created_at DESC)`);
}

const UA = 'Mozilla/5.0 (compatible; WeboostSEO/1.0; +https://weboost-il.com)';
const http = axios.create({ timeout: 15000, maxRedirects: 5, maxContentLength: 6 * 1024 * 1024, responseType: 'text', validateStatus: () => true, headers: { 'User-Agent': UA, 'Accept-Language': 'fr,he;q=0.8,en;q=0.6' } });

const clean = (s: string | undefined | null) => (s || '').replace(/\s+/g, ' ').trim();

function auditPage(url: string, status: number, html: string) {
  const $ = cheerio.load(html);
  $('script,style,noscript,svg').remove();
  const title = clean($('title').first().text());
  const description = clean($('meta[name="description"]').attr('content'));
  const h1 = $('h1').map((_, e) => clean($(e).text())).get().filter(Boolean);
  const h2 = $('h2').map((_, e) => clean($(e).text())).get().filter(Boolean);
  const text = clean($('body').text());
  const words = text ? text.split(' ').length : 0;
  const imgs = $('img');
  const noAlt = imgs.filter((_, e) => !clean($(e).attr('alt'))).length;
  const robots = ($('meta[name="robots"]').attr('content') || '').toLowerCase();
  const schema: string[] = [];
  $('script[type="application/ld+json"]').each((_, e) => {
    try {
      const j = JSON.parse($(e).html() || '{}');
      const items = Array.isArray(j) ? j : j['@graph'] || [j];
      for (const it of items) if (it?.['@type']) schema.push(String(it['@type']));
    } catch { /* ignore */ }
  });
  const host = (() => { try { return new URL(url).host; } catch { return ''; } })();
  const links = $('a[href]').map((_, e) => $(e).attr('href') || '').get();
  const internal = links.filter((h) => h.startsWith('/') || h.includes(host)).length;

  const issues: string[] = [];
  if (status >= 400) issues.push(`Page en erreur (HTTP ${status})`);
  if (!title) issues.push('Pas de balise <title>');
  else if (title.length < 25) issues.push(`Titre trop court (${title.length} caractères)`);
  else if (title.length > 65) issues.push(`Titre trop long (${title.length} caractères, coupé dans Google)`);
  if (!description) issues.push('Pas de meta description');
  else if (description.length < 70) issues.push(`Meta description courte (${description.length} car.)`);
  else if (description.length > 165) issues.push(`Meta description trop longue (${description.length} car.)`);
  if (h1.length === 0) issues.push('Aucun H1');
  if (h1.length > 1) issues.push(`${h1.length} H1 sur la page (un seul conseillé)`);
  if (h2.length === 0 && words > 150) issues.push('Aucun H2 : texte non structuré');
  if (words < 250) issues.push(`Peu de texte (${words} mots)`);
  if (noAlt) issues.push(`${noAlt} image(s) sans texte alternatif`);
  if (robots.includes('noindex')) issues.push('Page en noindex : invisible dans Google');
  if (!$('link[rel="canonical"]').attr('href')) issues.push('Pas de balise canonical');
  if (!$('meta[property="og:image"]').attr('content')) issues.push("Pas d'image de partage (og:image)");

  return {
    url,
    status,
    title,
    title_len: title.length,
    description,
    description_len: description.length,
    h1,
    h2: h2.slice(0, 8),
    h2_count: h2.length,
    words,
    images: imgs.length,
    images_sans_alt: noAlt,
    lang: $('html').attr('lang') || null,
    canonical: $('link[rel="canonical"]').attr('href') || null,
    noindex: robots.includes('noindex'),
    hreflang: $('link[rel="alternate"][hreflang]').map((_, e) => $(e).attr('hreflang')).get(),
    schema: Array.from(new Set(schema)),
    liens_internes: internal,
    issues,
  };
}

async function sitemapUrls(origin: string): Promise<string[]> {
  const tryGet = async (u: string) => { const r = await http.get(u).catch(() => null); return r && r.status < 400 ? String(r.data) : ''; };
  let xml = await tryGet(`${origin}/sitemap.xml`);
  if (!xml) xml = await tryGet(`${origin}/sitemap_index.xml`);
  if (!xml) xml = await tryGet(`${origin}/wp-sitemap.xml`);
  if (!xml) return [];
  let locs = Array.from(xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)).map((m) => m[1]);
  // index de sitemaps : on ouvre les sous-sitemaps de pages et d'articles
  if (/<sitemapindex/i.test(xml)) {
    const subs = locs.filter((u) => /page|post|product|article/i.test(u)).slice(0, 3);
    const nested: string[] = [];
    for (const s of subs.length ? subs : locs.slice(0, 2)) {
      const x = await tryGet(s);
      nested.push(...Array.from(x.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)).map((m) => m[1]));
    }
    locs = nested;
  }
  return locs.filter((u) => !/\.(jpg|jpeg|png|webp|gif|pdf|xml)$/i.test(u));
}

export async function auditSite(rawUrl: string, maxPages = 12) {
  const start = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
  const origin = new URL(start).origin;
  const home = await http.get(start);
  const pages = [auditPage(start, home.status, String(home.data || ''))];
  const robotsTxt = await http.get(`${origin}/robots.txt`).catch(() => null);
  const robotsBody = robotsTxt && robotsTxt.status < 400 ? String(robotsTxt.data) : '';
  const urls = (await sitemapUrls(origin)).filter((u) => u.replace(/\/$/, '') !== start.replace(/\/$/, ''));
  for (const u of urls.slice(0, maxPages - 1)) {
    const r = await http.get(u).catch(() => null);
    if (r) pages.push(auditPage(u, r.status, String(r.data || '')));
  }
  // doublons de titres / descriptions
  const dup = (k: 'title' | 'description') => {
    const seen: Record<string, number> = {};
    for (const p of pages) if (p[k]) seen[p[k]] = (seen[p[k]] || 0) + 1;
    return Object.entries(seen).filter(([, n]) => n > 1).map(([v, n]) => `${n} pages : « ${v.slice(0, 70)} »`);
  };
  const siteIssues: string[] = [];
  if (!urls.length) siteIssues.push('Pas de sitemap.xml trouvé');
  if (!robotsBody) siteIssues.push('Pas de robots.txt');
  else if (/disallow:\s*\/\s*$/im.test(robotsBody) && /user-agent:\s*\*/i.test(robotsBody)) siteIssues.push('robots.txt bloque tout le site !');
  if (!start.startsWith('https')) siteIssues.push('Site en http (pas en https)');
  const dt = dup('title'), dd = dup('description');
  if (dt.length) siteIssues.push(`Titres en double : ${dt.slice(0, 3).join(' ; ')}`);
  if (dd.length) siteIssues.push(`Descriptions en double : ${dd.slice(0, 3).join(' ; ')}`);

  return {
    site: origin,
    pages_dans_sitemap: urls.length,
    pages_analysees: pages.length,
    problemes_site: siteIssues,
    pages,
    audited_at: new Date().toISOString(),
  };
}

// Dernier audit d'un projet, refait s'il a plus de `maxAgeDays` jours
export async function getSeoAudit(projectId: number, url: string, maxAgeDays = 3) {
  const last = (await pool.query(`SELECT data, created_at FROM seo_audits WHERE project_id = $1 ORDER BY created_at DESC LIMIT 1`, [projectId])).rows[0];
  if (last && Date.now() - new Date(last.created_at).getTime() < maxAgeDays * 86400000) return last.data;
  try {
    const data = await auditSite(url);
    await pool.query(`INSERT INTO seo_audits (project_id, data) VALUES ($1, $2)`, [projectId, JSON.stringify(data)]);
    await pool.query(`DELETE FROM seo_audits WHERE project_id = $1 AND created_at < NOW() - INTERVAL '60 days'`, [projectId]);
    return data;
  } catch (e: any) {
    return last?.data || { error: `Audit impossible : ${e.message}` };
  }
}

// Version compacte pour l'agent (évite d'envoyer trop de texte à l'IA)
export function compactAudit(a: any) {
  if (!a || a.error) return a;
  return {
    site: a.site,
    pages_dans_sitemap: a.pages_dans_sitemap,
    problemes_site: a.problemes_site,
    pages: (a.pages || []).map((p: any) => ({
      url: p.url, titre: p.title, desc: p.description ? `${p.description.slice(0, 120)}${p.description.length > 120 ? '…' : ''}` : '',
      h1: p.h1.slice(0, 2), h2: p.h2.slice(0, 5), mots: p.words, lang: p.lang, schema: p.schema, problemes: p.issues,
    })),
  };
}
