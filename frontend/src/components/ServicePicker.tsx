import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { WEBOOST_SERVICES } from '../utils/services';

// Choix des services gérés pour un client : la liste standard + des services libres
export default function ServicePicker({ value, onChange, compact = false }: { value: string[]; onChange: (v: string[]) => void; compact?: boolean }) {
  const [custom, setCustom] = useState('');
  const standard = WEBOOST_SERVICES.map((s) => s.label);
  const extras = value.filter((v) => !standard.includes(v));

  const toggle = (label: string) => onChange(value.includes(label) ? value.filter((x) => x !== label) : [...value, label]);
  const add = () => {
    const v = custom.trim().replace(/\s+/g, ' ').slice(0, 50);
    if (!v) return;
    if (!value.some((x) => x.toLowerCase() === v.toLowerCase())) onChange([...value, v]);
    setCustom('');
  };

  const chip = (label: string, hint?: string, removable = false) => {
    const on = value.includes(label);
    return (
      <button
        key={label}
        type="button"
        aria-pressed={on}
        title={hint}
        onClick={() => toggle(label)}
        className={`min-h-[34px] px-3 rounded-full text-xs font-semibold border inline-flex items-center gap-1 transition-colors ${on ? 'bg-primary-400 text-[#04121a] border-primary-400' : 'border-gray-200 dark:border-white/10 text-gray-600 dark:text-gray-300 hover:border-primary-400/60'}`}
      >
        {on ? '✓ ' : ''}{label}
        {removable && <X size={12} className="opacity-70" />}
      </button>
    );
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {WEBOOST_SERVICES.map((s) => chip(s.label, s.hint))}
        {extras.map((s) => chip(s, 'Service ajouté (clic pour retirer)', true))}
      </div>
      <div className={`flex gap-2 ${compact ? '' : 'max-w-sm'}`}>
        <input
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }}
          placeholder="Autre service (ex. Hébergement, Logo…)"
          className="flex-1 min-h-[36px] rounded-xl border border-gray-200 dark:border-white/10 bg-transparent px-3 text-sm text-gray-900 dark:text-white"
        />
        <button type="button" onClick={add} aria-label="Ajouter le service" className="w-9 h-9 rounded-xl border border-gray-200 dark:border-white/10 flex items-center justify-center text-gray-600 dark:text-gray-300 hover:border-primary-400">
          <Plus size={15} />
        </button>
      </div>
    </div>
  );
}
