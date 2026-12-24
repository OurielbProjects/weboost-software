import axios from 'axios';

// Connecteurs publicitaires en lecture seule : Meta Ads (Graph API) et Google Ads (API REST).
// Les identifiants de compte publicitaire de chaque client sont rangés dans customers.custom_fields :
//   meta_ad_account_id (ex. "1234567890", sans "act_") et google_ads_customer_id (ex. "123-456-7890").

export interface AdsMetrics {
  platform: 'meta' | 'google';
  period: string;
  spend: number;
  currency?: string;
  impressions: number;
  clicks: number;
  leads: number;
  costPerLead: number | null;
  purchases?: number;
  purchaseValue?: number;
  roas?: number | null;
  campaigns?: { name: string; spend: number; leads: number; purchases?: number }[];
  error?: string;
}

// ---------- META ----------
export function isMetaConfigured(): boolean {
  return !!process.env.META_ACCESS_TOKEN;
}

const LEAD_ACTIONS = ['lead', 'onsite_conversion.lead_grouped', 'offsite_conversion.fb_pixel_lead', 'leadgen_grouped'];

function countLeads(actions: any[] = []): number {
  let best = 0;
  for (const a of actions) if (LEAD_ACTIONS.includes(a.action_type)) best = Math.max(best, Number(a.value || 0));
  return best;
}

// Achats (boutiques en ligne) : même logique, on garde la valeur la plus fiable
const PURCHASE_ACTIONS = ['purchase', 'omni_purchase', 'offsite_conversion.fb_pixel_purchase', 'onsite_web_purchase'];
function countPurchases(actions: any[] = []): number {
  let best = 0;
  for (const a of actions) if (PURCHASE_ACTIONS.includes(a.action_type)) best = Math.max(best, Number(a.value || 0));
  return best;
}

export async function getMetaMetrics(adAccountId: string, datePreset: 'yesterday' | 'last_7d' = 'last_7d'): Promise<AdsMetrics> {
  const version = process.env.META_API_VERSION || 'v23.0';
  const id = String(adAccountId).trim().replace(/^(a*act_)+/i, '').replace(/[^\d]/g, '');
  const base = `${process.env.META_GRAPH_BASE || 'https://graph.facebook.com'}/${version}/act_${id}`;
  const token = process.env.META_ACCESS_TOKEN;
  try {
    const [acc, camp] = await Promise.all([
      axios.get(`${base}/insights`, { params: { fields: 'spend,impressions,clicks,actions,action_values,account_currency', date_preset: datePreset, access_token: token }, timeout: 20000 }),
      axios.get(`${base}/insights`, { params: { fields: 'campaign_name,spend,actions,action_values', level: 'campaign', date_preset: datePreset, limit: 25, access_token: token }, timeout: 20000 }),
    ]);
    const row = acc.data?.data?.[0] || {};
    const spend = Number(row.spend || 0);
    const leads = countLeads(row.actions);
    const purchases = countPurchases(row.actions);
    const purchaseValue = Math.round(countPurchases(row.action_values) * 100) / 100;
    return {
      platform: 'meta',
      period: datePreset,
      spend,
      currency: row.account_currency,
      impressions: Number(row.impressions || 0),
      clicks: Number(row.clicks || 0),
      leads,
      costPerLead: leads ? Math.round((spend / leads) * 100) / 100 : null,
      purchases,
      purchaseValue,
      roas: purchaseValue && spend ? Math.round((purchaseValue / spend) * 100) / 100 : null,
      campaigns: (camp.data?.data || []).map((c: any) => ({ name: c.campaign_name, spend: Number(c.spend || 0), leads: countLeads(c.actions), purchases: countPurchases(c.actions) })),
    };
  } catch (e: any) {
    return { platform: 'meta', period: datePreset, spend: 0, impressions: 0, clicks: 0, leads: 0, costPerLead: null, error: e.response?.data?.error?.message || e.message };
  }
}

// ---------- GOOGLE ADS ----------
export function isGoogleAdsConfigured(): boolean {
  return !!(
    process.env.GOOGLE_ADS_DEVELOPER_TOKEN &&
    process.env.GOOGLE_ADS_CLIENT_ID &&
    process.env.GOOGLE_ADS_CLIENT_SECRET &&
    process.env.GOOGLE_ADS_REFRESH_TOKEN
  );
}

let googleToken: { value: string; exp: number } | null = null;

