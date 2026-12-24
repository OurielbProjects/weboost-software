import cron from 'node-cron';
import { pool } from '../../database/connection';
import { askClaude, extractJson, isClaudeConfigured, ChatTurn } from '../ai/claude';
import { isSumitConfigured, listSumitDocuments, summarizeDocuments } from '../connectors/sumit';
import { isMetaConfigured, getMetaMetrics, isGoogleAdsConfigured, getGoogleAdsMetrics } from '../connectors/ads';
import {
  EXPERTS, EXPERT_TYPES, EXPERT_ROLES, EXPERT_OUTPUT_EXTRA, EXPERT_OUTPUT_KINDS, SOCIAL_OUTPUT_EXTRA,
  adsContext, seoContext, designContext, socialContext, teamMessagesFor, expertWorkFor, saveFindings,
} from './experts';
import { insertProposedPosts } from '../social';
import { monthlyBilling } from '../../database/migrate-business';

// ============================================================
//  Plateforme d'agents Weboost
//  - un agent par client actif + Noa (secrétaire), Ezra (compta SUMIT), Max (conseil marketing)
//  - chaque nuit : chaque agent lit ses données, rédige son point et propose des actions
//  - les actions arrivent dans une file de validation : rien ne part sans validation
// ============================================================

const PALETTE = ['#4ade80', '#facc15', '#a78bfa', '#fb923c', '#f472b6', '#60a5fa', '#2dd4bf', '#f97316', '#c084fc', '#34d399'];

const FIXED = [
  { slug: 'noa', name: 'Noa', role: 'Secrétaire', type: 'secretary', color: '#22d3ee', position: 0 },
  { slug: 'ezra', name: 'Ezra', role: 'Compta · SUMIT', type: 'accounting', color: '#fbbf24', position: 1 },
  { slug: 'max', name: 'Max', role: 'Conseil marketing', type: 'marketing', color: '#f87171', position: 2 },
];

const STYLE = `Tu travailles pour Ouriel, fondateur de l'agence de marketing digital Weboost (Israël, clients francophones, israéliens et français).
Tu écris en français, en tutoyant Ouriel, avec des phrases courtes et concrètes, sans jargon ni formule creuse.
Tu n'inventes jamais un chiffre : si une donnée manque, tu le dis. Tu ne fais aucune action toi-même :
tu proposes des actions qu'Ouriel validera ou refusera.`;

const TEAM = `L'équipe : Noa (secrétaire, cheffe d'équipe), Ezra (compta), Max (stratégie et croissance de Weboost elle-même), les experts qui font l'analyse détaillée de tous les comptes — Léa (UI/UX & créa), Adam (pubs SEA), Sofia (SEO & rédaction), Tal (réseaux sociaux) — et un chef de projet par compte (agent client) qui rassemble le travail des experts pour son compte et gère la relation.`;

const CLIENT_OUTPUT_EXTRA = `
Tes actions concernent la relation avec le compte : message au client (compte rendu, bonne nouvelle, demande d'accès ou de validation, relance de facture), tâche de suivi, rendez-vous à prendre. Ne recopie pas les actions déjà proposées par les experts (listées dans travail_des_experts.actions_proposees) : Ouriel les voit déjà sur ta page. Si le client demande quelque chose qui relève d'un expert, transmets-le-lui par un memo.`;

function outputFor(agent: any) {
  const expert = EXPERT_TYPES.includes(agent.type);
  const kinds = expert ? 'task | message | info | article | creative | design' : 'task | message | info';
  return `Réponds UNIQUEMENT avec un objet JSON valide, sans texte autour :
{
  "summary": "ton point du matin en 2 à 4 phrases, comme si tu parlais à Ouriel",
  "highlights": ["3 à 8 constats courts et chiffrés si possible"],
  "actions": [
    { "title": "action courte à valider (max 90 caractères)", "detail": "pourquoi, en une phrase", "kind": "${kinds}", "message": "si kind=message : le texte prêt à envoyer au client, dans sa langue" }
  ],
  "memos": [
    { "to": "lea | adam | sofia | tal | max | noa | ezra | equipe", "account": "nom du compte concerné ou null", "message": "ce que tu veux transmettre à ce collègue (constat, demande, idée), en une ou deux phrases" }
  ]
}
${TEAM}
Les "memos" servent à travailler ensemble : transmets à un collègue ce qui le concerne (ex. Adam signale à Léa une créa usée, Sofia demande à Tal de relayer un article, Léa prévient Sofia d'un nouveau visuel d'accueil). 0 à 3 memos, seulement s'ils sont utiles ; tiens compte de ceux que tu as reçus (messages_de_l_equipe).
Ne propose JAMAIS ce que le logiciel fait déjà tout seul : ajout au suivi du site renseigné sur la fiche d'un compte, surveillance des sites toutes les 2 min et alertes Telegram, analyse horaire, check du matin à 9 h (vitesse, SEO, captures), audits des experts, publication des posts validés. Une "task" est une tâche qu'Ouriel fera lui-même (ou fera faire) : formule-la comme une action concrète pour lui.
Maximum ${expert ? 6 : 4} actions, seulement si elles sont utiles. Reste bref : constats et actions en une ligne chacun. Une "task" devient une tâche dans la CheckList, un "message" est un message prêt à envoyer.
${expert ? EXPERT_OUTPUT_EXTRA + EXPERT_OUTPUT_KINDS : ''}${agent.type === 'social' ? '\n' + SOCIAL_OUTPUT_EXTRA : ''}${agent.type === 'client' ? CLIENT_OUTPUT_EXTRA : ''}`;
}

