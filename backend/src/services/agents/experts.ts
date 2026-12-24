import { pool } from '../../database/connection';
import { isMetaConfigured, getMetaDeepDive, isGoogleAdsConfigured, getGoogleAdsMetrics } from '../connectors/ads';
import { getSeoAudit, compactAudit } from './seoAudit';
import { upcomingOccasions, audienceOf } from './calendar';
import { askClaude, extractJson, isClaudeConfigured } from '../ai/claude';
import { recentInstagramStats, socialConnection } from '../social';

// ============================================================
//  Pôle experts : Léa (UI/UX & créa), Adam (pubs SEA), Sofia (SEO & rédaction)
//  Ils travaillent sur tous les comptes actifs (clients et projets d'Ouriel) qui ont le service concerné.
// ============================================================

export const EXPERTS = [
  { slug: 'lea', name: 'Léa', role: 'UI/UX & créa', type: 'design', color: '#e879f9', position: 3 },
  { slug: 'adam', name: 'Adam', role: 'Pubs · SEA', type: 'ads', color: '#38bdf8', position: 4 },
  { slug: 'sofia', name: 'Sofia', role: 'SEO & rédaction', type: 'seo', color: '#34d399', position: 5 },
  { slug: 'tal', name: 'Tal', role: 'Réseaux sociaux', type: 'social', color: '#fb7185', position: 6 },
];
export const EXPERT_TYPES = EXPERTS.map((e) => e.type);

const parse = (v: any, fb: any) => { if (v == null) return fb; if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch { return fb; } };

async function activeAccounts() {
  const r = await pool.query(`
    SELECT c.id, c.name, c.website_url, c.services, c.custom_fields, c.billing_currency,
           COALESCE(c.account_type, 'client') AS account_type,
           (SELECT instructions FROM agents ag WHERE ag.slug = 'client-' || c.id) AS consignes,
           COALESCE(json_agg(json_build_object('id', p.id, 'domain', p.domain, 'url', p.url)) FILTER (WHERE p.id IS NOT NULL AND p.status = 'active'), '[]') AS projects
    FROM customers c LEFT JOIN projects p ON p.customer_id = c.id
    WHERE COALESCE(c.is_active_client, true) = true
    GROUP BY c.id ORDER BY c.name`);
  return r.rows.map((c: any) => ({ ...c, services: parse(c.services, []), custom_fields: parse(c.custom_fields, {}) }));
}
const has = (c: any, ...labels: string[]) => {
  const s: string[] = Array.isArray(c.services) ? c.services : [];
  return s.length === 0 ? null : labels.some((l) => s.includes(l)); // null = services non renseignés
};
const kind = (c: any) => (c.account_type === 'internal' ? "projet d'Ouriel" : 'client');

// Échanges récents de l'équipe concernant un agent
export async function teamMessagesFor(agentId: number, limit = 20) {
  const r = await pool.query(`
    SELECT m.created_at, fa.name AS de, COALESCE(ta.name, 'toute l''équipe') AS pour, c.name AS compte, m.message
    FROM agent_memos m
    JOIN agents fa ON fa.id = m.from_agent_id
    LEFT JOIN agents ta ON ta.id = m.to_agent_id
    LEFT JOIN customers c ON c.id = m.customer_id
    WHERE (m.to_agent_id = $1 OR m.to_agent_id IS NULL) AND m.from_agent_id <> $1 AND m.created_at > NOW() - INTERVAL '7 days'
    ORDER BY m.created_at DESC LIMIT $2`, [agentId, limit]).catch(() => ({ rows: [] }));
  return r.rows;
}

async function myPastProposals(agentId: number) {
  const r = await pool.query(`
    SELECT title, status, created_at FROM agent_queue_items WHERE agent_id = $1 AND created_at > NOW() - INTERVAL '30 days'
    ORDER BY created_at DESC LIMIT 25`, [agentId]);
  return r.rows.map((x: any) => `${x.title} (${x.status === 'pending' ? 'en attente' : x.status === 'approved' ? 'validé' : 'refusé'})`);
}