async function googleAccessToken(): Promise<string> {
  if (googleToken && googleToken.exp > Date.now() + 60000) return googleToken.value;
  const res = await axios.post(
    'https://oauth2.googleapis.com/token',
    new URLSearchParams({
      client_id: process.env.GOOGLE_ADS_CLIENT_ID || '',
      client_secret: process.env.GOOGLE_ADS_CLIENT_SECRET || '',
      refresh_token: process.env.GOOGLE_ADS_REFRESH_TOKEN || '',
      grant_type: 'refresh_token',
    }).toString(),
    { headers: { 'content-type': 'application/x-www-form-urlencoded' }, timeout: 15000 }
  );
  googleToken = { value: res.data.access_token, exp: Date.now() + (res.data.expires_in || 3600) * 1000 };
  return googleToken.value;
}

export async function getGoogleAdsMetrics(customerId: string, during: 'YESTERDAY' | 'LAST_7_DAYS' = 'LAST_7_DAYS'): Promise<AdsMetrics> {
  const version = process.env.GOOGLE_ADS_API_VERSION || 'v21';
  const cid = String(customerId).replace(/-/g, '').trim();
  try {
    const token = await googleAccessToken();
    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
      'developer-token': process.env.GOOGLE_ADS_DEVELOPER_TOKEN || '',
    };
    if (process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID) headers['login-customer-id'] = process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID.replace(/-/g, '');
    const query = `SELECT campaign.name, metrics.cost_micros, metrics.impressions, metrics.clicks, metrics.conversions, customer.currency_code
      FROM campaign WHERE segments.date DURING ${during} AND campaign.status = 'ENABLED'`;
    const res = await axios.post(`https://googleads.googleapis.com/${version}/customers/${cid}/googleAds:search`, { query }, { headers, timeout: 30000 });
    const rows = res.data?.results || [];
    let spend = 0, impressions = 0, clicks = 0, leads = 0;
    let currency: string | undefined;
    const campaigns = rows.map((r: any) => {
      const s = Number(r.metrics?.costMicros || 0) / 1e6;
      const l = Number(r.metrics?.conversions || 0);
      spend += s; leads += l;
      impressions += Number(r.metrics?.impressions || 0);
      clicks += Number(r.metrics?.clicks || 0);
      currency = r.customer?.currencyCode || currency;
      return { name: r.campaign?.name, spend: Math.round(s * 100) / 100, leads: Math.round(l * 10) / 10 };
    });
    spend = Math.round(spend * 100) / 100;
    return { platform: 'google', period: during, spend, currency, impressions, clicks, leads: Math.round(leads * 10) / 10, costPerLead: leads ? Math.round((spend / leads) * 100) / 100 : null, campaigns };
  } catch (e: any) {
    const msg = e.response?.data?.error?.message || e.response?.data?.[0]?.error?.message || e.message;
    return { platform: 'google', period: during, spend: 0, impressions: 0, clicks: 0, leads: 0, costPerLead: null, error: msg };
  }
}

// ---------- META : analyse détaillée pour l'expert pubs ----------
// Semaine en cours vs semaine précédente, détail par ensemble de publicités (ad set) et par publicité,
// tendance jour par jour. Tout en lecture seule.
const r2 = (n: number) => Math.round(n * 100) / 100;
const ymd = (d: Date) => d.toISOString().slice(0, 10);

function rowMetrics(r: any) {
  const spend = Number(r.spend || 0);
  const leads = countLeads(r.actions);
  const purchases = countPurchases(r.actions);
  const value = countPurchases(r.action_values);
  const impressions = Number(r.impressions || 0);
  const clicks = Number(r.inline_link_clicks || r.clicks || 0);
  return {
    spend: r2(spend),
    impressions,
    reach: r.reach !== undefined ? Number(r.reach) : undefined,
    frequency: r.frequency !== undefined ? r2(Number(r.frequency)) : undefined,
    clicks,
    ctr: impressions ? r2((clicks / impressions) * 100) : null,
    cpc: clicks ? r2(spend / clicks) : null,
    cpm: impressions ? r2((spend / impressions) * 1000) : null,
    leads,
    cpl: leads ? r2(spend / leads) : null,
    purchases,
    roas: value && spend ? r2(value / spend) : null,
  };
}

