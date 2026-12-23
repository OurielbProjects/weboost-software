// Services que Weboost peut gérer pour un client.
// Le libellé est enregistré tel quel dans customers.services (tableau de textes) :
// le serveur s'en sert pour que l'agent du client ne parle que de ce qui est géré.
export const WEBOOST_SERVICES: { label: string; hint: string }[] = [
  { label: 'Site web', hint: 'création, maintenance, santé du site' },
  { label: 'SEO', hint: 'référencement Google' },
  { label: 'Publicité Meta', hint: 'Facebook / Instagram Ads' },
  { label: 'Publicité Google', hint: 'Google Ads' },
  { label: 'Réseaux sociaux', hint: 'posts, community management' },
  { label: 'E-mailing', hint: 'newsletters' },
  { label: 'Vidéo / contenu', hint: 'vidéos, visuels' },
];

export function hasService(services: string[] | undefined | null, label: string) {
  return Array.isArray(services) && services.includes(label);
}