// ---------- Création / synchronisation des agents ----------
export async function ensureAgents() {
  for (const f of [...FIXED, ...EXPERTS]) {
    await pool.query(
      `INSERT INTO agents (slug, name, role, type, color, position) VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (slug) DO NOTHING`,
      [f.slug, f.name, f.role, f.type, f.color, f.position]
    );
  }
  // un agent par client ; l'agent suit le statut du client (inactif = agent déconnecté, en « prison »)
  const customers = await pool.query(`SELECT id, name, COALESCE(account_type, 'client') AS account_type FROM customers ORDER BY id`);
  for (const c of customers.rows) {
    await pool.query(
      `INSERT INTO agents (slug, name, role, type, customer_id, color, position) VALUES ($1,$2,$6,'client',$3,$4,$5)
       ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name, customer_id = EXCLUDED.customer_id, role = EXCLUDED.role`,
      [`client-${c.id}`, c.name, c.id, PALETTE[c.id % PALETTE.length], 10 + c.id, c.account_type === 'internal' ? 'Projet à moi' : 'Chef de projet client']
    );
  }
  await pool.query(
    `UPDATE agents a SET enabled = COALESCE(c.is_active_client, true)
     FROM customers c WHERE a.customer_id = c.id AND a.type = 'client' AND a.enabled IS DISTINCT FROM COALESCE(c.is_active_client, true)`
  );
}

export function connectorsStatus() {
  return {
    claude: isClaudeConfigured(),
    sumit: isSumitConfigured(),
    meta: isMetaConfigured(),
    google: isGoogleAdsConfigured(),
  };
}

// ---------- Collecte des données de chaque agent ----------
function cf(customer: any): Record<string, any> {
  const v = customer?.custom_fields;
  if (!v) return {};
  return typeof v === 'string' ? JSON.parse(v) : v;
}