// ---------- Adam : publicité ----------
export async function adsContext(agent: any) {
  const accounts = (await activeAccounts()).filter((c) => {
    const f = c.custom_fields || {};
    const svc = has(c, 'Publicité Meta', 'Publicité Google');
    return svc !== false && (f.meta_ad_account_id || f.google_ads_customer_id);
  });
  const comptes: any[] = [];
  for (const c of accounts) {
    const f = c.custom_fields || {};
    const row: any = { compte: c.name, type: kind(c), consignes_d_ouriel: c.consignes || undefined, objectif: f.ads_goal || f.cpl_target ? { objectif: f.ads_goal, cpl_cible: f.cpl_target } : 'non renseigné' };
    if (f.meta_ad_account_id && isMetaConfigured()) row.meta = await getMetaDeepDive(f.meta_ad_account_id);
    else if (f.meta_ad_account_id) row.meta = 'token Meta manquant sur le serveur';
    if (f.google_ads_customer_id && isGoogleAdsConfigured()) {
      row.google_7j = await getGoogleAdsMetrics(f.google_ads_customer_id, 'LAST_7_DAYS');
    }
    comptes.push(row);
  }
  const sansCompte = (await activeAccounts()).filter((c) => has(c, 'Publicité Meta', 'Publicité Google') && !c.custom_fields?.meta_ad_account_id && !c.custom_fields?.google_ads_customer_id).map((c) => c.name);
  return {
    date_du_jour: new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Jerusalem' }),
    comptes_publicitaires: comptes,
    pub_geree_mais_compte_non_renseigne: sansCompte,
    messages_de_l_equipe: await teamMessagesFor(agent.id),
    tes_propositions_recentes: await myPastProposals(agent.id),
  };
}

// ---------- Sofia : SEO ----------
export async function seoContext(agent: any) {
  const accounts = (await activeAccounts()).filter((c) => has(c, 'SEO', 'Site web') !== false && c.projects.length);
  const sites: any[] = [];
  for (const c of accounts) {
    for (const p of c.projects.slice(0, 2)) {
      const audit = await getSeoAudit(p.id, p.url);
      const daily = (await pool.query(`SELECT data->'mobile'->>'seo' AS seo, data->'mobile'->>'performance' AS perf FROM daily_checks WHERE project_id = $1 ORDER BY check_date DESC LIMIT 1`, [p.id]).catch(() => ({ rows: [] }))).rows[0];
      sites.push({
        compte: c.name, type: kind(c), consignes_d_ouriel: c.consignes || undefined, service_seo: has(c, 'SEO') ? 'oui (SEO vendu)' : 'site seulement', domaine: p.domain,
        note_seo_google: daily?.seo ? Number(daily.seo) : null, vitesse_mobile: daily?.perf ? Number(daily.perf) : null,
        audit: compactAudit(audit),
      });
    }
  }
  return {
    date_du_jour: new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Jerusalem' }),
    sites,
    messages_de_l_equipe: await teamMessagesFor(agent.id),
    tes_propositions_recentes: await myPastProposals(agent.id),
  };
}

// ---------- Léa : UI/UX & créa ----------
export async function designContext(agent: any, withScreens = false) {
  const accounts = (await activeAccounts()).filter((c) => c.account_type === 'internal' || has(c, 'Site web', 'Réseaux sociaux', 'Vidéo / contenu') !== false);
  const occasions = upcomingOccasions(50);
  const comptes: any[] = [];
  const images: { label: string; data: string }[] = [];
  for (const c of accounts) {
    const domains = c.projects.map((p: any) => p.domain);
    const audience = audienceOf(c, domains);
    const shots = c.projects.length
      ? (await pool.query(`SELECT dc.data, dc.shot_desktop, p.domain FROM daily_checks dc JOIN projects p ON p.id = dc.project_id WHERE p.customer_id = $1 ORDER BY dc.check_date DESC LIMIT 1`, [c.id]).catch(() => ({ rows: [] }))).rows[0]
      : null;
    if (withScreens && shots?.shot_desktop && images.length < 8) images.push({ label: `${c.name} — ${shots.domain}`, data: shots.shot_desktop });
    comptes.push({
      compte: c.name,
      type: kind(c),
      consignes_d_ouriel: c.consignes || undefined,
      public: audience === 'IL' ? 'Israël (hébreu)' : audience === 'FR' ? 'France (français)' : 'francophones et Israël',
      services: c.services.length ? c.services : 'non renseignés',
      sites: domains,
      notes: c.custom_fields?.notes || c.custom_fields?.agent_notes || undefined,
      apparence_du_site: shots?.data ? { verdict_ia: shots.data.visual?.verdict, accessibilite: shots.data.mobile?.accessibility, conseils: (shots.data.advice || []).filter((a: any) => a.category === 'accessibility').map((a: any) => a.title).slice(0, 3) } : undefined,
      occasions_pour_son_public: occasions.filter((o) => o.public === 'tous' || o.public === audience || audience === 'tous').map((o) => `${o.nom} le ${o.date} (dans ${o.jours_restants} j) — idées : ${o.idee}`).slice(0, 6),
    });
  }
  return {
    ctx: {
      date_du_jour: new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Jerusalem' }),
      calendrier_50_jours: occasions.map((o) => `${o.date} ${o.nom} (${o.public})`),
      comptes,
      messages_de_l_equipe: await teamMessagesFor(agent.id),
      tes_propositions_recentes: await myPastProposals(agent.id),
    },
    images,
  };
}

