import { useEffect, useMemo, useState } from 'react';
import axios from '../../utils/api';
import { Wallet, Plus, Trash2, Save, Loader2, Repeat, CalendarDays, Check } from 'lucide-react';

export interface ExtraService { id: string; label: string; amount: number | string; recurring: boolean; month?: string | null; note?: string }

export const CURRENCY_SYMBOL: Record<string, string> = { ILS: '₪', EUR: '€', USD: '$', GBP: '£' };
export const fmtMoney = (n: number, cur = 'ILS') =>
  `${Math.round(n).toLocaleString('fr-FR')} ${CURRENCY_SYMBOL[cur] || cur}`;

const thisMonth = () => new Date().toISOString().slice(0, 7);
const newId = () => Math.random().toString(36).slice(2, 10);

// Montants saisis HT ou TTC ; mrr / total sont toujours HORS TAXES (le chiffre d'affaires), *Ttc avec la TVA
export function billingOf(c: { monthly_fee?: any; billing_currency?: string; extra_services?: any; price_basis?: string; vat_rate?: any }, month = thisMonth()) {
  const extras: ExtraService[] = Array.isArray(c.extra_services) ? c.extra_services : [];
  const rate = c.vat_rate == null || c.vat_rate === '' ? 18 : Number(c.vat_rate);
  const toHt = (n: number) => (c.price_basis === 'TTC' ? n / (1 + rate / 100) : n);
  const fee = Number(c.monthly_fee || 0);
  const recurring = extras.filter((e) => e.recurring).reduce((s, e) => s + Number(e.amount || 0), 0);
  const oneOff = extras.filter((e) => !e.recurring && e.month === month).reduce((s, e) => s + Number(e.amount || 0), 0);
  const mrr = toHt(fee + recurring), total = toHt(fee + recurring + oneOff);
  return {
    fee, recurring, oneOff, mrr, total, currency: c.billing_currency || 'ILS', vatRate: rate, basis: c.price_basis === 'TTC' ? 'TTC' : 'HT',
    mrrVat: mrr * rate / 100, mrrTtc: mrr * (1 + rate / 100), totalTtc: total * (1 + rate / 100),
  };
}

interface Props {
  customerId: number;
  initial: { monthly_fee?: any; billing_currency?: string; extra_services?: any; price_basis?: string; vat_rate?: any };
  onSaved?: (c: any) => void;
}

export default function BillingCard({ customerId, initial, onSaved }: Props) {
  const [fee, setFee] = useState<string>(initial.monthly_fee != null ? String(Number(initial.monthly_fee)) : '');
  const [currency, setCurrency] = useState(initial.billing_currency || 'ILS');
  const [basis, setBasis] = useState<'HT' | 'TTC'>(initial.price_basis === 'TTC' ? 'TTC' : 'HT');
  const [vat, setVat] = useState<string>(initial.vat_rate != null ? String(Number(initial.vat_rate)) : '18');
  const [extras, setExtras] = useState<ExtraService[]>(Array.isArray(initial.extra_services) ? initial.extra_services : []);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => { setDirty(true); setSaved(false); }, [fee, currency, extras, basis, vat]);
  useEffect(() => { setDirty(false); }, []);

  const b = useMemo(() => billingOf({ monthly_fee: fee, billing_currency: currency, extra_services: extras, price_basis: basis, vat_rate: vat }), [fee, currency, extras, basis, vat]);
  const presetVat = vat === '18' || vat === '0';
  const upd = (i: number, patch: Partial<ExtraService>) => setExtras((xs) => xs.map((x, k) => (k === i ? { ...x, ...patch } : x)));

  const save = async () => {
    setSaving(true); setError('');
    try {
      const r = await axios.put(`/api/customers/${customerId}`, {
        monthly_fee: fee === '' ? null : Number(fee),
        billing_currency: currency,
        price_basis: basis,
        vat_rate: vat === '' ? 0 : Number(vat),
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
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,17rem)] gap-6 mb-6">
      <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_auto] gap-4 items-end">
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
        <div>
          <label className="block text-sm font-medium mb-2 text-gray-700 dark:text-gray-300">Montants saisis</label>
          <div className="inline-flex rounded-xl bg-gray-100 dark:bg-white/[0.05] p-1 text-sm h-[46px] items-center" role="group" aria-label="Montants HT ou TTC">
            {(['HT', 'TTC'] as const).map((k) => (
              <button type="button" key={k} onClick={() => setBasis(k)} className={`px-3 py-1.5 rounded-lg transition ${basis === k ? 'bg-white dark:bg-white/10 shadow-sm font-semibold text-gray-900 dark:text-gray-100' : 'text-gray-500 dark:text-gray-400'}`}>{k}</button>
            ))}
          </div>
        </div>
      </div>
      <div>
        <label className="block text-sm font-medium mb-2 text-gray-700 dark:text-gray-300">TVA</label>
        <div className="flex flex-wrap items-center gap-2">
          {[['18', '18 % · Israël'], ['0', '0 % · client à l’étranger']].map(([v, l]) => (
            <button type="button" key={v} onClick={() => setVat(v)}
              className={`px-3 py-2 rounded-xl text-sm border transition ${vat === v ? 'border-primary-500 bg-primary-500/10 font-semibold text-gray-900 dark:text-gray-100' : 'border-gray-200 dark:border-white/10 text-gray-600 dark:text-gray-300'}`}>{l}</button>
          ))}
          <div className="relative">
            <input type="number" min="0" max="50" step="0.5" value={presetVat ? '' : vat} onChange={(e) => setVat(e.target.value)} placeholder="Autre" aria-label="Autre taux de TVA"
              className={`input !py-2 !w-24 pr-7 text-sm ${!presetVat ? 'border-primary-500' : ''}`} />
            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm">%</span>
          </div>
        </div>
      </div>
      </div>

      {/* récapitulatif du mois */}
      <div className="rounded-2xl bg-gray-50 dark:bg-white/[0.03] p-4 text-sm space-y-1.5 self-start">
        <div className="text-[11px] font-bold tracking-widest text-gray-500 mb-1">CHAQUE MOIS</div>
        <div className="flex justify-between"><span className="text-gray-500">Hors taxes</span><b className="text-gray-900 dark:text-gray-100">{fmtMoney(b.mrr, currency)}</b></div>
        <div className="flex justify-between"><span className="text-gray-500">TVA {String(b.vatRate).replace('.', ',')} %</span><span className="text-gray-700 dark:text-gray-300">{fmtMoney(b.mrrVat, currency)}</span></div>
        <div className="flex justify-between border-t border-gray-200 dark:border-white/10 pt-1.5"><span className="text-gray-500">TTC (facturé)</span><b className="text-gray-900 dark:text-gray-100 text-base">{fmtMoney(b.mrrTtc, currency)}</b></div>
        {b.oneOff > 0 && <div className="text-xs pt-2"><div className="text-gray-500">Ce mois-ci avec les extras ponctuels</div><div className="font-semibold text-gray-800 dark:text-gray-200">{fmtMoney(b.total, currency)} HT · {fmtMoney(b.totalTtc, currency)} TTC</div></div>}
        {b.vatRate === 0 && <p className="text-[11px] text-gray-400 pt-1">Client à l'étranger : export de services, TVA à 0 %.</p>}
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
            <div key={x.id} title={`Montant ${basis}`} className="grid grid-cols-[1fr_7rem_auto] sm:grid-cols-[1fr_8rem_auto_9.5rem_auto] gap-2 items-center rounded-xl bg-gray-50 dark:bg-white/[0.03] p-2">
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
