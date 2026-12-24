import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from '../utils/api';
import { Plus, Mail, Phone, Globe, Calendar, FileText, Trash2, Edit2, UserCheck, UserX } from 'lucide-react';
import { useAuthStore } from '../store/authStore';
import ServicePicker from '../components/ServicePicker';
import { billingOf, fmtMoney, CURRENCY_SYMBOL } from '../components/customers/BillingCard';
import { Building2, Wallet } from 'lucide-react';

interface ApiKey {
  type: 'pagespeed' | 'analytics' | 'google-ads';
  key: string;
}

interface Customer {
  id: number;
  name: string;
  email?: string;
  phone?: string;
  address?: string;
  company_number?: string;
  website_url?: string;
  collaboration_start_date?: string;
  services?: string[];
  custom_fields?: any;
  api_keys?: ApiKey[];
  user_id?: number | null;
  is_active_client?: boolean;
  account_type?: 'client' | 'internal';
  monthly_fee?: number | string | null;
  billing_currency?: string;
  extra_services?: any[];
  price_basis?: 'HT' | 'TTC';
  vat_rate?: number | string | null;
}

interface ClientUser {
  id: number;
  name: string;
  email: string;
}

export default function Customers() {
  const { user } = useAuthStore();
  const navigate = useNavigate();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [clientUsers, setClientUsers] = useState<ClientUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    phone: '',
    address: '',
    company_number: '',
    website_url: '',
    collaboration_start_date: '',
    services: [] as string[],
    api_keys: [] as ApiKey[],
    user_id: '' as string,
    account_type: 'client' as 'client' | 'internal',
    monthly_fee: '' as string,
    billing_currency: 'ILS',
    price_basis: 'HT' as 'HT' | 'TTC',
    vat_rate: '18',
  });
  const [tab, setTab] = useState<'clients' | 'internal' | 'former'>('clients');

  useEffect(() => {
    fetchCustomers();
    if (user?.role === 'admin') {
      axios.get('/api/users').then((r) => {
        const all = r.data.users ?? [];
        setClientUsers(all.filter((u: any) => u.role === 'client'));
      }).catch(() => {});
    }
  }, [user]);

  const fetchCustomers = async () => {
    try {
      const response = await axios.get('/api/customers');
      setCustomers(response.data.customers || []);
    } catch (error) {
      console.error('Error fetching customers:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (user?.role !== 'admin') return;
    const payload = { ...formData, monthly_fee: formData.monthly_fee === '' ? null : Number(formData.monthly_fee), vat_rate: Number(formData.vat_rate || 0) };

    try {
      if (editingCustomer) {
        await axios.put(`/api/customers/${editingCustomer.id}`, payload);
      } else {
        await axios.post('/api/customers', payload);
      }
      setShowModal(false);
      setEditingCustomer(null);
      setFormData({
        name: '',
        email: '',
        phone: '',
        address: '',
        company_number: '',
        website_url: '',
        collaboration_start_date: '',
        services: [],
        api_keys: [],
        user_id: '',
        account_type: 'client',
        monthly_fee: '',
        billing_currency: 'ILS',
        price_basis: 'HT',
        vat_rate: '18',
      });
      fetchCustomers();
    } catch (error: any) {
      console.error('Error saving customer:', error);
      alert(error.response?.data?.error || 'Erreur lors de la sauvegarde du client');
    }
  };

  const handleEdit = (customer: Customer) => {
    setEditingCustomer(customer);
    setFormData({
      name: customer.name,
      email: customer.email || '',
      phone: customer.phone || '',
      address: customer.address || '',
      company_number: customer.company_number || '',
      website_url: customer.website_url || '',
      collaboration_start_date: customer.collaboration_start_date || '',
      services: Array.isArray(customer.services) ? customer.services : [],
      api_keys: Array.isArray(customer.api_keys) ? customer.api_keys : [],
      user_id: customer.user_id != null ? String(customer.user_id) : '',
      account_type: customer.account_type || 'client',
      monthly_fee: customer.monthly_fee != null ? String(Number(customer.monthly_fee)) : '',
      billing_currency: customer.billing_currency || 'ILS',
      price_basis: customer.price_basis === 'TTC' ? 'TTC' : 'HT',
      vat_rate: customer.vat_rate != null ? String(Number(customer.vat_rate)) : '18',
    });
    setShowModal(true);
  };

  const addApiKey = () => {
    setFormData({
      ...formData,
      api_keys: [...formData.api_keys, { type: 'pagespeed', key: '' }],
    });
  };

  const removeApiKey = (index: number) => {
    setFormData({
      ...formData,
      api_keys: formData.api_keys.filter((_, i) => i !== index),
    });
  };

  const updateApiKey = (index: number, field: 'type' | 'key', value: string) => {
    const updated = [...formData.api_keys];
    updated[index] = { ...updated[index], [field]: value };
    setFormData({ ...formData, api_keys: updated });
  };

  const deleteCustomer = async (id: number) => {
    if (!confirm('Êtes-vous sûr de vouloir supprimer ce client ? Cette action supprimera également tous les projets associés.')) return;
    try {
      await axios.delete(`/api/customers/${id}`);
      fetchCustomers();
    } catch (error: any) {
      console.error('Error deleting customer:', error);
      alert(error.response?.data?.error || 'Erreur lors de la suppression');
    }
  };

  const isInternal = (c: Customer) => c.account_type === 'internal';
  const isActive = (c: Customer) => c.is_active_client !== false;
  const counts = {
    clients: customers.filter((c) => !isInternal(c) && isActive(c)).length,
    internal: customers.filter(isInternal).length,
    former: customers.filter((c) => !isInternal(c) && !isActive(c)).length,
    noFee: customers.filter((c) => !isInternal(c) && isActive(c) && !billingOf(c).mrr).length,
  };
  const mrr: Record<string, number> = {};
  for (const c of customers) {
    if (isInternal(c) || !isActive(c)) continue;
    const b = billingOf(c);
    if (b.mrr) mrr[b.currency] = (mrr[b.currency] || 0) + b.mrr;
  }
  const shown = user?.role !== 'admin' ? customers : customers.filter((c) =>
    tab === 'internal' ? isInternal(c) : tab === 'former' ? !isInternal(c) && !isActive(c) : !isInternal(c) && isActive(c));

  if (loading) {
    return <div className="text-center py-12">Chargement...</div>;
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-4 mb-8">
        <div>
          <h1 className="text-3xl font-bold text-gray-900 dark:text-gray-100">Customers</h1>
          <p className="text-gray-600 dark:text-gray-400 mt-2">Vos clients et vos propres projets</p>
        </div>
        {user?.role === 'admin' && (
          <button
            onClick={() => { setEditingCustomer(null); setFormData((f) => ({ ...f, account_type: tab === 'internal' ? 'internal' : 'client' })); setShowModal(true); }}
            className="btn btn-primary flex items-center gap-2"
          >
            <Plus size={20} />
            {tab === 'internal' ? 'Nouveau projet à moi' : 'Nouveau client'}
          </button>
        )}
      </div>

      {user?.role === 'admin' && (
        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
          <div className="inline-flex rounded-xl bg-gray-100 dark:bg-white/[0.05] p-1 text-sm">
            {([['clients', `Clients actifs (${counts.clients})`], ['internal', `À moi (${counts.internal})`], ['former', `Anciens clients (${counts.former})`]] as const).map(([k, l]) => (
              <button key={k} onClick={() => setTab(k)} className={`px-3 py-1.5 rounded-lg transition ${tab === k ? 'bg-white dark:bg-white/10 shadow-sm font-semibold text-gray-900 dark:text-gray-100' : 'text-gray-500 dark:text-gray-400'}`}>
                {l}
              </button>
            ))}
          </div>
          {tab === 'clients' && Object.keys(mrr).length > 0 && (
            <div className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
              <Wallet size={16} className="text-primary-500" />
              Facturé chaque mois : <b className="text-gray-900 dark:text-gray-100">{Object.entries(mrr).map(([cur, v]) => fmtMoney(v, cur)).join(' + ')} HT</b>
              {counts.noFee > 0 && <span className="text-gray-400">· {counts.noFee} sans montant</span>}
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {shown.map((customer) => (
          <div 
            key={customer.id} 
            className="card cursor-pointer hover:shadow-lg transition-shadow"
            onClick={() => navigate(`/customers/${customer.id}`)}
          >
            <div className="flex items-start justify-between mb-4">
              <div className="flex-1 min-w-0">
                <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mb-1">
                  {customer.name}
                </h3>
                <div className="flex flex-wrap items-center gap-2">
                  {isInternal(customer) ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-violet-500/10 text-violet-700 dark:text-violet-300">
                      <Building2 size={11} /> À moi
                    </span>
                  ) : (
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium ${
                      isActive(customer)
                        ? 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-300'
                        : 'bg-gray-100 dark:bg-gray-700 text-gray-500 dark:text-gray-400'
                    }`}>
                      {isActive(customer) ? <><UserCheck size={11} /> Client actif</> : <><UserX size={11} /> Ancien client</>}
                    </span>
                  )}
                  {!isInternal(customer) && billingOf(customer).mrr > 0 && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-primary-500/10 text-primary-700 dark:text-primary-300">
                      {fmtMoney(billingOf(customer).mrr, billingOf(customer).currency)} HT / mois{billingOf(customer).vatRate === 0 ? ' · TVA 0 %' : ''}
                    </span>
                  )}
                </div>
              </div>
              {user?.role === 'admin' && (
                <div className="flex items-center gap-2 ml-2" onClick={(e) => e.stopPropagation()}>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleEdit(customer);
                    }}
                    className="text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300"
                    title="Modifier"
                  >
                    <Edit2 size={18} />
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteCustomer(customer.id);
                    }}
                    className="text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300"
                    title="Supprimer"
                  >
                    <Trash2 size={18} />
                  </button>
                </div>
              )}
            </div>

            <div className="space-y-2">
              {customer.email && (
                <div className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400">
                  <Mail size={16} />
                  <span>{customer.email}</span>
                </div>
              )}

              {customer.phone && (
                <div className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400">
                  <Phone size={16} />
                  <span>{customer.phone}</span>
                </div>
              )}

              {customer.company_number && (
                <div className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400">
                  <FileText size={16} />
                  <span>SIRET: {customer.company_number}</span>
                </div>
              )}

              {customer.website_url && (
                <div className="flex items-center gap-2 text-sm">
                  <Globe size={16} />
                  <a
                    href={customer.website_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-primary-600 dark:text-primary-400 hover:underline"
                  >
                    {customer.website_url}
                  </a>
                </div>
              )}

              {customer.collaboration_start_date && (
                <div className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400">
                  <Calendar size={16} />
                  <span>
                    Depuis {new Date(customer.collaboration_start_date).toLocaleDateString('fr-FR')}
                  </span>
                </div>
              )}

              {customer.services && Array.isArray(customer.services) && customer.services.length > 0 && (
                <div className="mt-3">
                  <p className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Services :</p>
                  <div className="flex flex-wrap gap-2">
                    {customer.services.map((service, idx) => (
                      <span
                        key={idx}
                        className="px-2 py-1 bg-primary-100 dark:bg-primary-900 text-primary-700 dark:text-primary-300 rounded text-xs"
                      >
                        {service}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        ))}
      </div>

      {shown.length === 0 && (
        <div className="card text-center py-12">
          <p className="text-gray-600 dark:text-gray-400">Aucun client pour le moment</p>
        </div>
      )}

      {showModal && user?.role === 'admin' && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white dark:bg-surface-800 border border-gray-200 dark:border-white/10 rounded-2xl p-6 max-w-md w-full mx-4 max-h-[90vh] overflow-y-auto shadow-2xl">
            <h2 className="text-2xl font-bold mb-4">
              {editingCustomer ? (formData.account_type === 'internal' ? 'Modifier le projet' : 'Modifier le client') : (formData.account_type === 'internal' ? 'Nouveau projet à moi' : 'Nouveau client')}
            </h2>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-sm font-medium mb-2">Type de compte</label>
                <div className="grid grid-cols-2 gap-2">
                  {([['client', 'Client', 'je lui facture mes services'], ['internal', 'À moi', 'Weboost, ScanChat…']] as const).map(([k, l, h]) => (
                    <button type="button" key={k} onClick={() => setFormData({ ...formData, account_type: k })}
                      className={`text-left rounded-xl border px-3 py-2 transition ${formData.account_type === k ? 'border-primary-500 bg-primary-500/10' : 'border-gray-200 dark:border-white/10 hover:border-gray-300 dark:hover:border-white/20'}`}>
                      <span className="block text-sm font-semibold text-gray-900 dark:text-gray-100">{l}</span>
                      <span className="block text-xs text-gray-500 dark:text-gray-400">{h}</span>
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium mb-2">Nom *</label>
                <input
                  type="text"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  className="input"
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-2">Email</label>
                <input
                  type="email"
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  className="input"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-2">Téléphone</label>
                <input
                  type="tel"
                  value={formData.phone}
                  onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                  className="input"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-2">Numéro de Société</label>
                <input
                  type="text"
                  value={formData.company_number}
                  onChange={(e) => setFormData({ ...formData, company_number: e.target.value })}
                  className="input"
                  placeholder="SIRET, SIREN, etc."
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-2">Site web</label>
                <input
                  type="url"
                  value={formData.website_url}
                  onChange={(e) => setFormData({ ...formData, website_url: e.target.value })}
                  className="input"
                />
              </div>

              {formData.account_type === 'client' && (
                <div>
                  <label className="block text-sm font-medium mb-2">Montant facturé chaque mois</label>
                  <div className="grid grid-cols-[1fr_7rem] gap-2">
                    <div className="relative">
                      <input type="number" min="0" value={formData.monthly_fee} onChange={(e) => setFormData({ ...formData, monthly_fee: e.target.value })} className="input pr-10" placeholder="ex. 1500" />
                      <span className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400">{CURRENCY_SYMBOL[formData.billing_currency] || ''}</span>
                    </div>
                    <select value={formData.billing_currency} onChange={(e) => setFormData({ ...formData, billing_currency: e.target.value })} className="input" aria-label="Devise">
                      <option value="ILS">₪ ILS</option><option value="EUR">€ EUR</option><option value="USD">$ USD</option><option value="GBP">£ GBP</option>
                    </select>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 mt-2">
                    <div className="inline-flex rounded-xl bg-gray-100 dark:bg-white/[0.05] p-1 text-xs" role="group" aria-label="Montant HT ou TTC">
                      {(['HT', 'TTC'] as const).map((k) => (
                        <button type="button" key={k} onClick={() => setFormData({ ...formData, price_basis: k })} className={`px-2.5 py-1 rounded-lg ${formData.price_basis === k ? 'bg-white dark:bg-white/10 shadow-sm font-semibold text-gray-900 dark:text-gray-100' : 'text-gray-500'}`}>{k}</button>
                      ))}
                    </div>
                    <select value={['18', '0'].includes(formData.vat_rate) ? formData.vat_rate : 'other'} onChange={(e) => setFormData({ ...formData, vat_rate: e.target.value === 'other' ? '17' : e.target.value })} className="input !py-1.5 !w-auto text-xs" aria-label="TVA">
                      <option value="18">TVA 18 % · Israël</option>
                      <option value="0">TVA 0 % · client à l'étranger</option>
                      <option value="other">Autre taux</option>
                    </select>
                    {!['18', '0'].includes(formData.vat_rate) && (
                      <input type="number" min="0" max="50" step="0.5" value={formData.vat_rate} onChange={(e) => setFormData({ ...formData, vat_rate: e.target.value })} className="input !py-1.5 !w-20 text-xs" aria-label="Taux de TVA" />
                    )}
                  </div>
                  <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">Les services en extra s'ajoutent dans la fiche du client.</p>
                </div>
              )}

              {/* Services gérés par Weboost : l'agent du client ne parle que de ceux-là */}
              <div>
                <label className="block text-sm font-medium mb-1">Services gérés par Weboost</label>
                <p className="text-xs text-gray-500 mb-2">L'agent de ce client ne te parlera que des services cochés.</p>
                <ServicePicker value={formData.services} onChange={(v) => setFormData({ ...formData, services: v })} />
              </div>

              {/* Clés API */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="block text-sm font-medium">Clés API</label>
                  <button
                    type="button"
                    onClick={addApiKey}
                    className="flex items-center gap-1 text-primary-600 dark:text-primary-400 hover:text-primary-700 dark:hover:text-primary-300 text-sm font-medium"
                  >
                    <Plus size={16} />
                    Ajouter une clé
                  </button>
                </div>
                <div className="space-y-2">
                  {formData.api_keys.map((apiKey, index) => (
                    <div key={index} className="flex gap-2 items-start">
                      <select
                        value={apiKey.type}
                        onChange={(e) => updateApiKey(index, 'type', e.target.value)}
                        className="input flex-shrink-0 w-48"
                      >
                        <option value="pagespeed">PageSpeed Insights</option>
                        <option value="analytics">Google Analytics</option>
                        <option value="google-ads">Google Ads</option>
                      </select>
                      <input
                        type="text"
                        value={apiKey.key}
                        onChange={(e) => updateApiKey(index, 'key', e.target.value)}
                        className="input flex-1"
                        placeholder={`Clé ${apiKey.type === 'pagespeed' ? 'PageSpeed Insights' : apiKey.type === 'analytics' ? 'Google Analytics' : 'Google Ads'}`}
                      />
                      <button
                        type="button"
                        onClick={() => removeApiKey(index)}
                        className="btn btn-secondary px-3"
                        title="Supprimer cette clé"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  ))}
                  {formData.api_keys.length === 0 && (
                    <p className="text-sm text-gray-500 dark:text-gray-400 italic">
                      Aucune clé API configurée. Cliquez sur "+" pour en ajouter.
                    </p>
                  )}
                </div>
              </div>

              {/* Liaison compte client */}
              <div>
                <label className="block text-sm font-medium mb-2">Compte client (accès portail)</label>
                <select
                  value={formData.user_id}
                  onChange={(e) => setFormData({ ...formData, user_id: e.target.value })}
                  className="input"
                >
                  <option value="">Aucun compte lié</option>
                  {clientUsers.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} — {u.email}
                    </option>
                  ))}
                </select>
                <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">
                  Le client sélectionné pourra se connecter et voir ses données
                </p>
              </div>

              <div className="flex gap-3">
                <button type="submit" className="btn btn-primary flex-1">
                  {editingCustomer ? 'Modifier' : 'Créer'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowModal(false);
                    setEditingCustomer(null);
                    setFormData({
                      name: '',
                      email: '',
                      phone: '',
                      address: '',
                      company_number: '',
                      website_url: '',
                      collaboration_start_date: '',
                      services: [],
                      api_keys: [],
                      user_id: '',
                      account_type: 'client',
                      monthly_fee: '',
                      billing_currency: 'ILS',
                      price_basis: 'HT',
                      vat_rate: '18',
                    });
                  }}
                  className="btn btn-secondary flex-1"
                >
                  Annuler
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