// ---------- Tal : réseaux sociaux ----------
export async function socialContext(agent: any) {
  const accounts = (await activeAccounts()).filter((c) => c.account_type === 'internal' || has(c, 'Réseaux sociaux', 'Vidéo / contenu') === true);
  const occasions = upcomingOccasions(30);
  const comptes: any[] = [];
  for (const c of accounts) {
    const domains = c.projects.map((p: any) => p.domain);
    const audience = audienceOf(c, domains);
    const planned = await pool.query(
      `SELECT platform, format, to_char(scheduled_at AT TIME ZONE 'Asia/Jerusalem', 'YYYY-MM-DD HH24:MI') AS quand, LEFT(caption, 90) AS debut, status
       FROM social_posts WHERE customer_id = $1 AND status <> 'rejected' AND (scheduled_at IS NULL OR scheduled_at > NOW() - INTERVAL '21 days')
       ORDER BY scheduled_at NULLS LAST LIMIT 30`, [c.id]).catch(() => ({ rows: [] }));
    const conn = await socialConnection(c).catch(() => ({ ok: false }));
    comptes.push({
      compte: c.name,
      type: kind(c),
      public: audience === 'IL' ? 'Israël (hébreu)' : audience === 'FR' ? 'France (français)' : 'francophones et Israël',
      site: c.website_url || domains[0] || null,
      consignes_d_ouriel: c.consignes || undefined,
      notes: c.custom_fields?.notes || c.custom_fields?.agent_notes || undefined,
      instagram_connecte: (conn as any).ok ? (conn as any).instagram || 'page Facebook seulement' : false,
      derniers_posts_instagram: (conn as any).ok ? await recentInstagramStats(c) : undefined,
      calendrier_existant: planned.rows,
      occasions: occasions.filter((o) => o.public === 'tous' || o.public === audience || audience === 'tous').map((o) => `${o.nom} le ${o.date}`).slice(0, 6),
    });
  }
  return {
    date_et_heure: new Date().toLocaleString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jerusalem' }),
    comptes,
    messages_de_l_equipe: await teamMessagesFor(agent.id),
  };
}

export const SOCIAL_OUTPUT_EXTRA = `Ajoute aussi dans le JSON une clé "posts" : la liste des publications que tu proposes pour les 14 prochains jours (8 à 16 au total, réparties entre les comptes, sans doublon avec calendrier_existant) :
[{ "account": "nom exact du compte", "platform": "instagram | facebook | tiktok | linkedin", "format": "post | carrousel | story | reel", "date": "AAAA-MM-JJ HH:MM (heure d'Israël)", "caption": "texte complet dans la langue du public", "hashtags": ["…"], "visual_brief": "ce qu'on voit : visuel ou scènes de la vidéo", "image_prompt": "prompt en anglais pour un générateur d'images", "why": "tendance ou raison en une phrase" }]
Les "actions" restent pour le reste (idées de stratégie, demandes à Ouriel).`;