export async function clientContext(customerId: number) {
  const c = (await pool.query(`SELECT * FROM customers WHERE id = $1`, [customerId])).rows[0];
  if (!c) return null;
  const fields = cf(c);
  // services gérés par Weboost pour ce client (vide = pas encore renseigné)
  const services: string[] = Array.isArray(c.services) ? c.services : (() => { try { return JSON.parse(c.services || '[]'); } catch { return []; } })();
  const known = services.length > 0;
  const siteOn = !known || services.includes('Site web') || services.includes('SEO');
  const metaOn = !known || services.includes('Publicité Meta');
  const googleOn = !known || services.includes('Publicité Google');
  const [projects, tickets, invoices, monitor] = await Promise.all([
    pool.query(`SELECT domain, url, status, health_score, alerts, ssl_data, last_analyzed_at FROM projects WHERE customer_id = $1`, [customerId]),
    pool.query(`SELECT title, status, priority, created_at FROM tickets WHERE customer_id = $1 AND status IN ('open','in_progress') ORDER BY created_at DESC LIMIT 10`, [customerId]),
    pool.query(`SELECT invoice_number, amount, currency, invoice_date, due_date, status FROM invoices WHERE customer_id = $1 AND status IN ('unpaid','overdue') ORDER BY due_date`, [customerId]).catch(() => ({ rows: [] })),
    pool.query(`
      SELECT p.domain,
        (SELECT ROUND(100 * AVG(CASE WHEN m.state <> 'down' THEN 1.0 ELSE 0 END), 2) FROM monitor_checks m WHERE m.project_id = p.id AND m.checked_at > NOW() - INTERVAL '7 days') AS disponibilite_7j_pct,
        (SELECT ROUND(AVG(m.response_ms)) FROM monitor_checks m WHERE m.project_id = p.id AND m.checked_at > NOW() - INTERVAL '24 hours' AND m.state <> 'down') AS temps_reponse_moyen_ms,
        (SELECT json_agg(json_build_object('cause', i.cause, 'debut', i.started_at, 'fin', i.resolved_at) ORDER BY i.started_at DESC)
           FROM monitor_incidents i WHERE i.project_id = p.id AND i.started_at > NOW() - INTERVAL '14 days') AS incidents_14j
      FROM projects p WHERE p.customer_id = $1`, [customerId]).catch(() => ({ rows: [] })),
  ]);

  // L'analyse détaillée (pubs, SEO, design, réseaux) est faite par les experts : on reprend leur travail
  const work = await expertWorkFor(customerId);

  const extras = Array.isArray(c.extra_services) ? c.extra_services : [];
  return {
    type_de_compte: c.account_type === 'internal' ? "projet d'Ouriel (pas un client : pas de facturation ni de relance)" : 'client',
    facturation_prevue: c.account_type === 'internal' ? undefined : (() => {
      const b = monthlyBilling(c);
      return {
        par_mois_HT: c.monthly_fee != null || b.mrr ? `${b.mrr} ${b.currency}` : 'non renseigné',
        tva: `${b.vatRate} %${b.vatRate === 0 ? ' (client à l\'étranger)' : ''}`,
        par_mois_TTC: `${b.mrrTtc} ${b.currency}`,
        extras: extras.map((e: any) => `${e.label} : ${e.amount} ${c.billing_currency || 'ILS'} ${c.price_basis === 'TTC' ? 'TTC' : 'HT'} ${e.recurring ? 'chaque mois' : `une fois (${e.month || '?'})`}`),
      };
    })(),
    client: {
      nom: c.name, email: c.email, telephone: c.phone, site: c.website_url,
      services: c.services, debut_collaboration: c.collaboration_start_date,
      notes: fields.notes || fields.agent_notes || undefined,
    },
    services_geres_par_weboost: known ? services : 'non renseignés',
    sites: !siteOn ? 'non géré par Weboost' : projects.rows.map((p: any) => ({
      domaine: p.domain, statut: p.status, score_sante: p.health_score,
      alertes: Array.isArray(p.alerts) ? p.alerts.slice(0, 5) : [],
      ssl: p.ssl_data?.daysUntilExpiry !== undefined ? `${p.ssl_data.daysUntilExpiry} jours restants` : undefined,
    })),
    surveillance_temps_reel: !siteOn ? undefined : monitor.rows,
    tickets_ouverts: tickets.rows,
    factures_impayees_locales: invoices.rows,
    travail_des_experts: {
      constats: work.findings.map((f: any) => ({ expert: f.expert, priorite: f.priority, constats: f.findings, prochaine_etape: f.next_step, date: f.created_at })),
      actions_proposees: work.queue.filter((q: any) => q.status === 'pending').map((q: any) => `${q.agent_name} : ${q.title}`),
      publications_prevues: work.posts.map((p: any) => `${p.platform} ${p.scheduled_at ? new Date(p.scheduled_at).toLocaleDateString('fr-FR') : 'sans date'} (${p.status}) : ${p.caption}`),
      livrables: work.deliverables.map((d: any) => `${d.agent_name} : ${d.title} (${d.status})`),
      resume_pub_7j: work.ads || undefined,
    },
    connexions: {
      meta: !metaOn ? 'non géré par Weboost' : fields.meta_ad_account_id ? (isMetaConfigured() ? 'connecté' : 'compte renseigné, token Meta manquant') : 'pas de compte Meta renseigné',
      google_ads: !googleOn ? 'non géré par Weboost' : fields.google_ads_customer_id ? (isGoogleAdsConfigured() ? 'connecté' : 'compte renseigné, accès API manquant') : 'pas de compte Google Ads renseigné',
    },
  };
}

async function expectedBilling() {
  const r = await pool.query(`SELECT name, monthly_fee, billing_currency, extra_services, price_basis, vat_rate FROM customers
    WHERE COALESCE(is_active_client, true) AND COALESCE(account_type, 'client') = 'client'`).catch(() => ({ rows: [] as any[] }));
  return r.rows.map((c: any) => {
    const b = monthlyBilling(c);
    return c.monthly_fee == null && !b.total
      ? { client: c.name, forfait: 'non renseigné' }
      : { client: c.name, ce_mois_HT: b.total, tva: `${b.vatRate} %`, ce_mois_TTC: b.totalTtc, devise: b.currency };
  });
}

async function accountingContext() {
  if (isSumitConfigured()) {
    const docs = await listSumitDocuments(120, true);
    const s = summarizeDocuments(docs);
    return {
      facturation_attendue_ce_mois: await expectedBilling(),
      source: 'SUMIT',
      date_du_jour: new Date().toISOString().slice(0, 10),
      totaux_par_devise: s.totals,
      nombre_impayees_non_echues: s.unpaidCount,
      nombre_en_retard: s.overdueCount,
      en_retard: s.overdue,
      dernieres_factures: docs.slice(0, 40).map((d) => ({ client: d.customerName, numero: d.number, montant: d.amount, devise: d.currency, date: d.date?.slice(0, 10), echeance: d.dueDate?.slice(0, 10), statut: d.status, jours_retard: d.daysLate })),
    };
  }
  const local = await pool.query(
    `SELECT c.name AS client, i.invoice_number, i.amount, i.currency, i.due_date, i.status
     FROM invoices i JOIN customers c ON c.id = i.customer_id WHERE i.status IN ('unpaid','overdue') ORDER BY i.due_date`
  ).catch(() => ({ rows: [] }));
  return { source: 'factures enregistrées dans le logiciel (SUMIT pas encore connecté)', impayees: local.rows, facturation_attendue_ce_mois: await expectedBilling() };
}

