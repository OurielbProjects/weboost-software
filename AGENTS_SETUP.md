# Agents Weboost — mise en route

La section **Agents** (menu de gauche, admins seulement) rassemble :
- **Noa** (secrétaire) : le point général du matin.
- **Un agent par client actif** (créé automatiquement depuis Customers) : pubs Meta / Google, santé des sites, tickets, factures.
- **Ezra** (compta) : factures SUMIT payées, en attente, en retard, et relances prêtes à envoyer.
- **Max** (conseil marketing) : idées pour Weboost et pour les clients.

Chaque matin à 6 h (heure d'Israël), chaque agent lit ses données, écrit son point et propose des actions.
Les actions arrivent dans **À valider** : rien ne part sans ton clic.
- Une **tâche** validée est ajoutée à ta CheckList.
- Un **message** validé s'affiche prêt à copier, avec un bouton WhatsApp / e-mail. Il n'est jamais envoyé automatiquement.

Tout fonctionne sans clé (points simples, calculés à partir des données du logiciel). Chaque clé ajoutée active une partie de plus.

## 1. Clés à ajouter dans `backend/.env` sur le serveur

Ne jamais mettre ces clés dans le code, dans Git ni dans une conversation.

```env
# --- IA (obligatoire pour des points rédigés et le chat) ---
ANTHROPIC_API_KEY=            # console.anthropic.com → API Keys
ANTHROPIC_MODEL=claude-sonnet-5-5

# --- SUMIT (compta) ---
SUMIT_COMPANY_ID=             # SUMIT → Paramètres → Développeurs / API : numéro de société
SUMIT_API_KEY=                # SUMIT → Paramètres → Développeurs / API : clé API
# SUMIT_INVOICE_TYPES=1,2     # optionnel : ne garder que certains types de documents (factures)

# --- Meta Ads ---
META_ACCESS_TOKEN=            # token d'un utilisateur système (Business Manager → Utilisateurs système), droit ads_read
# META_API_VERSION=v23.0

# --- Google Ads (optionnel) ---
GOOGLE_ADS_DEVELOPER_TOKEN=
GOOGLE_ADS_CLIENT_ID=
GOOGLE_ADS_CLIENT_SECRET=
GOOGLE_ADS_REFRESH_TOKEN=
GOOGLE_ADS_LOGIN_CUSTOMER_ID= # numéro du compte MCC, sans tirets
# GOOGLE_ADS_API_VERSION=v21

# --- Planification ---
# AGENTS_CRON=0 6 * * *       # heure du point du matin ; "off" pour le désactiver
# AGENTS_TIMEZONE=Asia/Jerusalem
```

Les pastilles en haut de la page Agents passent au vert quand une clé est bien lue.

## 2. Relier chaque client à ses comptes publicitaires

Agents → clic sur le client → **Ouvrir** → bloc **Réglages** :
- Compte Meta : `act_` suivi du numéro (Gestionnaire de publicités → identifiant du compte).
- Compte Google Ads : les 10 chiffres.
- Consignes : ce que l'agent doit savoir (objectif de coût par lead, langue du client…).

Ces informations sont enregistrées dans la fiche client (`custom_fields`).

## 3. Mise en ligne

Les tables (`agents`, `agent_reports`, `agent_queue_items`, `agent_messages`, `agent_runs`) se créent toutes seules au démarrage.

Sur le serveur, comme d'habitude :
```bash
cd /var/www/weboost
git pull
npm install        # aucune nouvelle dépendance (node-cron et axios sont déjà là)
npm run build      # backend + frontend
pm2 restart all
```
Puis ouvrir https://software.weboost-il.com/agents et cliquer **Lancer le point du matin**.

## Fichiers ajoutés / modifiés

Ajoutés :
- `backend/src/database/migrate-agents.ts`
- `backend/src/services/ai/claude.ts`
- `backend/src/services/connectors/sumit.ts`, `ads.ts`
- `backend/src/services/agents/agents.ts` (collecte des données, points, chat, planification)
- `backend/src/routes/agents.ts` (`/api/agents…`)
- `frontend/src/pages/Agents.tsx`, `AgentDetail.tsx`
- `frontend/src/components/agents/Robot.tsx`, `QueueItem.tsx`

Modifiés : `backend/src/index.ts` (route, migration, planification), `frontend/src/App.tsx` (routes), `frontend/src/components/Layout.tsx` (menu).

## Coût

Un point du matin = un appel IA par agent (environ 10 agents) : quelques centimes par jour avec Claude Sonnet. Le chat coûte un appel par message.