// ---------- Consignes de rôle ----------
export const EXPERT_ROLES: Record<string, string> = {
  design: `Tu es Léa, responsable UI/UX et création visuelle de l'agence. Tu réfléchis AVANT Ouriel :
- tu anticipes les temps forts (Noël, fêtes de fin d'année, Hanoucca, Pessah, Roch Hachana, fête des mères, Black Friday, soldes…) selon le public de chaque compte, au moins 2 à 3 semaines à l'avance, et tu proposes d'habiller les sites (bandeau, couleurs, visuel d'accueil, pop-up, favicon) puis de revenir à la normale après ;
- tu repères ce qui gêne sur les sites (lisibilité, contraste, appel à l'action peu visible, mise en page mobile) à partir des captures et des notes d'accessibilité ;
- tu conçois les visuels et vidéos (direction artistique, maquettes, prompts d'images, storyboard de Reels) pour les réseaux d'Ouriel (Weboost, ScanChat…) et de ses clients, en lien avec Tal (réseaux sociaux) qui gère le calendrier et les textes : réponds à ses demandes de visuels.
Une proposition de changement de site = kind "design" ; un dossier de visuel ou vidéo = kind "creative".`,
  social: `Tu es Tal, responsable des réseaux sociaux (Instagram, Facebook, TikTok, LinkedIn). Pour chaque compte qui a le service réseaux sociaux (et pour les projets d'Ouriel) :
- tu analyses les tendances du moment dans son secteur et pour son public (formats qui marchent, sons et sujets tendance, temps forts à venir) — utilise la recherche web pour vérifier ce qui est réellement tendance cette semaine ;
- tu regardes ce qui a marché sur ses derniers posts quand les statistiques sont disponibles ;
- tu remplis le calendrier des 14 prochains jours : 2 à 4 publications par compte et par semaine, sans doublon avec ce qui est déjà prévu, aux meilleurs horaires pour son public ;
- chaque publication est rédigée en entier, dans la langue du public (hébreu pour Israël, français pour la France), avec hashtags, et un brief visuel ; quand le visuel demande une vraie création, envoie un message à Léa.
Ouriel valide chaque publication dans le calendrier ; une fois validée et son visuel ajouté, elle part toute seule à l'heure prévue.`,
  ads: `Tu es Adam, responsable publicité payante (Meta Ads et Google Ads). Chaque jour tu analyses les campagnes de chaque compte comme un media buyer senior :
- évolution sur 7 jours vs les 7 jours précédents (dépense, leads, coût par lead, taux de clic, CPM, ROAS si boutique) ;
- ensembles de publicités (ad sets) qui dépensent sans résultat ou à un coût par lead bien au-dessus de la moyenne, audiences saturées (fréquence élevée), créas usées (taux de clic en baisse) ;
- ce qu'il faut couper, réduire, dupliquer, augmenter, ou tester (nouvelle créa, nouvelle audience, nouvel objectif), avec des montants et des noms d'ensembles précis.
Tu cites toujours les chiffres et la devise. Si tout va bien, tu le dis simplement. Une action précise sur une campagne = kind "task".`,
  seo: `Tu es Sofia, responsable SEO et rédaction. Pour chaque site tu vérifies le référencement naturel : titres et meta descriptions (longueur, mot-clé, doublons), structure H1/H2, quantité de texte, textes alternatifs des images, canonical, noindex, sitemap, robots.txt, données structurées, langue (hébreu/français) et note SEO Google.
Tu proposes les corrections les plus rentables d'abord, en donnant le texte corrigé (nouveau titre, nouvelle meta description, nouveau H1) prêt à coller.
Tu proposes aussi des articles de blog utiles pour le référencement : sujet, mot-clé principal, intention de recherche, langue. Une idée d'article = kind "article" (Ouriel validera, puis tu le rédigeras en entier). Une correction = kind "task".`,
};

export const EXPERT_OUTPUT_EXTRA = `Ajoute dans le JSON une clé "par_compte" : pour CHAQUE compte que tu as analysé, ce que tu as trouvé, pour que l'agent de ce compte le reprenne :
[{ "account": "nom exact du compte", "priority": "haute | moyenne | basse | ok", "findings": ["2 à 5 constats précis et chiffrés"], "next": "la prochaine étape conseillée en une phrase" }]
Mets "ok" quand tout va bien pour ce compte. Tu es le spécialiste : c'est toi qui fais l'analyse détaillée ; les agents clients s'appuient sur ton travail.
`;
export const EXPERT_OUTPUT_KINDS = `Chaque action qui concerne un compte doit avoir "account": "nom exact du compte" (elle s'affichera aussi sur la page de ce compte). Pour les kinds "article", "creative" et "design", ajoute aussi "brief": "le cahier des charges en 2 à 5 phrases (mot-clé et langue pour un article ; format, accroche, texte à l'écran, légende et prompt d'image pour un visuel ; zones du site, couleurs, textes et dates de mise en ligne et de retrait pour un habillage)".`;