async function latestReports(types: string[]) {
  const r = await pool.query(
    `SELECT DISTINCT ON (a.id) a.name, a.role, a.type, c.services AS services_geres, r.summary, r.highlights, r.created_at
     FROM agents a JOIN agent_reports r ON r.agent_id = a.id LEFT JOIN customers c ON c.id = a.customer_id
     WHERE a.enabled = true AND a.type = ANY($1)
     ORDER BY a.id, r.created_at DESC`,
    [types]
  );
  return r.rows;
}

async function contextFor(agent: any): Promise<any> {
  if (agent.type === 'client') {
    const ctx: any = await clientContext(agent.customer_id);
    if (ctx) ctx.messages_de_l_equipe = await teamMessagesFor(agent.id, 10);
    return ctx;
  }
  if (agent.type === 'accounting') return { ...(await accountingContext()), messages_de_l_equipe: await teamMessagesFor(agent.id, 10) };
  if (agent.type === 'ads') return adsContext(agent);
  if (agent.type === 'seo') return seoContext(agent);
  if (agent.type === 'social') return socialContext(agent);
  if (agent.type === 'design') return (await designContext(agent)).ctx;
  if (agent.type === 'marketing') {
    return {
      positionnement: 'Weboost : le marketing digital des francophones en Israël. Compte Instagram @weboost_il.',
      points_des_agents_clients: await latestReports(['client']),
      points_des_experts: await latestReports(EXPERT_TYPES),
      messages_de_l_equipe: await teamMessagesFor(agent.id),
    };
  }
  // secrétaire
  const [checklist, tickets, pending, incidents] = await Promise.all([
    pool.query(`SELECT title, priority, deadline FROM checklist_items WHERE completed = false ORDER BY deadline NULLS LAST LIMIT 25`),
    pool.query(`SELECT t.title, t.priority, c.name AS client FROM tickets t LEFT JOIN customers c ON c.id = t.customer_id WHERE t.status IN ('open','in_progress') ORDER BY t.created_at DESC LIMIT 20`),
    pool.query(`SELECT COUNT(*)::int AS n FROM agent_queue_items WHERE status = 'pending'`),
    pool.query(`
      SELECT c.name AS client, p.domain, i.kind, i.cause, i.started_at, i.resolved_at
      FROM monitor_incidents i JOIN projects p ON p.id = i.project_id LEFT JOIN customers c ON c.id = p.customer_id
      WHERE i.resolved_at IS NULL OR i.started_at > NOW() - INTERVAL '24 hours'
      ORDER BY i.started_at DESC LIMIT 20`).catch(() => ({ rows: [] })),
  ]);
  return {
    date_du_jour: new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Jerusalem' }),
    points_des_agents: await latestReports(['client', 'accounting', 'marketing', ...EXPERT_TYPES]),
    echanges_de_l_equipe_24h: (await pool.query(`
      SELECT fa.name AS de, COALESCE(ta.name, 'équipe') AS pour, c.name AS compte, m.message
      FROM agent_memos m JOIN agents fa ON fa.id = m.from_agent_id LEFT JOIN agents ta ON ta.id = m.to_agent_id LEFT JOIN customers c ON c.id = m.customer_id
      WHERE m.created_at > NOW() - INTERVAL '24 hours' ORDER BY m.created_at DESC LIMIT 30`).catch(() => ({ rows: [] }))).rows,
    checklist_a_faire: checklist.rows,
    tickets_ouverts: tickets.rows,
    actions_en_attente_de_validation: pending.rows[0].n,
    incidents_sites_24h: incidents.rows,
  };
}

