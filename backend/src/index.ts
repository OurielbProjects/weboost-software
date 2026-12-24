import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';

// Charger le fichier .env depuis le répertoire backend
dotenv.config({ path: path.join(__dirname, '../.env') });

import { pool } from './database/connection';
import authRoutes from './routes/auth';
import userRoutes from './routes/users';
import projectRoutes from './routes/projects';
import customerRoutes from './routes/customers';
import notificationRoutes from './routes/notifications';
import checklistRoutes from './routes/checklist';
import ticketRoutes from './routes/tickets';
import reportRoutes from './routes/reports';
import settingsRoutes from './routes/settings';
import invoiceRoutes from './routes/invoices';
import { initializeDatabase } from './database/initialize';
import { migrateChecklist } from './database/migrate-checklist';
import { migrateNotifications } from './database/migrate-notifications';
import { migrateCompanyNumber } from './database/migrate-company-number';
import { migrateApiKeys } from './database/migrate-api-keys';
import { migrateEmailSettings } from './database/migrate-email-settings';
import { migrateInvoices } from './database/migrate-invoices';
import { migrateSSLAndHistory } from './database/migrate-ssl-history';
import { migrateActiveClient } from './database/migrate-active-client';
import { migrateCredentials } from './database/migrate-credentials';
import credentialRoutes from './routes/credentials';
import agentRoutes from './routes/agents';
import monitorRoutes from './routes/monitor';
import statsRoutes from './routes/stats';
import dailyCheckRoutes from './routes/dailyCheck';
import { migrateDailyCheck } from './services/dailyCheck';
import { migrateBusiness } from './database/migrate-business';
import { migrateExperts } from './services/agents/experts';
import { migrateSeo } from './services/agents/seoAudit';
import { migrateSocial, SOCIAL_UPLOAD_DIR } from './services/social';
import socialRoutes from './routes/social';
import { migrateMonitoring } from './database/migrate-monitoring';
import { migrateAgents } from './database/migrate-agents';
import { securityHeaders, apiLimiter, validateInput } from './middleware/security';

dotenv.config();

const app = express();
// Derrière Nginx : la vraie adresse IP du visiteur est dans X-Forwarded-For
app.set('trust proxy', 'loopback');
const PORT = process.env.PORT || 5000;

// Vérifier que JWT_SECRET est configuré et sécurisé
if (!process.env.JWT_SECRET || process.env.JWT_SECRET === 'secret') {
  console.error('❌ ERREUR CRITIQUE: JWT_SECRET doit être configuré avec une valeur sécurisée dans .env');
  console.error('Générez un secret avec: openssl rand -base64 32');
  process.exit(1);
}

// Middleware de sécurité - DOIT être en premier
app.use(securityHeaders);
app.use(apiLimiter);
app.use(validateInput);

// CORS avec configuration sécurisée
app.use(cors({
  origin: process.env.FRONTEND_URL || 'https://software.weboost-il.com',
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));

// Limiter la taille des requêtes
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Servir les fichiers statiques (logos, contrats)
app.use('/uploads', express.static('uploads'));

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/projects', projectRoutes);
app.use('/api/customers', customerRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/checklist', checklistRoutes);
app.use('/api/tickets', ticketRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/invoices', invoiceRoutes);
app.use('/api/credentials', credentialRoutes);
app.use('/api/agents', agentRoutes);
app.use('/api/monitor', monitorRoutes);
app.use('/api/stats', statsRoutes);
app.use('/api/daily-check', dailyCheckRoutes);
app.use('/api/social', socialRoutes);
// Visuels des publications : publics (Meta doit pouvoir les télécharger), noms aléatoires impossibles à deviner
app.use('/api/public/social', express.static(SOCIAL_UPLOAD_DIR, { maxAge: '7d', index: false, dotfiles: 'deny' }));

// Health check
app.get('/api/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', database: 'connected' });
  } catch (error) {
    res.status(500).json({ status: 'error', database: 'disconnected' });
  }
});

// Initialize database on startup
initializeDatabase()
  .then(() => migrateChecklist())
  .then(() => migrateNotifications())
  .then(() => migrateCompanyNumber())
  .then(() => migrateApiKeys())
  .then(() => migrateEmailSettings())
  .then(() => migrateInvoices())
  .then(() => migrateSSLAndHistory())
  .then(() => migrateActiveClient())
  .then(() => migrateCredentials())
  .then(() => migrateAgents())
  .then(() => migrateMonitoring())
  .then(() => migrateDailyCheck())
  .then(() => migrateBusiness())
  .then(() => migrateExperts())
  .then(() => migrateSeo())
  .then(() => migrateSocial())
  .then(() => import('./services/sites').then((m) => m.backfillSites()))
  .then(() => {
    console.log('✅ Database initialized');
    app.listen(PORT, () => {
      console.log(`🚀 Server running on port ${PORT}`);
    });
    
    // Initialiser le planificateur de notifications
    import('./services/scheduler');

    // Point du matin des agents (06:00 heure d'Israël par défaut)
    import('./services/agents/agents').then((m) => m.scheduleAgents());

    // Surveillance des sites en temps réel + alertes Telegram
    import('./services/monitor').then((m) => m.startMonitoring());

    // Check du matin (09:00 heure d'Israël) : notes, captures, conseils
    import('./services/dailyCheck').then((m) => m.scheduleDailyCheck());

    // Publication des posts validés à l'heure prévue
    import('./services/social').then((m) => m.scheduleSocialPublisher());
  })
  .catch((error) => {
    console.error('❌ Database initialization failed:', error);
    process.exit(1);
  });


