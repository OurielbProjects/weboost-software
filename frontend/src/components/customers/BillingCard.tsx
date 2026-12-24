import { useEffect, useMemo, useState } from 'react';
import axios from '../../utils/api';
import { Wallet, Plus, Trash2, Save, Loader2, Repeat, CalendarDays, Check } from 'lucide-react';

export interface ExtraService { id: string; label: string; amount: number | string; recurring: boolean; month?: string | null; note?: string }

export const CURRENCY_SYMBOL: Record<string, string> = { ILS: '₪', EUR: '€', USD: '$', GBP: '£' };
export const fmtMoney = (n: number, cur = 'ILS') =>
  `${Math.round(n).toLocaleString('fr-FR')} ${CURRENCY_SYMBOL[cur] || cur}`;

const thisMonth = () => new Date().toISOString().slice(0, 7);
const newId = () => Math.random().toString(36).slice(2, 10);

export function billingOf(c: { monthly_fee?: any; billing_currency?: string; extra_services?: any }, month = thisMonth()) {
  const extras: ExtraService[] = Array.isArray(c.extra_services) ? c.extra_services : [];
  const fee = Number(c.monthly_fee || 0);
  const recurring = extras.filter((e) => e.recurring).reduce((s, e) => s + Number(e.amount || 0), 0);
  const oneOff = extras.filter((e) => !e.recurring && e.month === month).reduce((s, e) => s + Number(e.amount || 0), 0);
  return { fee, recurring, oneOff, mrr: fee + recurring, total: fee + recurring + oneOff, currency: c.billing_currency || 'ILS' };
}

interface Props {
  customerId: number;
  initial: { monthly_fee?: any; billing_currency?: string; extra_services?: any };
  onSaved?: (c: any) => void;
}

export default function BillingCard({ customerId, initial, onSaved }: Props) {
  const [fee, setFee] = useState<string>(initial.monthly_fee != null ? String(Number(initial.monthly_fee)) : '');
  const [currency, setCurrency] = useState(initial.billing_currency || 'ILS');
  const [extras, setExtras] = useState<ExtraService[]>(Array.isArray(initial.extra_services) ? initial.extra_services : []);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => { setDirty(true); setSaved(false); }, [fee, currency, extras]);
  useEffect(() => { setDirty(false); }, []);

  const b = useMemo(() => billingOf({ monthly_fee: fee, billing_currency: currency, extra_services: extras }), [fee, currency, extras]);
  const upd = (i: number, patch: Partial<ExtraService>) => setExtras((xs) => xs.map((x, k) => (k === i ? { ...x, ...patch } : x)));

  const save = async () => {
    setSaving(true); setError('');
    try {
      const r = await axios.put(`/api/customers/${customerId}`, {
        monthly_fee: fee === '' ? null : Number(fee),
        billing_currency: currency,
        extra_services: extras.filter((e) => String(e.label).trim()),
      });
      setExtras(r.data.customer.extra_services || []);
      setSaved(true);
      setTimeout(() => setDirty(false), 0);
      onSaved?.(r.data.customer);
    } catch (e: any) {
      setError(e.response?.data?.error || 'Enregistrement impossible');
    } finally {
      setSaving(false);
    }
  };

  const sym = CURRENCY_SYMBOL[currency] || currency;

  return (
    <div className="card mb-6">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <h2 className="text-xl font-bold text-gray-900 dark:text-gray-100 flex items-center gap-2"><Wallet size={20} className="text-primary-500" /> Facturation</h2>
        <div className="flex items-center gap-4 text-sm">
          <span className="text-gray-500 dark:text-gray-400">Par mois : <b className="text-gray-900 dark:text-gray-100 text-base">{fmtMoney(b.mrr, currency)}</b></span>
          {b.oneOff > 0 && <span className="text-gray-500 dark:text-gray-400">Ce mois-ci : <b className="text-gray-900 dark:text-gray-100 text-base">{fmtMoney(b.total, currency)}</b></span>}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-4 mb-6 max-w-md">
        <div>
          <label className="block text-sm font-medium mb-2 text-gray-700 dark:text-gray-300">Forfait mensuel</label>
          <div className="relative">
            <input type="number" min="0" step="1" inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)} className="input pr-10" placeholder="ex. 1500" />
            <span className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400">{sym}</span>
          </div>
        </div>
        <div>
          <label className="block text-sm font-medium mb-2 text-gray-700 dark:text-gray-300">Devise</label>
          <select value={currency} onChange={(e) => setCurrency(e.target.value)} className="input">
            <option value="ILS">₪ Shekel</option>
            <option value="EUR">€ Euro</option>
            <option value="USD">$ Dollar</option>
            <option value="GBP">£ Livre</option>
          </select>
        </div>
      </div>

      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">Services en extra</h3>
        <button type="button" onClick={() => setExtras((xs) => [...xs, { id: newId(), label: '', amount: '', recurring: false, month: thisMonth() }])}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-primary-600 dark:text-primary-400 hover:underline">
          <Plus size={15} /> Ajouter un extra
        </button>
      </div>

      {extras.length === 0 ? (
        <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">Aucun extra. Exemple : une vidéo en plus, un budget de boost, une landing page.</p>
      ) : (
        <div className="space-y-2 mb-4">
          {extras.map((x, i) => (
            <div key={x.id} className="grid grid-cols-[1fr_7rem_auto] sm:grid-cols-[1fr_8rem_auto_9.5rem_auto] gap-2 items-center rounded-xl bg-gray-50 dark:bg-white/[0.03] p-2">
              <input value={x.label} onChange={(e) => upd(i, { label: e.target.value })} className="input !py-2" placeholder="Service (ex. vidéo Reel)" aria-label="Nom du service" />
              <div className="relative">
                <input type="number" min="0" value={x.amount} onChange={(e) => upd(i, { amount: e.target.value })} className="input !py-2 pr-8" placeholder="Montant" aria-label="Montant" />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm">{sym}</span>
              </div>
              <button type="button" onClick={() => upd(i, { recurring: !x.recurring, month: x.recurring ? thisMonth() : null })}
                title={x.recurring ? 'Facturé chaque mois' : 'Facturé une seule fois'}
                className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-medium whitespace-nowrap transition ${x.recurring ? 'bg-primary-500/10 text-primary-700 dark:text-primary-300' : 'bg-gray-200/70 dark:bg-white/[0.06] text-gray-600 dark:text-gray-300'}`}>
                {x.recurring ? <><Repeat size={13} /> Chaque mois</> : <><CalendarDays size={13} /> Une fois</>}
              </button>
              {!x.recurring ? (
                <input type="month" value={x.month || ''} onChange={(e) => upd(i, { month: e.target.value })} className="input !py-2 col-span-2 sm:col-span-1" aria-label="Mois facturé" />
              ) : <span className="hidden sm:block" />}
              <button type="button" onClick={() => setExtras((xs) => xs.filter((_, k) => k !== i))} className="p-2 rounded-lg text-red-500 hover:bg-red-500/10 justify-self-end" aria-label="Retirer cet extra"><Trash2 size={16} /></button>
            </div>
          ))}
        </div>
      )}

      <div className="flex items-center gap-3">
        <button type="button" onClick={save} disabled={saving || !dirty} className="btn btn-primary flex items-center gap-2">
          {saving ? <Loader2 size={16} className="animate-spin" /> : saved && !dirty ? <Check size={16} /> : <Save size={16} />}
          {saved && !dirty ? 'Enregistré' : 'Enregistrer la facturation'}
        </button>
        {error && <span className="text-sm text-red-500">{error}</span>}
      </div>
    </div>
  );
}