function systemFor(agent: any, ctx?: any) {
  const role: Record<string, string> = {
    client: `Tu es le chef de projet du client « ${agent.name} ». Tu ne refais pas l'analyse technique : les experts (Adam pour la pub, Sofia pour le SEO, Léa pour le design, Tal pour les réseaux) l'ont faite et tu la trouves dans travail_des_experts. Ton rôle : donner à Ouriel une vue claire de CE compte — ce qui va bien, ce qui doit être fait en priorité et par qui —, suivre la santé du site, les tickets, la facturation, et préparer les échanges avec le client.`,
    accounting: `Tu es Ezra, l'agent comptabilité. Tu fais le point sur qui a payé, qui n'a pas encore payé et qui est en retard, et tu prépares des relances polies (en hébreu pour les clients israéliens, en français pour les clients français).`,
    marketing: `Tu es Max, conseiller marketing d'Ouriel. À partir de l'activité des clients, tu proposes des idées concrètes pour Weboost (contenu, publicité, offres) et pour les clients (optimisations, ventes additionnelles).`,
    secretary: `Tu es Noa, la secrétaire et cheffe d'équipe. Tu fais le point général du matin : ce qui est urgent, ce qui attend sa validation, les tâches du jour. Tu rassembles ce que disent les experts (Léa, Adam, Sofia, Tal) et les agents clients en un plan clair et sans doublon : qui fait quoi, dans quel ordre. Tu commences par « Bonjour Ouriel ».`,
    ...EXPERT_ROLES,
  };
  let scope = '';
  if (agent.type === 'client' && ctx?.type_de_compte?.startsWith('projet')) {
    role.client = `Tu es le chef de projet de « ${agent.name} », un projet qui appartient à Ouriel (ce n'est pas un client). Tu rassembles le travail des experts (pub, SEO, design, réseaux) pour ce projet, tu donnes les priorités et tu suis la santé du site. Pas de facturation ni de relance pour ce compte.`;
  }
  if (agent.type === 'client') {
    const sv = ctx?.services_geres_par_weboost;
    scope = Array.isArray(sv)
      ? `\nServices que Weboost gère pour ce client : ${sv.join(', ')}. Tu ne parles QUE de ces services. Ne mentionne jamais un service non géré (par exemple pas de campagnes publicitaires si la publicité n'est pas dans la liste, pas de santé du site si le site n'est pas dans la liste) et ne propose pas d'action dessus.\n`
      : `\nLes services gérés pour ce client ne sont pas encore renseignés : base-toi sur les données disponibles et ajoute une action de type "task" : « Cocher les services gérés pour ${agent.name} dans sa fiche client ».\n`;
  }
  if (agent.type === 'marketing') {
    scope = `\nTu t'occupes de Weboost elle-même (offres, prix, positionnement, contenu de l'agence, site weboost-il.com) et des ventes additionnelles : chaque point client indique les services que Weboost gère pour lui (services_geres) ; repère les clients à qui proposer un service en plus. L'analyse de chaque compte est faite par les experts : ne la refais pas.\n`;
  }
  return `${STYLE}\n\n${role[agent.type]}\n${scope}${agent.instructions ? `\nConsignes d'Ouriel pour toi : ${agent.instructions}\n` : ''}`;
}

// Résumé sans IA (quand ANTHROPIC_API_KEY n'est pas encore configurée)
function fallbackReport(agent: any, ctx: any) {
  const highlights: string[] = [];
  if (agent.type === 'client' && ctx) {
    for (const s of Array.isArray(ctx.sites) ? ctx.sites : []) highlights.push(`Site ${s.domaine} : santé ${s.score_sante}/100${s.alertes?.length ? `, ${s.alertes.length} alerte(s)` : ''}`);
    if (ctx.tickets_ouverts?.length) highlights.push(`${ctx.tickets_ouverts.length} ticket(s) ouvert(s)`);
    if (ctx.factures_impayees_locales?.length) highlights.push(`${ctx.factures_impayees_locales.length} facture(s) impayée(s)`);
    for (const f of ctx.travail_des_experts?.constats || []) {
      if (f.priorite !== 'ok' && f.constats?.[0]) highlights.push(`${f.expert} : ${f.constats[0]}`);
    }
  }
  if (agent.type === 'accounting' && ctx) {
    if (ctx.en_retard) highlights.push(`${ctx.nombre_en_retard} facture(s) en retard, ${ctx.nombre_impayees_non_echues} en attente`);
    if (ctx.impayees) highlights.push(`${ctx.impayees.length} facture(s) impayée(s) dans le logiciel`);
  }
  if (agent.type === 'secretary' && ctx) {
    highlights.push(`${ctx.checklist_a_faire?.length || 0} tâche(s) dans la CheckList`, `${ctx.tickets_ouverts?.length || 0} ticket(s) ouvert(s)`);
  }
  return {
    summary: highlights.length ? highlights.slice(0, 3).join('. ') + '.' : 'Rien de particulier à signaler.',
    highlights,
    actions: [],
    source: 'regles',
  };
}

