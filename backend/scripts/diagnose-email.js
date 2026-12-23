require('dotenv').config();
const { pool } = require('../src/database/connection');

async function diagnoseEmail() {
  console.log('🔍 Diagnostic de la configuration email...\n');
  
  // Vérifier les variables d'environnement
  console.log('📋 Variables d\'environnement:');
  console.log('   SENDGRID_API_KEY:', process.env.SENDGRID_API_KEY ? '✅ Configuré' : '❌ Non configuré');
  console.log('   SMTP_HOST:', process.env.SMTP_HOST || '❌ Non configuré');
  console.log('   SMTP_PORT:', process.env.SMTP_PORT || '❌ Non configuré');
  console.log('   SMTP_USER:', process.env.SMTP_USER || '❌ Non configuré');
  console.log('   SMTP_PASS:', process.env.SMTP_PASS ? '✅ Configuré' : '❌ Non configuré');
  console.log('   SMTP_PASSWORD:', process.env.SMTP_PASSWORD ? '✅ Configuré' : '❌ Non configuré');
  console.log('   SMTP_FROM:', process.env.SMTP_FROM || '❌ Non configuré');
  console.log('   SMTP_SECURE:', process.env.SMTP_SECURE || '❌ Non configuré');
  console.log('   SENDGRID_FROM:', process.env.SENDGRID_FROM || '❌ Non configuré');
  console.log('   SENDGRID_VERIFIED_EMAIL:', process.env.SENDGRID_VERIFIED_EMAIL || '❌ Non configuré');
  
  console.log('\n📧 Configuration détectée:');
  if (process.env.SENDGRID_API_KEY) {
    console.log('   ✅ SendGrid est configuré');
    console.log('   📤 Email expéditeur:', process.env.SENDGRID_FROM || process.env.SMTP_FROM || process.env.SENDGRID_VERIFIED_EMAIL || 'Non configuré');
  } else if (process.env.SMTP_HOST && process.env.SMTP_USER && (process.env.SMTP_PASS || process.env.SMTP_PASSWORD)) {
    console.log('   ✅ SMTP est configuré');
    console.log('   📤 Email expéditeur:', process.env.SMTP_FROM || 'Non configuré');
    console.log('   🔒 Secure:', process.env.SMTP_SECURE === 'true' || process.env.SMTP_PORT === '465');
  } else {
    console.log('   ❌ AUCUNE configuration email trouvée!');
    console.log('   ⚠️  Le système utilisera un transport de test qui ne fonctionne pas réellement.');
  }
  
  // Vérifier les settings dans la base de données
  try {
    console.log('\n📊 Paramètres dans la base de données:');
    const settingsResult = await pool.query('SELECT user_id, support_email, alert_email, company_email FROM settings LIMIT 5');
    
    if (settingsResult.rows.length === 0) {
      console.log('   ⚠️  Aucun paramètre trouvé dans la table settings');
    } else {
      console.log(`   ✅ ${settingsResult.rows.length} paramètre(s) trouvé(s):`);
      settingsResult.rows.forEach((setting, index) => {
        console.log(`   ${index + 1}. User ID: ${setting.user_id}`);
        console.log(`      - Support Email: ${setting.support_email || 'Non configuré'}`);
        console.log(`      - Alert Email: ${setting.alert_email || 'Non configuré'}`);
        console.log(`      - Company Email: ${setting.company_email || 'Non configuré'}`);
      });
    }
  } catch (error) {
    console.error('   ❌ Erreur lors de la vérification des paramètres:', error.message);
  }
  
  // Vérifier les notifications configurées
  try {
    console.log('\n📬 Notifications configurées:');
    const notificationsResult = await pool.query(
      'SELECT id, domain, type, recipients, customer_email FROM notifications WHERE active = true LIMIT 5'
    );
    
    if (notificationsResult.rows.length === 0) {
      console.log('   ⚠️  Aucune notification active trouvée');
    } else {
      console.log(`   ✅ ${notificationsResult.rows.length} notification(s) active(s):`);
      notificationsResult.rows.forEach((notif, index) => {
        console.log(`   ${index + 1}. ${notif.domain} (${notif.type})`);
        console.log(`      - Destinataires: ${notif.recipients || 'Non configuré'}`);
        console.log(`      - Email client: ${notif.customer_email || 'Non configuré'}`);
      });
    }
  } catch (error) {
    console.error('   ❌ Erreur lors de la vérification des notifications:', error.message);
  }
  
  console.log('\n💡 Recommandations:');
  if (!process.env.SENDGRID_API_KEY && !process.env.SMTP_HOST) {
    console.log('   1. Configurez soit SendGrid soit SMTP dans le fichier .env');
    console.log('   2. Pour SendGrid: Ajoutez SENDGRID_API_KEY=votre-clé-api');
    console.log('   3. Pour SMTP: Ajoutez SMTP_HOST, SMTP_USER, SMTP_PASS, etc.');
  } else if (process.env.SMTP_HOST && (!process.env.SMTP_USER || (!process.env.SMTP_PASS && !process.env.SMTP_PASSWORD))) {
    console.log('   ⚠️  SMTP_HOST est configuré mais SMTP_USER ou SMTP_PASS manque');
  }
  
  await pool.end();
}

diagnoseEmail().catch(console.error);





