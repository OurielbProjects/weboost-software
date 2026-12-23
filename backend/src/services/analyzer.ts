import axios from 'axios';
import https from 'https';
import { TLSSocket } from 'tls';
import { pool } from '../database/connection';

// Configuration PageSpeed Insights API
const PAGESPEED_API_KEY = process.env.PAGESPEED_API_KEY || '';
const PAGESPEED_API_URL = process.env.PAGESPEED_API_URL || 'https://www.googleapis.com/pagespeedonline/v5/runPagespeed';

// Coupe une promesse trop longue : une analyse bloquée ne doit jamais figer toute la file
export function withTimeout<T>(p: Promise<T>, ms: number, label = 'opération'): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${label} : délai dépassé (${Math.round(ms / 1000)} s)`)), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

const ms = (a: any) => (typeof a?.numericValue === 'number' ? a.numericValue : null);

// Analyse Lighthouse complète via PageSpeed Insights (gratuit, aucune IA).
// Renvoie les notes, les signaux web essentiels, une capture de la page d'accueil et les conseils (en français).
export async function runLighthouse(url: string, strategy: 'mobile' | 'desktop' = 'mobile', apiKey?: string): Promise<any> {
  const key = apiKey || PAGESPEED_API_KEY;
  const qs = new URLSearchParams({ url: /^https?:\/\//i.test(url) ? url : `https://${url}`, strategy, locale: 'fr' });
  if (key) qs.set('key', key); // sans clé, l'API fonctionne avec un quota réduit
  for (const c of ['performance', 'accessibility', 'best-practices', 'seo']) qs.append('category', c);
  const response = await axios.get(`${PAGESPEED_API_URL}?${qs.toString()}`, { timeout: 90000 });

  const lh = response.data.lighthouseResult;
  const cat = lh.categories || {};
  const a = lh.audits || {};
  const sc = (k: string) => Math.round((cat[k]?.score || 0) * 100);
  const performance = sc('performance'), accessibility = sc('accessibility'), bestPractices = sc('best-practices'), seo = sc('seo');

  // Conseils : opportunités chiffrées d'abord, puis les audits ratés les plus importants
  const refs: Record<string, { weight: number; group: string }> = {};
  const METRICS = new Set(['first-contentful-paint', 'largest-contentful-paint', 'total-blocking-time', 'cumulative-layout-shift', 'speed-index', 'interactive', 'max-potential-fid', 'first-meaningful-paint']);
  for (const [cid, c] of Object.entries<any>(cat)) {
    for (const r of c.auditRefs || []) {
      if (r.group === 'metrics' || METRICS.has(r.id)) continue; // les mesures ne sont pas des conseils
      if (!refs[r.id] || r.weight > refs[r.id].weight) refs[r.id] = { weight: r.weight || 0, group: cid };
    }
  }
  const advice: any[] = [];
  for (const [id, au] of Object.entries<any>(a)) {
    if (au.score === null || au.score === undefined || au.score >= 0.9 || METRICS.has(id)) continue;
    if (['manual', 'notApplicable', 'informative'].includes(au.scoreDisplayMode)) continue;
    const ref = refs[id];
    const savingsMs = au.details?.overallSavingsMs || au.metricSavings?.LCP || 0;
    const savingsKb = au.details?.overallSavingsBytes ? Math.round(au.details.overallSavingsBytes / 1024) : 0;
    if (!ref && !savingsMs && !savingsKb) continue;
    advice.push({
      id,
      title: au.title,
      detail: String(au.displayValue || ''),
      category: ref?.group || 'performance',
      savingsMs: Math.round(savingsMs) || 0,
      savingsKb,
      impact: (savingsMs || 0) / 100 + savingsKb / 100 + (ref?.weight || 0) * (1 - (au.score || 0)) * 0.6,
    });
  }
  advice.sort((x, y) => y.impact - x.impact);

  return {
    strategy,
    score: Math.round(performance * 0.4 + accessibility * 0.2 + bestPractices * 0.2 + seo * 0.2),
    performance, accessibility, bestPractices, seo,
    metrics: {
      fcp: ms(a['first-contentful-paint']),
      lcp: ms(a['largest-contentful-paint']),
      tbt: ms(a['total-blocking-time']),
      cls: a['cumulative-layout-shift']?.numericValue ?? null,
      si: ms(a['speed-index']),
      tti: ms(a['interactive']),
      ttfb: ms(a['server-response-time']),
      bytes: a['total-byte-weight']?.numericValue ? Math.round(a['total-byte-weight'].numericValue / 1024) : null,
    },
    screenshot: a['final-screenshot']?.details?.data || null, // data:image/jpeg;base64,…
    advice: advice.slice(0, 12).map(({ impact, ...rest }) => rest),
    finalUrl: lh.finalDisplayedUrl || lh.finalUrl || url,
    runWarnings: (lh.runWarnings || []).slice(0, 3),
    fetchedAt: new Date().toISOString(),
  };
}

