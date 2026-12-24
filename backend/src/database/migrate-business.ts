import { pool } from './connection';

// Comptes « à moi » / clients, et facturation mensuelle prévue par client
export async function migrateBusiness() {
  await pool.query(`ALTER TABLE customers ADD COLUMN IF NOT EXISTS account_type VARCHAR(20) DEFAULT 'client'`);
  await pool.query(`ALTER TABLE customers ADD COLUMN IF NOT EXISTS monthly_fee NUMERIC(12,2)`);
  await pool.query(`ALTER TABLE customers ADD COLUMN IF NOT EXISTS billing_currency VARCHAR(3) DEFAULT 'ILS'`);
  await pool.query(`ALTER TABLE customers ADD COLUMN IF NOT EXISTS extra_services JSONB DEFAULT '[]'::jsonb`);
  // HT / TTC et taux de TVA (18 % en Israël, 0 % pour un client à l'étranger)
  const hadVat = (await pool.query(`SELECT 1 FROM information_schema.columns WHERE table_name = 'customers' AND column_name = 'vat_rate'`)).rowCount;
  await pool.query(`ALTER TABLE customers ADD COLUMN IF NOT EXISTS price_basis VARCHAR(3) DEFAULT 'HT'`);
  await pool.query(`ALTER TABLE customers ADD COLUMN IF NOT EXISTS vat_rate NUMERIC(5,2) DEFAULT 18`);
  // première fois : les clients facturés en devise étrangère sont très probablement à l'étranger (TVA 0 %)
  if (!hadVat) await pool.query(`UPDATE customers SET vat_rate = 0 WHERE COALESCE(billing_currency, 'ILS') <> 'ILS'`);
  // Weboost elle-même est forcément un compte à moi
  await pool.query(`UPDATE customers SET account_type = 'internal' WHERE account_type = 'client' AND name ILIKE 'weboost%' AND NOT EXISTS (SELECT 1 FROM customers WHERE account_type = 'internal')`);
  console.log('✅ Migration comptes et facturation : colonnes prêtes');
}

export interface ExtraService { id: string; label: string; amount: number; recurring: boolean; month?: string | null; note?: string }

// Montant facturé par mois pour un compte client : forfait + extras récurrents (+ extras ponctuels du mois donné)
// Les montants sont saisis HT ou TTC (price_basis) ; on renvoie toujours les deux.
export function monthlyBilling(c: any, month = new Date().toISOString().slice(0, 7)) {
  const extras: ExtraService[] = Array.isArray(c.extra_services) ? c.extra_services : [];
  const rate = c.vat_rate == null ? 18 : Number(c.vat_rate);
  const ttcInput = c.price_basis === 'TTC';
  const toHt = (n: number) => (ttcInput ? n / (1 + rate / 100) : n);
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const fee = Number(c.monthly_fee || 0);
  const recurring = extras.filter((e) => e.recurring).reduce((s, e) => s + Number(e.amount || 0), 0);
  const oneOff = extras.filter((e) => !e.recurring && e.month === month).reduce((s, e) => s + Number(e.amount || 0), 0);
  const mrrHt = r2(toHt(fee + recurring));
  const totalHt = r2(toHt(fee + recurring + oneOff));
  return {
    fee, recurring, oneOff, currency: c.billing_currency || 'ILS', vatRate: rate, basis: ttcInput ? 'TTC' : 'HT',
    mrr: mrrHt, total: totalHt, // chiffre d'affaires = hors taxes
    mrrTtc: r2(mrrHt * (1 + rate / 100)), totalTtc: r2(totalHt * (1 + rate / 100)),
  };
}
