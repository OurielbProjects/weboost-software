# Weboost Software — agents, surveillance, statistiques

## Ce qu'il y a dans le logiciel

**Agents** (menu de gauche, admins seulement) : un bureau en 3D.
- **Noa** (accueil) : le point général du matin.
- **Un agent par client** (créé automatiquement depuis Customers) dans la salle de réunion. Il ne parle que des **services gérés** pour ce client (cases à cocher dans la fiche client, et « Autre service » pour en ajouter).
- **Ezra** (compta, SUMIT) et **Max** (conseil marketing) dans leurs bureaux.
- **Agents déconnectés** : un client passé en « inactif » envoie son agent dans la salle rouge (éteint, tête baissée). Le réactiver le ramène à sa place.
- Un agent dont le site client est en panne a les yeux rouges et une pastille rouge.
- **Écouter le point** : lecture à voix haute (voix du navigateur), agent par agent. **PDF** : export du point.
- Dans la page d'un agent : chat, **trombone** pour lui donner un fichier à analyser (PDF, Excel .xlsx, CSV, image, texte).

Chaque matin à 6 h (heure d'Israël), chaque agent lit ses données, écrit son point et propose des actions.
Les actions arrivent dans **À valider** : rien ne part sans ton clic (une tâche validée va dans la CheckList,
un message validé s'affiche prêt à copier, avec WhatsApp / e-mail ; il n'est jamais envoyé automatiquement).

**Surveillance** : chaque site actif est vérifié toutes les 2 minutes. Une panne est confirmée par une 2ᵉ vérification
20 s plus tard, puis tu reçois une **alerte Telegram** avec la cause (DNS, serveur arrêté, délai dépassé, SSL, erreur 5xx,
erreur WordPress/PHP, base de données, maintenance, hébergement suspendu, 404, lenteur…) et quoi faire.
Une 2ᵉ alerte arrive au rétablissement, avec la durée de la panne. Chaque matin à 9 h : certificats SSL et noms de domaine
qui expirent bientôt. La pastille rouge du menu « Surveillance » s'allume dès qu'un site tombe.

**Statistiques** : chiffre d'affaires sur 12 mois (SUMIT ou factures du logiciel), impayés, meilleurs clients,
disponibilité par site, pannes et tickets par semaine, tâches, actions des agents, services vendus.

## 1. Clés dans `backend/.env` sur le serveur

Ne jamais mettre ces clés dans le code, dans Git ni dans une conversation.

```env
# --- IA (points rédigés, chat, analyse de fichiers) ---
ANTHROPIC_API_KEY=            # platform.claude.com → API Keys (option « Ailleurs »)
ANTHROPIC_MODEL=claude-sonnet-5-5

# --- Alertes Telegram ---
TELEGRAM_BOT_TOKEN=           # donné par @BotFather (voir plus bas)

# --- SUMIT (compta) ---
SUMIT_COMPANY_ID=
SUMIT_API_KEY=                # la clé privée, pas la clé publique
# SUMIT_INVOICE_TYPES=1,2     # optionnel : ne garder que certains types de documents

# --- Meta Ads ---
META_ACCESS_TOKEN=            # utilisateur système du Business Manager, droit ads_read
# META_API_VERSION=v23.0

# --- Google Ads (optionnel) ---
GOOGLE_ADS_DEVELOPER_TOKEN=
GOOGLE_ADS_CLIENT_ID=
GOOGLE_ADS_CLIENT_SECRET=
GOOGLE_ADS_REFRESH_TOKEN=
GOOGLE_ADS_LOGIN_CUSTOMER_ID=

# --- Réglages (facultatifs) ---
# AGENTS_CRON=0 6 * * *            # heure du point du matin ; "off" pour le désactiver
# MONITOR_INTERVAL_SECONDS=120     # fréquence des vérifications (60 minimum)
# MONITOR_SLOW_MS=8000             # au-delà, le site est « lent »
# MONITOR_DISABLED=1               # coupe la surveillance
```

Après une modification du `.env` : `pm2 restart all --update-env`.

## 2. Connecter Telegram (2 minutes)

1. Dans Telegram, ouvre **@BotFather**, envoie `/newbot`, choisis un nom (ex. « Weboost Alertes ») et un identifiant finissant par `bot`.
2. Copie le jeton dans `backend/.env` : `TELEGRAM_BOT_TOKEN=…`, puis `pm2 restart all --update-env`.
3. Ouvre ton nouveau bot dans Telegram et envoie `/start`.
4. Dans le logiciel : **Surveillance → Alertes Telegram → Connecter ma conversation**. Un message de bienvenue arrive.
5. **Envoyer un test** pour vérifier.

Pour recevoir les alertes dans un groupe : ajoute le bot au groupe, écris un message dans le groupe, puis « Changer de conversation ».

## 3. Mise en ligne

Les nouvelles tables se créent toutes seules au démarrage. Sur le serveur :

```bash
cd /var/www/weboost
git fetch origin && git reset --hard origin/main
npm install          # nouveaux paquets : three (3D), exceljs (lecture des Excel)
npm run build
pm2 restart all --update-env
```

Si un client a un pare-feu (Cloudflare, Wordfence…) qui bloque les robots, le site peut apparaître « dégradé (403) » :
autorise l'adresse IP du serveur Weboost dans le pare-feu du client.

## Check du matin (09:00, heure d'Israël)

Chaque matin, chaque site des clients actifs est analysé : notes PageSpeed mobile et ordinateur, signaux web essentiels,
captures de la page d'accueil, SSL, nom de domaine, disponibilité 24 h, liens cassés, et une liste de conseils (en français).
Résumé envoyé sur Telegram, détail dans le menu « Check du matin ».

- `PAGESPEED_API_KEY` : **à mettre dans backend/.env** (gratuit, 25 000 analyses/jour). Sans clé, Google refuse vite les analyses.
  Google Cloud Console → API « PageSpeed Insights API » → Activer → Identifiants → Créer une clé API.
- `DAILY_VISUAL_AI=0` : désactive le coup d'œil de l'IA sur les captures (par défaut actif si ANTHROPIC_API_KEY est là ; ~1 000 jetons par site et par jour).
- `DAILY_CHECK_CRON` (défaut `0 9 * * *`) pour changer l'heure.

L'analyse horaire (liens, SSL, serveur) ne rappelle plus PageSpeed qu'une fois par 20 h : la note se met à jour toute seule,
sans épuiser le quota. Le bouton « Analyser » d'un projet force toujours une mesure complète.