// Version courte (mobile) pour la note de santé des projets
export function perfFromLighthouse(r: any) {
  return {
    score: r.score,
    performance: r.performance,
    accessibility: r.accessibility,
    bestPractices: r.bestPractices,
    seo: r.seo,
    loadTime: r.metrics.fcp ? Math.round(r.metrics.fcp / 1000) : 0,
    timeToInteractive: r.metrics.tti ? Math.round(r.metrics.tti / 1000) : 0,
    totalBlockingTime: Math.round(r.metrics.tbt || 0),
    pageSize: r.metrics.bytes || 0,
    timestamp: r.fetchedAt,
  };
}

export async function analyzeSitePerformance(url: string, apiKey?: string): Promise<any> {
  try {
    return perfFromLighthouse(await runLighthouse(url, 'mobile', apiKey));
  } catch (error: any) {
    console.error('Error analyzing site performance:', error.response?.data?.error?.message || error.message);
    return null;
  }
}

// Fonction pour vérifier si un lien est un endpoint WordPress à ignorer (exportée pour utilisation ailleurs)
export function isWordPressEndpoint(linkUrl: string): boolean {
  try {
    const url = new URL(linkUrl);
    const pathname = url.pathname;
    const fullPath = url.pathname + url.search; // Inclure les paramètres de requête
    
    // Patterns WordPress à ignorer (endpoints système du CMS)
    // Ces endpoints font partie du système WordPress et ne doivent pas être considérés comme des liens cassés
    const wordpressPatterns = [
      /\/xmlrpc\.php/i,                    // xmlrpc.php avec ou sans paramètres (API XML-RPC)
      /\/wp-json/i,                        // API REST WordPress
      /\/wp-login\.php/i,                  // Page de connexion WordPress
      /\/wp-admin/i,                       // Administration WordPress
    ];
    
    // Vérifier sur le pathname et le chemin complet avec paramètres
    return wordpressPatterns.some(pattern => pattern.test(pathname) || pattern.test(fullPath));
  } catch (error) {
    // Si l'URL est invalide, vérifier quand même sur la chaîne brute
    const wordpressPatterns = [
      /\/xmlrpc\.php/i,
      /\/wp-json/i,
      /\/wp-login\.php/i,
      /\/wp-admin/i,
    ];
    return wordpressPatterns.some(pattern => pattern.test(linkUrl));
  }
}