// ---------- Exécution d'un agent ----------
export async function runAgent(agentId: number, opts: { manual?: boolean } = {}) {
  const agent = (await pool.query(`SELECT * FROM agents WHERE id = $1`, [agentId])).rows[0];
  if (!agent || !agent.enabled) return null;
  // Léa regarde les captures des sites le lundi (ou quand on la relance à la main)
  let images: { label: string; data: string }[] = [];
  let ctx: any;
  if (agent.type === 'design') {
    const withScreens = opts.manual || new Date().getDay() === 1 || process.env.DESIGN_SCREENSHOTS === 'daily';
    const d = await designContext(agent, withScreens);
    ctx = d.ctx; images = d.images;
  } else {
    ctx = await contextFor(agent);
  }

  let report: any;
  let aiError: any = null;
  if (isClaudeConfigured()) {
    try {
      const content: any[] = [{ type: 'text', text: `Données du jour (JSON) :\n${JSON.stringify(ctx, null, 1).slice(0, 70000)}\n\nFais ton point.` }];
      for (const im of images) {
        const m = im.data.match(/^data:(image\/\w+);base64,(.+)$/);
        if (!m) continue;
        content.push({ type: 'text', text: `Capture de la page d'accueil : ${im.label}` });
        content.push({ type: 'image', source: { type: 'base64', media_type: m[1], data: m[2] } });
      }
      const expert = EXPERT_TYPES.includes(agent.type);
      const text = await askClaude(
        systemFor(agent, ctx) + '\n' + outputFor(agent),
        [{ role: 'user', content: images.length ? content : content[0].text }],
        agent.type === 'social' ? 9000 : expert ? 6000 : 3500,
        agent.type === 'social' ? { webSearch: 4 } : {}
      );
      report = extractJson(text) || { summary: text.slice(0, 1200), highlights: [], actions: [] };
      report.source = 'ai';
    } catch (e: any) {
      // IA indisponible (crédit, réseau…) : on garde un point simple, et l'erreur remonte dans le journal
      aiError = e;
      report = fallbackReport(agent, ctx);
    }
  } else {
    report = fallbackReport(agent, ctx);
  }

  // métriques gardées pour l'affichage (pubs, factures)
  const metrics: any = {};
  if (agent.type === 'client' && ctx) metrics.resume_pub = (ctx as any).travail_des_experts?.resume_pub_7j || null;
  if (agent.type === 'ads' && ctx) {
    metrics.comptes = (ctx.comptes_publicitaires || []).map((c: any) => ({
      compte: c.compte, devise: c.meta?.devise, depense: c.meta?.semaine?.spend, leads: c.meta?.semaine?.leads, cpl: c.meta?.semaine?.cpl,
      evolution_cpl: c.meta?.evolution_pct?.cpl, roas: c.meta?.semaine?.roas, signaux: (c.meta?.signaux || []).length, erreur: c.meta?.error || (typeof c.meta === 'string' ? c.meta : undefined),
    }));
  }
  if (agent.type === 'seo' && ctx) {
    metrics.sites = (ctx.sites || []).map((s: any) => ({ compte: s.compte, domaine: s.domaine, note_seo: s.note_seo_google, problemes: (s.audit?.problemes_site?.length || 0) + (s.audit?.pages || []).reduce((n: number, p: any) => n + (p.problemes?.length || 0), 0), pages: s.audit?.pages?.length || 0 }));
  }
  if (agent.type === 'accounting' && ctx) metrics.compta = { totaux: (ctx as any).totaux_par_devise, retard: (ctx as any).nombre_en_retard };

  await pool.query(
    `INSERT INTO agent_reports (agent_id, summary, highlights, metrics, source) VALUES ($1,$2,$3,$4,$5)`,
    [agent.id, String(report.summary || ''), JSON.stringify((report.highlights || []).slice(0, 10)), JSON.stringify(metrics), report.source]
  );

  const findAccount = async (name: any) => {
    if (!name) return null;
    const n = String(name).trim();
    return (await pool.query(`SELECT id FROM customers WHERE LOWER(name) = LOWER($1) OR name ILIKE $2 ORDER BY (LOWER(name) = LOWER($1)) DESC LIMIT 1`, [n, `%${n}%`])).rows[0]?.id || null;
  };

  // Messages aux collègues
  const slugs: Record<string, number> = {};
  for (const r of (await pool.query(`SELECT id, slug FROM agents WHERE slug = ANY($1)`, [['noa', 'ezra', 'max', 'lea', 'adam', 'sofia', 'tal']])).rows) slugs[r.slug] = r.id;
  for (const m of (Array.isArray(report.memos) ? report.memos : []).slice(0, 4)) {
    if (!m?.message) continue;
    const to = String(m.to || 'equipe').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const toId = slugs[to] ?? null;
    if (toId === agent.id) continue;
    await pool.query(`INSERT INTO agent_memos (from_agent_id, to_agent_id, customer_id, message) VALUES ($1,$2,$3,$4)`,
      [agent.id, toId, (await findAccount(m.account)) || agent.customer_id || null, String(m.message).slice(0, 1500)]).catch(() => {});
  }

  // Constats des experts compte par compte → repris par chaque agent client
  if (EXPERT_TYPES.includes(agent.type) && Array.isArray(report.par_compte)) {
    await saveFindings(agent.id, report.par_compte, findAccount);
  }

  // Publications proposées par Tal → calendrier
  if (agent.type === 'social' && Array.isArray(report.posts)) {
    report.postsAdded = await insertProposedPosts(agent.id, report.posts);
    if (report.postsAdded) report.highlights = [...(report.highlights || []), `${report.postsAdded} publication(s) ajoutée(s) au calendrier, à valider`];
  }

  const allowed = EXPERT_TYPES.includes(agent.type) ? ['task', 'message', 'info', 'article', 'creative', 'design'] : ['task', 'message', 'info'];
  for (const a of (report.actions || []).slice(0, EXPERT_TYPES.includes(agent.type) ? 6 : 4)) {
    if (!a?.title) continue;
    const kind = allowed.includes(a.kind) ? a.kind : 'task';
    const customerId = agent.customer_id || (await findAccount(a.account));
    // évite les doublons d'une action encore en attente
    const dup = await pool.query(`SELECT 1 FROM agent_queue_items WHERE agent_id = $1 AND status = 'pending' AND title = $2`, [agent.id, a.title]);
    if (dup.rowCount) continue;
    await pool.query(
      `INSERT INTO agent_queue_items (agent_id, customer_id, title, detail, kind, payload) VALUES ($1,$2,$3,$4,$5,$6)`,
      [agent.id, customerId, String(a.title).slice(0, 500), a.detail || '', kind, JSON.stringify({ message: a.message || null, brief: a.brief || null, account: a.account || null })]
    );
  }
  if (aiError) throw aiError;
  return report;
}

