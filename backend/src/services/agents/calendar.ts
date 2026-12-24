import { HebrewCalendar, flags } from '@hebcal/core';

// Calendrier commercial : fêtes juives / israéliennes (calculées) + temps forts français et internationaux.
// Sert à l'expert UI/UX pour anticiper les thèmes (Noël, Fêtes, Pessah, fête des mères…).

export interface Occasion { date: string; nom: string; public: 'IL' | 'FR' | 'tous'; jours_restants: number; idee?: string }

const HEB: Record<string, { nom: string; idee: string }> = {
  'Chanukah: 1 Candle': { nom: 'Hanoucca (début)', idee: 'lumières, sufganiot, cadeaux, promos 8 jours' },
  'Tu BiShvat': { nom: 'Tou Bichvat', idee: 'nature, fruits secs, écologie' },
  'Purim': { nom: 'Pourim', idee: 'déguisements, michloah manot, ton festif' },
  'Pesach I': { nom: 'Pessah', idee: 'renouveau, ménage, fermeture / horaires spéciaux, cadeaux' },
  'Yom HaAtzma’ut': { nom: "Yom Haatsmaout (fête de l'indépendance)", idee: 'bleu et blanc, fierté, barbecue' },
  'Lag BaOmer': { nom: 'Lag Baomer', idee: 'feux, sorties' },
  'Shavuot': { nom: 'Chavouot', idee: 'laitages, fleurs, récolte, blanc' },
  'Rosh Hashana': { nom: 'Roch Hachana', idee: 'pomme et miel, bilan, nouvelle année, vœux' },
  'Yom Kippur': { nom: 'Kippour', idee: 'sobriété, horaires de fermeture' },
  'Sukkot I': { nom: 'Souccot', idee: 'cabane, vacances, sorties en famille' },
};

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const nthWeekday = (y: number, m: number, weekday: number, n: number) => {
  const d = new Date(y, m, 1);
  while (d.getDay() !== weekday) d.setDate(d.getDate() + 1);
  d.setDate(d.getDate() + 7 * (n - 1));
  return d;
};
const lastWeekday = (y: number, m: number, weekday: number) => {
  const d = new Date(y, m + 1, 0);
  while (d.getDay() !== weekday) d.setDate(d.getDate() - 1);
  return d;
};
// Pâques (algorithme de Meeus) → Pentecôte, utile pour la fête des mères française
function easter(y: number) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(y, month - 1, day);
}

function civil(y: number): { d: Date; nom: string; public: Occasion['public']; idee: string }[] {
  const pentecost = easter(y); pentecost.setDate(pentecost.getDate() + 49);
  let mothers = lastWeekday(y, 4, 0);
  if (ymd(mothers) === ymd(pentecost)) { mothers = new Date(mothers); mothers.setDate(mothers.getDate() + 7); }
  const thanksgiving = nthWeekday(y, 10, 4, 4);
  const blackFriday = new Date(thanksgiving); blackFriday.setDate(blackFriday.getDate() + 1);
  const cyber = new Date(thanksgiving); cyber.setDate(cyber.getDate() + 4);
  return [
    { d: new Date(y, 0, 1), nom: 'Nouvel An', public: 'tous', idee: 'vœux, bilan, résolutions' },
    { d: nthWeekday(y, 0, 3, 2), nom: "Soldes d'hiver (France)", public: 'FR', idee: 'promos, bandeau soldes' },
    { d: new Date(y, 1, 14), nom: 'Saint-Valentin', public: 'tous', idee: 'rouge, cœur, idées cadeaux' },
    { d: nthWeekday(y, 2, 0, 1), nom: 'Fête des grands-mères (France)', public: 'FR', idee: 'famille, fleurs' },
    { d: mothers, nom: 'Fête des mères (France)', public: 'FR', idee: 'fleurs, cadeaux, émotion' },
    { d: nthWeekday(y, 5, 0, 3), nom: 'Fête des pères (France)', public: 'FR', idee: 'cadeaux, humour' },
    { d: lastWeekday(y, 5, 3), nom: "Soldes d'été (France)", public: 'FR', idee: 'promos, été' },
    { d: new Date(y, 8, 1), nom: 'Rentrée', public: 'tous', idee: 'nouveau départ, organisation' },
    { d: blackFriday, nom: 'Black Friday', public: 'tous', idee: 'grosse promo, compte à rebours' },
    { d: cyber, nom: 'Cyber Monday', public: 'tous', idee: 'promo en ligne' },
    { d: new Date(y, 11, 25), nom: 'Noël', public: 'FR', idee: 'sapin, rouge et or, neige, cadeaux' },
    { d: new Date(y, 11, 31), nom: 'Saint-Sylvestre / Fêtes de fin d’année', public: 'tous', idee: 'paillettes, doré, vœux' },
  ];
}

export function upcomingOccasions(days = 60, from = new Date()): Occasion[] {
  const start = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  const end = new Date(start); end.setDate(end.getDate() + days);
  const out: Occasion[] = [];
  const left = (d: Date) => Math.round((d.getTime() - start.getTime()) / 86400000);

  try {
    const evs = HebrewCalendar.calendar({ start, end, il: true, noMinorFast: true, noRoshChodesh: true, noSpecialShabbat: true });
    for (const e of evs) {
      const norm = (x: string) => x.replace(/[’']/g, "'");
      const desc = norm(e.getDesc().replace(/ \d{4}$/, ''));
      const key = Object.keys(HEB).find((k) => norm(k) === desc);
      if (!key) continue;
      if ((e.getFlags() & flags.EREV) !== 0) continue;
      const d = e.getDate().greg();
      out.push({ date: ymd(d), nom: HEB[key].nom, public: 'IL', jours_restants: left(d), idee: HEB[key].idee });
    }
  } catch { /* calendrier hébraïque indisponible : on garde les fêtes civiles */ }

  for (const y of [start.getFullYear(), start.getFullYear() + 1]) {
    for (const c of civil(y)) if (c.d >= start && c.d <= end) out.push({ date: ymd(c.d), nom: c.nom, public: c.public, jours_restants: left(c.d), idee: c.idee });
  }
  const seen = new Set<string>();
  return out.filter((o) => (seen.has(o.nom + o.date) ? false : (seen.add(o.nom + o.date), true))).sort((a, b) => a.date.localeCompare(b.date));
}

// Public probable d'un client : Israël, France, ou les deux
export function audienceOf(c: { website_url?: string; billing_currency?: string; custom_fields?: any }, domains: string[] = []): 'IL' | 'FR' | 'tous' {
  const f = typeof c.custom_fields === 'string' ? (() => { try { return JSON.parse(c.custom_fields); } catch { return {}; } })() : c.custom_fields || {};
  if (['IL', 'FR', 'tous'].includes(f.audience)) return f.audience;
  const all = [c.website_url || '', ...domains].join(' ').toLowerCase();
  const il = /\.co\.il|\.org\.il|\.il\b/.test(all) || c.billing_currency === 'ILS';
  const fr = /\.fr\b/.test(all) || c.billing_currency === 'EUR';
  return il && !fr ? 'IL' : fr && !il ? 'FR' : 'tous';
}