// Fonction pour vérifier si un lien est mal formé et doit être ignoré (exportée pour utilisation ailleurs)
export function isMalformedLink(linkUrl: string, baseUrl: string): boolean {
  try {
    // Vérifier les liens avec double slash dans le pathname (ex: //fonts.googleapis.com)
    // Cela crée des liens mal formés comme https://weboost-il.com//fonts.googleapis.com
    if (linkUrl.match(/https?:\/\/[^\/]+\/\/[^\/]/)) {
      return true;
    }
    
    // Vérifier les liens qui contiennent des domaines externes mal construits dans le pathname
    // Exemple: https://weboost-il.com//fonts.googleapis.com
    const url = new URL(linkUrl);
    const baseUrlObj = new URL(baseUrl);
    
    // Si le pathname commence par // suivi d'un nom de domaine (contient des points)
    // C'est probablement un lien externe mal formé
    if (url.pathname.match(/^\/\/[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/)) {
      return true;
    }
    
    // Vérifier les liens avec des caractères suspects dans le pathname
    if (url.pathname.includes('//')) {
      return true;
    }
    
    // Si le hostname est différent du hostname de base, c'est un lien externe
    // On les ignore pour l'instant (on ne vérifie que les liens internes)
    if (url.hostname !== baseUrlObj.hostname) {
      return true;
    }
    
    return false;
  } catch (error) {
    // Si l'URL est invalide, c'est probablement un lien mal formé
    return true;
  }
}

// Fonction pour vérifier les liens cassés d'un site
export async function checkBrokenLinks(url: string): Promise<any[]> {
  try {
    const brokenLinks: any[] = [];
    
    // Récupérer le contenu HTML de la page
    const response = await axios.get(url, {
      timeout: 15000,
      maxContentLength: 5 * 1024 * 1024,
      responseType: 'text',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      },
    });

    const html = response.data;
    
    // Extraire tous les liens (href)
    const linkRegex = /href=["']([^"']+)["']/gi;
    const links: string[] = [];
    let match;

    while ((match = linkRegex.exec(html)) !== null) {
      let link = match[1];
      
      // Ignorer les liens avec protocoles spéciaux (ne doivent pas être vérifiés)
      const specialProtocols = ['tel:', 'mailto:', 'sms:', 'whatsapp:', 'skype:', 'viber:', 'javascript:'];
      if (specialProtocols.some(protocol => link.toLowerCase().startsWith(protocol))) {
        continue;
      }
      
      // Ignorer les ancres (liens vers des sections de la même page)
      if (link.startsWith('#')) {
        continue;
      }
      
      // Convertir les liens relatifs en absolus
      if (link.startsWith('/')) {
        const urlObj = new URL(url);
        link = `${urlObj.protocol}//${urlObj.host}${link}`;
      } else if (!link.startsWith('http')) {
        const urlObj = new URL(url);
        link = `${urlObj.protocol}//${urlObj.host}/${link}`;
      }

      // Ignorer les liens externes pour l'instant (optionnel)
      if (link.startsWith(url) || link.startsWith(new URL(url).origin)) {
        links.push(link);
      }
    }

    // Vérifier chaque lien
    for (const link of Array.from(new Set(links)).slice(0, 50)) { // Limiter à 50 liens pour éviter les timeouts
      // Ignorer les endpoints WordPress (système CMS)
      if (isWordPressEndpoint(link)) {
        continue;
      }
      
      // Ignorer les liens mal formés
      if (isMalformedLink(link, url)) {
        continue;
      }
      
      try {
        let linkResponse = await axios.head(link, {
          timeout: 8000,
          maxRedirects: 5,
          validateStatus: (status) => status < 500, // Accepter les codes < 500
        });
        // HEAD refusé par certains serveurs : on confirme avec GET avant de déclarer le lien cassé
        if (linkResponse.status === 405 || linkResponse.status === 403) {
          linkResponse = await axios.get(link, { timeout: 8000, maxRedirects: 5, maxContentLength: 3 * 1024 * 1024, validateStatus: (st) => st < 500 });
        }

        // Ignorer les codes 403 pour les endpoints WordPress (même si le pattern n'a pas matché)
        if (linkResponse.status === 403 && isWordPressEndpoint(link)) {
          continue;
        }

        if (linkResponse.status >= 400) {
          brokenLinks.push({
            url: link,
            status: linkResponse.status,
            error: `HTTP ${linkResponse.status}`,
            checkedAt: new Date().toISOString(),
          });
        }
      } catch (error: any) {
        // Ignorer les erreurs pour les endpoints WordPress
        if (isWordPressEndpoint(link)) {
          continue;
        }
        
        brokenLinks.push({
          url: link,
          status: 0,
          error: error.message || 'Erreur de connexion',
          checkedAt: new Date().toISOString(),
        });
      }
    }

    return brokenLinks;
  } catch (error: any) {
    console.error('Error checking broken links:', error.message);
    return [];
  }
}