// ---------- Point du matin complet ----------
let running = false;
export function isRunning() { return running; }

export async function runMorningBriefing(trigger: 'manual' | 'cron' = 'manual') {
  if (running) return { alreadyRunning: true };
  running = true;
  const run = await pool.query(`INSERT INTO agent_runs (trigger) VALUES ($1) RETURNING id`, [trigger]);
  const runId = run.rows[0].id;
  const errors: string[] = [];
  try {
    await ensureAgents();
    const order = await pool.query(
      `SELECT id, name, type FROM agents WHERE enabled = true
       ORDER BY CASE type WHEN 'ads' THEN 1 WHEN 'seo' THEN 2 WHEN 'design' THEN 3 WHEN 'social' THEN 4 WHEN 'client' THEN 5 WHEN 'accounting' THEN 6 WHEN 'marketing' THEN 7 ELSE 8 END, position`
    );
    for (const a of order.rows) {
      try { await runAgent(a.id); }
      catch (e: any) { errors.push(`${a.name}: ${e.response?.data?.error?.message || e.message}`); }
    }
    await pool.query(`UPDATE agent_runs SET status = $1, error = $2, finished_at = NOW() WHERE id = $3`, [errors.length ? 'partial' : 'done', errors.join('\n') || null, runId]);
  } catch (e: any) {
    await pool.query(`UPDATE agent_runs SET status = 'error', error = $1, finished_at = NOW() WHERE id = $2`, [e.message, runId]);
  } finally {
    running = false;
  }
  return { runId, errors };
}

// ---------- Réunion d'équipe : experts, puis chefs de projet des comptes, Max, et synthèse de Noa ----------
export async function runTeamMeeting() {
  if (running) return { alreadyRunning: true };
  running = true;
  const run = await pool.query(`INSERT INTO agent_runs (trigger) VALUES ('meeting') RETURNING id`);
  const errors: string[] = [];
  try {
    await ensureAgents();
    const order = await pool.query(
      `SELECT id, name FROM agents WHERE enabled = true AND type = ANY($1)
       ORDER BY CASE type WHEN 'ads' THEN 1 WHEN 'seo' THEN 2 WHEN 'design' THEN 3 WHEN 'social' THEN 4 WHEN 'client' THEN 5 WHEN 'marketing' THEN 6 ELSE 7 END, position`,
      [[...EXPERT_TYPES, 'client', 'marketing', 'secretary']]
    );
    for (const a of order.rows) {
      try { await runAgent(a.id); } catch (e: any) { errors.push(`${a.name}: ${e.response?.data?.error?.message || e.message}`); }
    }
    await pool.query(`UPDATE agent_runs SET status = $1, error = $2, finished_at = NOW() WHERE id = $3`, [errors.length ? 'partial' : 'done', errors.join('\n') || null, run.rows[0].id]);
  } catch (e: any) {
    await pool.query(`UPDATE agent_runs SET status = 'error', error = $1, finished_at = NOW() WHERE id = $2`, [e.message, run.rows[0].id]);
  } finally {
    running = false;
  }
  return { runId: run.rows[0].id, errors };
}

// ---------- Conversation avec un agent ----------
export async function chatWithAgent(agentId: number, userMessage: string) {
  const agent = (await pool.query(`SELECT * FROM agents WHERE id = $1`, [agentId])).rows[0];
  if (!agent) throw new Error('Agent introuvable');
  await pool.query(`INSERT INTO agent_messages (agent_id, role, content) VALUES ($1,'user',$2)`, [agentId, userMessage]);

  let answer: string;
  if (!isClaudeConfigured()) {
    answer = "Je ne peux pas encore te répondre : ajoute la clé ANTHROPIC_API_KEY dans backend/.env sur le serveur, puis redémarre l'appli.";
  } else {
    const ctx = await contextFor(agent);
    const last = await pool.query(`SELECT summary FROM agent_reports WHERE agent_id = $1 ORDER BY created_at DESC LIMIT 1`, [agentId]);
    const history = await pool.query(`SELECT role, content FROM agent_messages WHERE agent_id = $1 ORDER BY created_at DESC LIMIT 20`, [agentId]);
    const turns: ChatTurn[] = history.rows.reverse().map((m: any) => ({ role: m.role, content: m.content }));
    const system = `${systemFor(agent, ctx)}
Tu discutes maintenant avec Ouriel. Réponds directement, en quelques phrases ou une courte liste. Si tu proposes un message pour un client, donne-le prêt à copier.
Ton dernier point : ${last.rows[0]?.summary || 'aucun pour l\'instant'}
Données à jour (JSON) : ${JSON.stringify(ctx).slice(0, 50000)}`;
    answer = await askClaude(system, turns, 1200);
  }
  await pool.query(`INSERT INTO agent_messages (agent_id, role, content) VALUES ($1,'assistant',$2)`, [agentId, answer]);
  return answer;
}