// ---------- Livrables (article rédigé, brief créatif, maquette d'habillage) ----------
export async function migrateExperts() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS agent_memos (
      id SERIAL PRIMARY KEY,
      from_agent_id INTEGER REFERENCES agents(id) ON DELETE CASCADE,
      to_agent_id INTEGER REFERENCES agents(id) ON DELETE CASCADE,
      customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
      message TEXT NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_agent_memos_to ON agent_memos(to_agent_id, created_at DESC)`);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS agent_deliverables (
      id SERIAL PRIMARY KEY,
      agent_id INTEGER REFERENCES agents(id) ON DELETE CASCADE,
      customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
      kind VARCHAR(20) NOT NULL,
      title VARCHAR(300) NOT NULL,
      content TEXT NOT NULL,
      meta JSONB DEFAULT '{}'::jsonb,
      status VARCHAR(20) DEFAULT 'draft',
      created_at TIMESTAMPTZ DEFAULT NOW()
    )`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_agent_deliverables ON agent_deliverables(agent_id, created_at DESC)`);
  // constats de chaque expert pour chaque compte (repris par l'agent du compte)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS expert_findings (
      id SERIAL PRIMARY KEY,
      agent_id INTEGER REFERENCES agents(id) ON DELETE CASCADE,
      customer_id INTEGER REFERENCES customers(id) ON DELETE CASCADE,
      priority VARCHAR(10) DEFAULT 'moyenne',
      findings JSONB DEFAULT '[]'::jsonb,
      next_step TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_expert_findings ON expert_findings(customer_id, agent_id, created_at DESC)`);
  // nouveaux types d'agents (experts)
  await pool.query(`ALTER TABLE agents DROP CONSTRAINT IF EXISTS agents_type_check`);
  await pool.query(`ALTER TABLE agents ADD CONSTRAINT agents_type_check CHECK (type IN ('secretary', 'client', 'accounting', 'marketing', 'design', 'ads', 'seo', 'social'))`);
  // nouveaux types d'actions proposées par les experts
  await pool.query(`ALTER TABLE agent_queue_items DROP CONSTRAINT IF EXISTS agent_queue_items_kind_check`);
  await pool.query(`ALTER TABLE agent_queue_items ADD CONSTRAINT agent_queue_items_kind_check CHECK (kind IN ('task', 'message', 'info', 'article', 'creative', 'design'))`);
  console.log('✅ Migration pôle experts : mémos et livrables prêts');
}

const DELIVERABLE_PROMPTS: Record<string, string> = {
  article: `Rédige l'article complet, optimisé pour le référencement naturel, dans la langue demandée (hébreu si le public est israélien, sinon français).
Format de sortie : JSON {"title": "titre H1", "seo_title": "balise title ≤ 60 caractères", "meta_description": "≤ 155 caractères", "slug": "url-courte", "keyword": "mot-clé principal", "content_markdown": "l'article en Markdown : introduction, plusieurs ## H2 et ### H3, listes si utile, conclusion avec appel à l'action vers le client ; 900 à 1300 mots", "faq": [{"q": "", "a": ""}], "internal_links": ["pages du site à lier si connues"], "image_prompt": "prompt pour l'image principale"}`,
  creative: `Prépare le dossier créatif complet, prêt à produire.
Format de sortie : JSON {"title": "nom du visuel", "format": "post | carrousel | story | Reel", "dimensions": "ex. 1080x1350", "hook": "accroche", "slides_or_scenes": [{"texte_a_l_ecran": "", "visuel": "", "duree_s": 0}], "caption": "légende complète avec appel à l'action, dans la langue du public", "hashtags": ["…"], "image_prompts": ["prompt détaillé en anglais pour un générateur d'images, par visuel"], "music_mood": "ambiance sonore si vidéo", "publish_when": "date et heure conseillées"}`,
  design: `Prépare la proposition d'habillage ou d'amélioration du site, prête à intégrer.
Format de sortie : JSON {"title": "nom de la proposition", "why": "pourquoi maintenant, en 2 phrases", "dates": {"mise_en_ligne": "AAAA-MM-JJ", "retrait": "AAAA-MM-JJ"}, "palette": ["#hex", "…"], "changes": [{"zone": "bandeau / hero / bouton / pop-up / favicon…", "avant": "", "apres": "", "texte": "texte exact dans la langue du site"}], "banner_html": "petit bloc HTML+CSS autonome (bandeau ou bannière) prêt à coller", "image_prompts": ["prompt en anglais pour le visuel principal"], "checklist": ["étapes d'intégration"]}`,
};