// Fonction pour vérifier si un lien utilise un protocole spécial à ignorer
function isSpecialProtocolLink(linkUrl: string): boolean {
  const specialProtocols = ['tel:', 'mailto:', 'sms:', 'whatsapp:', 'skype:', 'viber:', 'javascript:'];
  const lowerLink = linkUrl.toLowerCase();
  
  // Vérifier les protocoles spéciaux
  if (specialProtocols.some(protocol => lowerLink.startsWith(protocol))) {
    return true;
  }
  
  // Ignorer les ancres
  if (linkUrl.startsWith('#')) {
    return true;
  }
  
  return false;
}

// Fonction utilitaire pour filtrer les liens cassés existants (pour nettoyer la base de données)
export function filterBrokenLinks(brokenLinks: any[], baseUrl: string): any[] {
  if (!Array.isArray(brokenLinks)) {
    return [];
  }
  
  return brokenLinks.filter((link) => {
    const linkUrl = typeof link === 'string' ? link : link.url;
    if (!linkUrl) {
      return false;
    }
    
    // Ignorer les protocoles spéciaux (tel:, mailto:, etc.)
    if (isSpecialProtocolLink(linkUrl)) {
      return false;
    }
    
    // Ignorer les endpoints WordPress
    if (isWordPressEndpoint(linkUrl)) {
      return false;
    }
    
    // Ignorer les liens mal formés
    if (isMalformedLink(linkUrl, baseUrl)) {
      return false;
    }
    
    return true;
  });
}

// Vérifie le certificat SSL d'un site
export async function checkSSLCertificate(url: string): Promise<any> {
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
  try {
    const urlObj = new URL(url);

    if (urlObj.protocol !== 'https:') {
      // l'adresse enregistrée est en http:// : on vérifie quand même si le site répond en HTTPS
      const viaHttps = await checkSSLCertificate(`https://${urlObj.host}/`);
      if (viaHttps.hasSSL) return viaHttps;
      return {
        hasSSL: false,
        valid: false,
        error: 'Site non sécurisé (HTTP uniquement)',
        checkedAt: new Date().toISOString(),
      };
    }

    return new Promise((resolve) => {
      const req = https.request(
        {
          hostname: urlObj.hostname,
          port: 443,
          path: '/',
          method: 'HEAD',
          rejectUnauthorized: false,
          timeout: 10000,
        },
        (res) => {
          const socket = res.socket as TLSSocket;
          res.resume();

          if (!socket || typeof socket.getPeerCertificate !== 'function') {
            resolve({
              hasSSL: true,
              valid: false,
              error: 'Impossible de lire le certificat',
              checkedAt: new Date().toISOString(),
            });
            return;
          }

          const cert = socket.getPeerCertificate();

          if (!cert || !cert.valid_to) {
            resolve({
              hasSSL: true,
              valid: false,
              error: 'Certificat non disponible',
              checkedAt: new Date().toISOString(),
            });
            return;
          }

          const expiryDate = new Date(cert.valid_to);
          const now = new Date();
          const daysUntilExpiry = Math.floor(
            (expiryDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)
          );

          resolve({
            hasSSL: true,
            valid: daysUntilExpiry > 0,
            expiryDate: expiryDate.toISOString(),
            daysUntilExpiry,
            issuer: cert.issuer?.O || cert.issuer?.CN || 'Inconnu',
            subject: cert.subject?.CN || urlObj.hostname,
            checkedAt: new Date().toISOString(),
          });
        }
      );

      req.on('error', (err: Error) => {
        resolve({
          hasSSL: false,
          valid: false,
          error: err.message,
          checkedAt: new Date().toISOString(),
        });
      });

      req.on('timeout', () => {
        req.destroy();
        resolve({
          hasSSL: false,
          valid: false,
          error: 'Timeout',
          checkedAt: new Date().toISOString(),
        });
      });

      req.end();
    });
  } catch (error: any) {
    return {
      hasSSL: false,
      valid: false,
      error: error.message,
      checkedAt: new Date().toISOString(),
    };
  }
}