export async function getMetaDeepDive(adAccountId: string) {
  const version = process.env.META_API_VERSION || 'v23.0';
  const id = String(adAccountId).trim().replace(/^(a*act_)+/i, '').replace(/[^\d]/g, '');
  const base = `${process.env.META_GRAPH_BASE || 'https://graph.facebook.com'}/${version}/act_${id}`;
  const token = process.env.META_ACCESS_TOKEN;
  const today = new Date();
  const d = (n: number) => { const x = new Date(today); x.setDate(x.getDate() - n); return ymd(x); };
  const cur = { since: d(7), until: d(1) };
  const prev = { since: d(14), until: d(8) };
  const F = 'spend,impressions,reach,frequency,clicks,inline_link_clicks,actions,action_values,account_currency';
  const get = (params: any) => axios.get(`${base}/insights`, { params: { access_token: token, ...params }, timeout: 30000 }).then((r) => r.data?.data || []);
  try {
    const [nowAcc, prevAcc, adsets, ads, daily] = await Promise.all([
      get({ fields: F, time_range: JSON.stringify(cur) }),
      get({ fields: F, time_range: JSON.stringify(prev) }),
      get({ fields: `campaign_name,adset_name,adset_id,${F}`, level: 'adset', time_range: JSON.stringify(cur), limit: 50, sort: 'spend_descending' }),
      get({ fields: `campaign_name,adset_name,ad_name,ad_id,${F}`, level: 'ad', time_range: JSON.stringify(cur), limit: 40, sort: 'spend_descending' }),
      get({ fields: 'spend,actions,impressions,clicks,inline_link_clicks', time_range: JSON.stringify(cur), time_increment: 1 }),
    ]);
    const a = rowMetrics(nowAcc[0] || {});
    const p = rowMetrics(prevAcc[0] || {});
    const pct = (x: number | null | undefined, y: number | null | undefined) => (x != null && y ? Math.round(((x - y) / y) * 100) : null);
    const adsetRows = adsets.map((r: any) => ({ campagne: r.campaign_name, ensemble: r.adset_name, ...rowMetrics(r) }));
    const adRows = ads.map((r: any) => ({ campagne: r.campaign_name, ensemble: r.adset_name, pub: r.ad_name, ...rowMetrics(r) }));

    // Signaux calculés (sans IA) pour guider l'analyse
    const signals: string[] = [];
    const ch = { depense: pct(a.spend, p.spend), leads: pct(a.leads, p.leads), cpl: pct(a.cpl, p.cpl), ctr: pct(a.ctr, p.ctr), cpm: pct(a.cpm, p.cpm) };
    if (ch.cpl !== null && ch.cpl >= 25) signals.push(`Coût par lead en hausse de ${ch.cpl} % sur 7 jours`);
    if (ch.cpl !== null && ch.cpl <= -20) signals.push(`Coût par lead en baisse de ${-ch.cpl} % : ce qui marche est à renforcer`);
    if (ch.ctr !== null && ch.ctr <= -25) signals.push(`Taux de clic en baisse de ${-ch.ctr} % (usure des créas ?)`);
    for (const s of adsetRows) {
      const share = a.spend ? s.spend / a.spend : 0;
      if (share >= 0.1 && s.leads === 0 && a.leads > 0) signals.push(`« ${s.ensemble} » dépense ${s.spend} sans aucun lead`);
      else if (share >= 0.1 && s.cpl && a.cpl && s.cpl > a.cpl * 1.5) signals.push(`« ${s.ensemble} » : CPL ${s.cpl}, ${Math.round((s.cpl / a.cpl - 1) * 100)} % au-dessus de la moyenne`);
      if (s.frequency && s.frequency >= 3.5) signals.push(`« ${s.ensemble} » : fréquence ${s.frequency} (audience saturée)`);
      if (s.ctr !== null && s.impressions > 2000 && s.ctr < 0.6) signals.push(`« ${s.ensemble} » : taux de clic faible (${s.ctr} %)`);
    }
    const best = adsetRows.filter((s: any) => s.cpl).sort((x: any, y: any) => x.cpl - y.cpl)[0];
    if (best && a.cpl && best.cpl < a.cpl * 0.75 && adsetRows.length > 1) signals.push(`Meilleur ensemble : « ${best.ensemble} » à ${best.cpl} par lead`);

    return {
      devise: nowAcc[0]?.account_currency || prevAcc[0]?.account_currency,
      periode: `${cur.since} → ${cur.until}`,
      semaine: a,
      semaine_precedente: p,
      evolution_pct: ch,
      ensembles: adsetRows.slice(0, 25),
      publicites: adRows.slice(0, 20),
      jour_par_jour: daily.map((r: any) => ({ jour: r.date_start, depense: r2(Number(r.spend || 0)), leads: countLeads(r.actions) })),
      signaux: signals.slice(0, 12),
    };
  } catch (e: any) {
    return { error: e.response?.data?.error?.message || e.message };
  }
}
