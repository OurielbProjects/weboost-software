import axios from 'axios';

// Connecteur SUMIT (lecture seule) : liste des documents comptables et statut de paiement.
// API : https://api.sumit.co.il — chaque requête porte { Credentials: { CompanyID, APIKey } }.
// Doc : https://app.sumit.co.il/swagger/v1/swagger.json (POST /accounting/documents/list/)

export interface SumitDocument {
  id: number;
  number: number | null;
  type: string | number;
  customerId: number;
  customerName: string;
  date: string | null;
  dueDate: string | null;
  amount: number;
  currency: string;
  isClosed: boolean | null;
  description: string;
  downloadUrl: string | null;
  paymentUrl: string | null;
  status: 'paid' | 'unpaid' | 'overdue' | 'unknown';
  daysLate: number;
}

const BASE = 'https://api.sumit.co.il';

export function isSumitConfigured(): boolean {
  return !!(process.env.SUMIT_COMPANY_ID && process.env.SUMIT_API_KEY);
}

function credentials() {
  return {
    CompanyID: Number(process.env.SUMIT_COMPANY_ID),
    APIKey: process.env.SUMIT_API_KEY,
  };
}

const CURRENCY: Record<string, string> = { '0': 'ILS', '1': 'USD', '2': 'EUR', ILS: 'ILS', USD: 'USD', EUR: 'EUR' };

// Types de documents à considérer comme « à encaisser » (factures). Par défaut tout sauf les reçus.
// SUMIT_INVOICE_TYPES="1,3" permet de restreindre une fois les codes confirmés dans ton compte.
function isInvoiceType(type: any): boolean {
  const allowed = (process.env.SUMIT_INVOICE_TYPES || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (allowed.length === 0) return true;
  return allowed.includes(String(type));
}

const caches = new Map<number, { at: number; docs: SumitDocument[] }>();

export async function listSumitDocuments(daysBack = 120, force = false): Promise<SumitDocument[]> {
  if (!isSumitConfigured()) return [];
  const cache = caches.get(daysBack);
  if (!force && cache && Date.now() - cache.at < 10 * 60 * 1000) return cache.docs;

  const dateFrom = new Date(Date.now() - daysBack * 24 * 3600 * 1000).toISOString();
  const docs: SumitDocument[] = [];
  let startIndex = 0;
  const pageSize = 200;

  for (let page = 0; page < 20; page++) {
    const res = await axios.post(
      `${BASE}/accounting/documents/list/`,
      {
        Credentials: credentials(),
        DateFrom: dateFrom,
        DateTo: new Date().toISOString(),
        IncludeDrafts: false,
        Paging: { StartIndex: startIndex, PageSize: pageSize },
      },
      { timeout: 30000 }
    );
    const body = res.data || {};
    if (body.Status !== undefined && String(body.Status) !== '0' && body.Status !== 'Success') {
      throw new Error(`SUMIT: ${body.UserErrorMessage || body.TechnicalErrorDetails || 'erreur inconnue'}`);
    }
    const list = body.Data?.Documents || [];
    for (const d of list) {
      if (!isInvoiceType(d.Type)) continue;
      const due = d.DueDate ? new Date(d.DueDate) : null;
      const daysLate = due && d.IsClosed === false ? Math.floor((Date.now() - due.getTime()) / 86400000) : 0;
      let status: SumitDocument['status'] = 'unknown';
      if (d.IsClosed === true) status = 'paid';
      else if (d.IsClosed === false) status = daysLate > 0 ? 'overdue' : 'unpaid';
      docs.push({
        id: d.DocumentID,
        number: d.DocumentNumber ?? null,
        type: d.Type,
        customerId: d.CustomerID,
        customerName: d.CustomerName || '—',
        date: d.Date || null,
        dueDate: d.DueDate || null,
        amount: Number(d.DocumentValue ?? d.CompanyValue ?? 0),
        currency: CURRENCY[String(d.Currency)] || String(d.Currency ?? 'ILS'),
        isClosed: d.IsClosed ?? null,
        description: d.Description || '',
        downloadUrl: d.DocumentDownloadURL || null,
        paymentUrl: d.DocumentPaymentURL || null,
        status,
        daysLate: Math.max(0, daysLate),
      });
    }
    if (!body.Data?.HasNextPage) break;
    startIndex += pageSize;
  }

  docs.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  caches.set(daysBack, { at: Date.now(), docs });
  return docs;
}

export function summarizeDocuments(docs: SumitDocument[]) {
  const totals: Record<string, { paid: number; unpaid: number; overdue: number }> = {};
  for (const d of docs) {
    const t = (totals[d.currency] ||= { paid: 0, unpaid: 0, overdue: 0 });
    if (d.status === 'paid') t.paid += d.amount;
    if (d.status === 'unpaid') t.unpaid += d.amount;
    if (d.status === 'overdue') t.overdue += d.amount;
  }
  return {
    totals,
    unpaidCount: docs.filter((d) => d.status === 'unpaid').length,
    overdueCount: docs.filter((d) => d.status === 'overdue').length,
    overdue: docs.filter((d) => d.status === 'overdue').map((d) => ({ customer: d.customerName, amount: d.amount, currency: d.currency, daysLate: d.daysLate, number: d.number })),
  };
}