// Fonction pour vérifier le statut du serveur
export async function checkServerStatus(url: string): Promise<any> {
  try {
    const startTime = Date.now();
    
    const opts = { timeout: 15000, maxRedirects: 5, validateStatus: () => true, headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 WeboostMonitor' } };
    let response = await axios.head(url, opts);
    // beaucoup de serveurs refusent HEAD (405/403) : on confirme avec un vrai GET
    if (response.status >= 400) response = await axios.get(url, { ...opts, maxContentLength: 5 * 1024 * 1024, responseType: 'text' });

    const responseTime = Date.now() - startTime;
    const isActive = response.status >= 200 && response.status < 400;

    return {
      status: isActive ? 'active' : 'inactive',
      responseTime: responseTime,
      httpStatus: response.status,
      checkedAt: new Date().toISOString(),
    };
  } catch (error: any) {
    return {
      status: 'inactive',
      responseTime: 0,
      httpStatus: 0,
      error: error.message || 'Erreur de connexion',
      checkedAt: new Date().toISOString(),
    };
  }
}

// Fonction pour mettre à jour les données d'un projet
export interface UpdateOptions {
  // 'auto' : PageSpeed seulement si la dernière mesure a plus de 20 h ; 'force' : toujours ; 'skip' : jamais
  pagespeed?: 'auto' | 'force' | 'skip';
  // mesure déjà faite (check du matin) : évite un second appel PageSpeed
  perf?: any;
}

export async function updateProjectData(projectId: number, opts: UpdateOptions = {}) {
  const mode = opts.pagespeed || 'force';
  try {
    // Récupérer le projet avec les clés API du client
    const projectResult = await pool.query(
      `SELECT p.*, c.api_keys as customer_api_keys
       FROM projects p
       LEFT JOIN customers c ON p.customer_id = c.id
       WHERE p.id = $1`,
      [projectId]
    );

    if (projectResult.rows.length === 0) {
      throw new Error('Projet non trouvé');
    }

    const project = projectResult.rows[0];
    const url = project.url;

    // Récupérer la clé PageSpeed du client si disponible
    let pagespeedKey: string | undefined;
    if (project.customer_api_keys) {
      const apiKeys = typeof project.customer_api_keys === 'string' 
        ? JSON.parse(project.customer_api_keys) 
        : project.customer_api_keys;
      
      if (Array.isArray(apiKeys)) {
        const pagespeedKeyObj = apiKeys.find((k: any) => k.type === 'pagespeed');
        if (pagespeedKeyObj && pagespeedKeyObj.key) {
          pagespeedKey = pagespeedKeyObj.key;
        }
      }
    }

    console.log(`🔍 Analyse du projet ${project.domain} (${url})...`);

    // Analyser les performances, liens cassés, statut serveur et SSL en parallèle
    // PageSpeed peut échouer ponctuellement : on garde alors la dernière mesure connue
    const previousPerf = project.performance_data && project.performance_data.score !== undefined ? project.performance_data : null;
    const prevAge = previousPerf?.timestamp ? Date.now() - new Date(previousPerf.timestamp).getTime() : Infinity;
    const needPerf = !opts.perf && (mode === 'force' || (mode === 'auto' && prevAge > 20 * 3600 * 1000));
    const safe = <T,>(p: Promise<T>, msLimit: number, fallback: T, label: string) =>
      withTimeout(p, msLimit, label).catch((e) => { console.warn(`   ⚠️ ${project.domain} — ${e.message}`); return fallback; });
    const [freshPerformance, brokenLinks, serverStatus, sslData] = await Promise.all([
      opts.perf ? Promise.resolve(opts.perf) : needPerf ? safe(analyzeSitePerformance(url, pagespeedKey), 100000, null, 'PageSpeed') : Promise.resolve(null),
      safe(checkBrokenLinks(url), 90000, [] as any[], 'liens'),
      safe(checkServerStatus(url), 20000, { status: 'inactive', responseTime: 0, httpStatus: 0, error: 'Délai dépassé', checkedAt: new Date().toISOString() } as any, 'serveur'),
      safe(checkSSLCertificate(url), 25000, { hasSSL: false, valid: false, error: 'Délai dépassé', checkedAt: new Date().toISOString() } as any, 'SSL'),
    ]);

    // Calculer le score de santé
    const performanceData = freshPerformance || previousPerf;
    let healthScore = performanceData ? performanceData.score : 100;

    if (brokenLinks.length > 0) {
      healthScore = Math.max(0, healthScore - brokenLinks.length * 2);
    }
    if (serverStatus.status !== 'active') {
      healthScore = Math.max(0, healthScore - 20);
    }
    if (sslData.hasSSL && sslData.daysUntilExpiry !== undefined && sslData.daysUntilExpiry < 14) {
      healthScore = Math.max(0, healthScore - 10);
    }

    // Générer les alertes
    const alerts: any[] = [];

    if (brokenLinks.length > 0) {
      alerts.push({
        type: 'broken_links',
        message: `${brokenLinks.length} lien(s) cassé(s) détecté(s)`,
        severity: 'high',
        count: brokenLinks.length,
        createdAt: new Date().toISOString(),
      });
    }

    if (serverStatus.status !== 'active') {
      alerts.push({
        type: 'server_down',
        message: 'Serveur inaccessible',
        severity: 'critical',
        createdAt: new Date().toISOString(),
      });
    }

    if (performanceData && performanceData.performance < 50) {
      alerts.push({
        type: 'low_performance',
        message: `Performance faible (${performanceData.performance}/100)`,
        severity: 'medium',
        createdAt: new Date().toISOString(),
      });
    }

    if (!sslData.hasSSL) {
      alerts.push({
        type: 'no_ssl',
        message: 'Site non sécurisé — pas de certificat HTTPS',
        severity: 'high',
        createdAt: new Date().toISOString(),
      });
    } else if (sslData.daysUntilExpiry !== undefined && sslData.daysUntilExpiry < 30) {
      alerts.push({
        type: 'ssl_expiring',
        message:
          sslData.daysUntilExpiry <= 0
            ? 'Certificat SSL expiré !'
            : `Certificat SSL expire dans ${sslData.daysUntilExpiry} jour(s)`,
        severity: sslData.daysUntilExpiry <= 0 ? 'critical' : sslData.daysUntilExpiry < 7 ? 'high' : 'medium',
        createdAt: new Date().toISOString(),
      });
    }

    // Mettre à jour le projet dans la base de données
    await pool.query(
      `UPDATE projects SET
        health_score = $1,
        performance_data = $2,
        broken_links = $3,
        server_status = $4,
        alerts = $5,
        ssl_data = $6,
        last_analyzed_at = CURRENT_TIMESTAMP,
        updated_at = CURRENT_TIMESTAMP
        WHERE id = $7`,
      [
        healthScore,
        JSON.stringify(performanceData || {}),
        JSON.stringify(brokenLinks),
        JSON.stringify(serverStatus),
        JSON.stringify(alerts),
        JSON.stringify(sslData),
        projectId,
      ]
    );

    // Sauvegarder un snapshot pour l'historique
    await pool.query(
      `INSERT INTO project_snapshots (
        project_id, health_score, performance_score, accessibility_score,
        seo_score, best_practices_score, broken_links_count,
        server_status, response_time, ssl_valid, ssl_days_until_expiry
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        projectId,
        healthScore,
        performanceData?.performance ?? null,
        performanceData?.accessibility ?? null,
        performanceData?.seo ?? null,
        performanceData?.bestPractices ?? null,
        brokenLinks.length,
        serverStatus.status || 'unknown',
        serverStatus.responseTime ?? null,
        sslData.valid ?? false,
        sslData.daysUntilExpiry ?? null,
      ]
    );

    // Supprimer les snapshots de plus de 30 jours
    await pool.query(
      `DELETE FROM project_snapshots
       WHERE project_id = $1 AND recorded_at < NOW() - INTERVAL '30 days'`,
      [projectId]
    );

    console.log(`✅ Projet ${project.domain} analysé - Score: ${healthScore}/100`);

    return {
      healthScore,
      performanceData,
      brokenLinks,
      serverStatus,
      sslData,
      alerts,
    };
  } catch (error: any) {
    console.error(`❌ Erreur lors de l'analyse du projet ${projectId}:`, error.message);
    throw error;
  }
}