// ---------- Analyse d'un fichier par un agent ----------
const TEXT_EXT = ['csv', 'tsv', 'txt', 'json', 'md', 'xml', 'html', 'htm', 'log'];
const IMAGE_TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };

async function xlsxToText(buffer: Buffer): Promise<string> {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as any);
  const parts: string[] = [];
  wb.eachSheet((ws) => {
    const rows: string[] = [];
    ws.eachRow({ includeEmpty: false }, (row, n) => {
      if (n > 3000) return;
      const vals = (row.values as any[]).slice(1).map((v) => {
        if (v == null) return '';
        if (typeof v === 'object') return v.result ?? v.text ?? (v.richText ? v.richText.map((t: any) => t.text).join('') : v instanceof Date ? v.toISOString().slice(0, 10) : JSON.stringify(v));
        return String(v);
      });
      rows.push(vals.map((x) => (/[",;\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x)).join(';'));
    });
    parts.push(`### Feuille « ${ws.name} » (${rows.length} lignes)\n${rows.join('\n')}`);
  });
  return parts.join('\n\n');
}

export async function analyzeFileWithAgent(agentId: number, file: { originalname: string; mimetype: string; buffer: Buffer }, question: string) {
  const agent = (await pool.query(`SELECT * FROM agents WHERE id = $1`, [agentId])).rows[0];
  if (!agent) throw new Error('Agent introuvable');
  if (!isClaudeConfigured()) throw new Error("Ajoute ANTHROPIC_API_KEY dans backend/.env pour analyser des fichiers.");

  const name = file.originalname || 'fichier';
  const ext = (name.split('.').pop() || '').toLowerCase();
  let block: any;
  if (ext === 'pdf' || file.mimetype === 'application/pdf') {
    block = { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: file.buffer.toString('base64') } };
  } else if (IMAGE_TYPES[ext]) {
    block = { type: 'image', source: { type: 'base64', media_type: IMAGE_TYPES[ext], data: file.buffer.toString('base64') } };
  } else if (ext === 'xlsx') {
    block = { type: 'text', text: `Contenu du fichier Excel « ${name} » (cellules séparées par ;) :\n\n${(await xlsxToText(file.buffer)).slice(0, 180000)}` };
  } else if (TEXT_EXT.includes(ext)) {
    block = { type: 'text', text: `Contenu du fichier « ${name} » :\n\n${file.buffer.toString('utf8').slice(0, 180000)}` };
  } else {
    throw new Error('Format non pris en charge. Envoie un PDF, une image, un Excel (.xlsx), un CSV ou un fichier texte (un Word peut être enregistré en PDF).');
  }

  const ctx = await contextFor(agent);
  const ask = question?.trim() || 'Analyse ce fichier et dis-moi ce qu\'il faut retenir.';
  await pool.query(`INSERT INTO agent_messages (agent_id, role, content) VALUES ($1,'user',$2)`, [agentId, `📎 ${name}\n${ask}`]);

  const system = `${systemFor(agent, ctx)}
Ouriel t'envoie un fichier à analyser. Réponds en français, de façon claire et structurée :
1. ce que contient le fichier (en une ou deux phrases) ;
2. les chiffres ou faits importants ;
3. les problèmes ou anomalies repérés ;
4. tes recommandations concrètes, par ordre de priorité.
Utilise des titres courts et des listes. N'invente rien qui ne soit pas dans le fichier ou dans tes données.
Tes données à jour (JSON) : ${JSON.stringify(ctx).slice(0, 20000)}`;
  const answer = await askClaude(system, [{ role: 'user', content: [block, { type: 'text', text: ask }] }], 3000);
  await pool.query(`INSERT INTO agent_messages (agent_id, role, content) VALUES ($1,'assistant',$2)`, [agentId, answer]);
  return answer;
}

// ---------- Planification : point du matin chaque jour ----------
export function scheduleAgents() {
  const expr = process.env.AGENTS_CRON || '0 6 * * *';
  if (expr === 'off') return;
  cron.schedule(expr, () => {
    runMorningBriefing('cron').catch((e) => console.error('Agents cron error:', e));
  }, { timezone: process.env.AGENTS_TIMEZONE || 'Asia/Jerusalem' });
  console.log(`🤖 Agents : point du matin planifié (${expr}, ${process.env.AGENTS_TIMEZONE || 'Asia/Jerusalem'})`);
}
