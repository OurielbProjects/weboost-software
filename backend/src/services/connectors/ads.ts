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
  const base = `https://graph.facebook.com/${version}/act_${id}`;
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