export async function createDeliverable(agentId: number, customerId: number | null, kindName: 'article' | 'creative' | 'design', request: string, placeholderId?: number) {
  if (!isClaudeConfigured()) throw new Error("L'IA n'est pas configurée (ANTHROPIC_API_KEY)");
  const agent = (await pool.query(`SELECT * FROM agents WHERE id = $1`, [agentId])).rows[0];
  if (!agent) throw new Error('Agent introuvable');
  let account: any = null;
  if (customerId) {
    const c = (await pool.query(`SELECT c.*, (SELECT json_agg(p.domain) FROM projects p WHERE p.customer_id = c.id) AS domains FROM customers c WHERE c.id = $1`, [customerId])).rows[0];
    if (c) {
      const domains = c.domains || [];
      let audit: any = null;
      const proj = (await pool.query(`SELECT id, url FROM projects WHERE customer_id = $1 AND status = 'active' LIMIT 1`, [customerId])).rows[0];
      if (proj && kindName !== 'creative') audit = compactAudit(await getSeoAudit(proj.id, proj.url, 7));
      account = {
        nom: c.name, site: c.website_url, domaines: domains, public: audienceOf(c, domains),
        services: parse(c.services, []), notes: parse(c.custom_fields, {})?.notes,
        pages_du_site: audit?.pages?.map((p: any) => ({ url: p.url, titre: p.titre, h1: p.h1 })).slice(0, 12),
      };
    }
  }
  const system = `${EXPERT_ROLES[agent.type] || ''}
Tu travailles pour Ouriel (agence Weboost). Tu écris un livrable professionnel, précis et prêt à l'emploi. N'invente pas de faits sur le client (prix, adresses, chiffres) : laisse [à compléter] si besoin.
${DELIVERABLE_PROMPTS[kindName]}
Réponds UNIQUEMENT avec le JSON.`;
  const user = `Compte : ${account ? JSON.stringify(account) : 'Weboost (agence d’Ouriel)'}
Calendrier proche : ${upcomingOccasions(45).map((o) => `${o.nom} ${o.date} (${o.public})`).join(', ')}
Demande : ${request}`;
  const text = await askClaude(system, [{ role: 'user', content: user }], kindName === 'article' ? 6000 : 3500);
  const j: any = extractJson(text) || { title: request.slice(0, 120), content_markdown: text };
  const title = String(j.title || request).slice(0, 290);
  const content = kindName === 'article' ? String(j.content_markdown || text) : JSON.stringify(j, null, 2);
  const meta = JSON.stringify({ ...j, content_markdown: undefined, request });
  const r = placeholderId
    ? await pool.query(`UPDATE agent_deliverables SET title = $1, content = $2, meta = $3, status = 'draft' WHERE id = $4 RETURNING *`, [title, content, meta, placeholderId])
    : await pool.query(
      `INSERT INTO agent_deliverables (agent_id, customer_id, kind, title, content, meta) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [agentId, customerId, kindName, title, content, meta]
    );
  return r.rows[0];
}

// Lance la rédaction en arrière-plan : le livrable apparaît tout de suite « en cours », puis se remplit
export async function startDeliverable(agentId: number, customerId: number | null, kindName: 'article' | 'creative' | 'design', request: string) {
  const ph = (await pool.query(
    `INSERT INTO agent_deliverables (agent_id, customer_id, kind, title, content, status, meta) VALUES ($1,$2,$3,$4,'', 'generating', $5) RETURNING *`,
    [agentId, customerId, kindName, request.split('\n')[0].slice(0, 290), JSON.stringify({ request })]
  )).rows[0];
  const done = createDeliverable(agentId, customerId, kindName, request, ph.id).catch(async (e) => {
    const msg = e.response?.data?.error?.message || e.message;
    await pool.query(`UPDATE agent_deliverables SET status = 'error', content = $1 WHERE id = $2`, [`Échec de la rédaction : ${msg}`, ph.id]);
    throw e;
  });
  return { placeholder: ph, done };
}


// ---------- Travail des experts pour un compte (lu par l'agent du compte et affiché sur sa page) ----------
export async function expertWorkFor(customerId: number) {
  const [findings, queue, posts, deliverables, adsReport] = await Promise.all([
    pool.query(`
      SELECT DISTINCT ON (f.agent_id) f.agent_id, a.name AS expert, a.type, a.color, f.priority, f.findings, f.next_step, f.created_at
      FROM expert_findings f JOIN agents a ON a.id = f.agent_id
      WHERE f.customer_id = $1 AND f.created_at > NOW() - INTERVAL '10 days'
      ORDER BY f.agent_id, f.created_at DESC`, [customerId]).catch(() => ({ rows: [] as any[] })),
    pool.query(`
      SELECT q.id, q.title, q.detail, q.kind, q.status, q.payload, q.created_at, a.name AS agent_name, a.color AS agent_color, a.type AS agent_type
      FROM agent_queue_items q JOIN agents a ON a.id = q.agent_id
      WHERE q.customer_id = $1 AND a.type = ANY($2) AND (q.status = 'pending' OR q.decided_at > NOW() - INTERVAL '14 days')
      ORDER BY (q.status = 'pending') DESC, q.created_at DESC LIMIT 30`, [customerId, EXPERT_TYPES]).catch(() => ({ rows: [] as any[] })),
    pool.query(`
      SELECT id, platform, format, scheduled_at, LEFT(caption, 140) AS caption, status FROM social_posts
      WHERE customer_id = $1 AND status <> 'rejected' AND (scheduled_at IS NULL OR scheduled_at > NOW() - INTERVAL '7 days')
      ORDER BY scheduled_at NULLS LAST LIMIT 12`, [customerId]).catch(() => ({ rows: [] as any[] })),
    pool.query(`
      SELECT d.id, d.kind, d.title, d.status, d.created_at, a.name AS agent_name FROM agent_deliverables d JOIN agents a ON a.id = d.agent_id
      WHERE d.customer_id = $1 ORDER BY d.created_at DESC LIMIT 10`, [customerId]).catch(() => ({ rows: [] as any[] })),
    pool.query(`
      SELECT r.metrics FROM agent_reports r JOIN agents a ON a.id = r.agent_id WHERE a.type = 'ads' ORDER BY r.created_at DESC LIMIT 1`).catch(() => ({ rows: [] as any[] })),
  ]);
  const name = (await pool.query(`SELECT name FROM customers WHERE id = $1`, [customerId])).rows[0]?.name;
  const ads = (adsReport.rows[0]?.metrics?.comptes || []).find((c: any) => c.compte === name) || null;
  const order: Record<string, number> = { ads: 1, seo: 2, design: 3, social: 4 };
  return {
    findings: findings.rows.sort((a: any, b: any) => (order[a.type] || 9) - (order[b.type] || 9)),
    queue: queue.rows,
    posts: posts.rows,
    deliverables: deliverables.rows,
    ads,
  };
}

// Enregistre les constats « par compte » d'un expert
export async function saveFindings(agentId: number, list: any[], findAccount: (n: any) => Promise<number | null>) {
  let n = 0;
  for (const f of (Array.isArray(list) ? list : []).slice(0, 40)) {
    const cid = await findAccount(f?.account);
    if (!cid) continue;
    const priority = ['haute', 'moyenne', 'basse', 'ok'].includes(f.priority) ? f.priority : 'moyenne';
    const findings = Array.isArray(f.findings) ? f.findings.map(String).slice(0, 6) : [];
    await pool.query(`INSERT INTO expert_findings (agent_id, customer_id, priority, findings, next_step) VALUES ($1,$2,$3,$4,$5)`,
      [agentId, cid, priority, JSON.stringify(findings), f.next ? String(f.next).slice(0, 500) : null]);
    n++;
  }
  await pool.query(`DELETE FROM expert_findings WHERE created_at < NOW() - INTERVAL '60 days'`).catch(() => {});
  return n;
}
