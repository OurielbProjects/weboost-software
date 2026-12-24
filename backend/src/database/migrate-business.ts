import { pool } from './connection';

// Comptes « à moi » / clients, et facturation mensuelle prévue par client
export async function migrateBusiness() {
  await pool.query(`ALTER TABLE customers ADD COLUMN IF NOT EXISTS account_type VARCHAR(20) DEFAULT 'client'`);
  await pool.query(`ALTER TABLE customers ADD COLUMN IF NOT EXISTS monthly_fee NUMERIC(12,2)`);
  await pool.query(`ALTER TABLE customers ADD COLUMN IF NOT EXISTS billing_currency VARCHAR(3) DEFAULT 'ILS'`);
  await pool.query(`ALTER TABLE customers ADD COLUMN IF NOT EXISTS extra_services JSONB DEFAULT '[]'::jsonb`);
  // Weboost elle-même est forcément un compte à moi
  await pool.query(`UPDATE customers SET account_type = 'internal' WHERE account_type = 'client' AND name ILIKE 'weboost%' AND NOT EXISTS (SELECT 1 FROM customers WHERE account_type = 'internal')`);
  console.log('✅ Migration comptes et facturation : colonnes prêtes');
}

export interface ExtraService { id: string; label: string; amount: number; recurring: boolean; month?: string | null; note?: string }

// Montant facturé par mois pour un compte client : forfait + extras récurrents (+ extras ponctuels du mois donné)
export function monthlyBilling(c: any, month = new Date().toISOString().slice(0, 7)) {
  const extras: ExtraService[] = Array.isArray(c.extra_services) ? c.extra_services : [];
  const fee = Number(c.monthly_fee || 0);
  const recurring = extras.filter((e) => e.recurring).reduce((s, e) => s + Number(e.amount || 0), 0);
  const oneOff = extras.filter((e) => !e.recurring && e.month === month).reduce((s, e) => s + Number(e.amount || 0), 0);
  return { fee, recurring, oneOff, total: fee + recurring + oneOff, mrr: fee + recurring, currency: c.billing_currency || 'ILS' };
}
