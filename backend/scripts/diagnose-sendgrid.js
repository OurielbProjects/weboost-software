require('dotenv').config({ path: require('path').join(__dirname, '../.env') });
const axios = require('axios');

async function diagnoseSendGrid() {
  console.log('🔍 Diagnostic SendGrid...\n');
  
  // Vérifier les variables d'environnement
  console.log('📋 Variables d\'environnement:');
  const apiKey = process.env.SENDGRID_API_KEY;
  const sendgridFrom = process.env.SENDGRID_FROM;
  const sendgridVerified = process.env.SENDGRID_VERIFIED_EMAIL;
  const smtpFrom = process.env.SMTP_FROM;
  
  if (!apiKey) {
    console.log('   ❌ SENDGRID_API_KEY: Non configuré');
    console.log('\n💡 Solution: Ajoutez SENDGRID_API_KEY dans votre fichier .env');
    process.exit(1);
  }
  
  console.log('   ✅ SENDGRID_API_KEY: Configuré');
  console.log('      Longueur:', apiKey.length, 'caractères');
  console.log('      Commence par:', apiKey.substring(0, 10) + '...');
  
  if (sendgridFrom) {
    console.log('   ✅ SENDGRID_FROM:', sendgridFrom);
  } else {
    console.log('   ⚠️  SENDGRID_FROM: Non configuré');
  }
  
  if (sendgridVerified) {
    console.log('   ✅ SENDGRID_VERIFIED_EMAIL:', sendgridVerified);
  } else {
    console.log('   ⚠️  SENDGRID_VERIFIED_EMAIL: Non configuré');
  }
  
  if (smtpFrom) {
    console.log('   ℹ️  SMTP_FROM (utilisé si SendGrid non configuré):', smtpFrom);
  }
  
  // Déterminer l'email expéditeur qui sera utilisé
  const fromEmail = sendgridFrom || smtpFrom || sendgridVerified || smtpFrom || 'noreply@weboost.com';
  console.log('\n📤 Email expéditeur qui sera utilisé:', fromEmail);
  
  // Tester la connexion à l'API SendGrid
  console.log('\n🧪 Test de connexion à l\'API SendGrid...');
  
  try {
    // Test 1: Vérifier l'API key en récupérant les informations du compte
    const response = await axios.get('https://api.sendgrid.com/v3/user/profile', {
      headers: {
        'Authorization': `Bearer ${apiKey}`,
      },
      timeout: 10000,
    });
    
    if (response.status === 200) {
      console.log('   ✅ Connexion à SendGrid réussie!');
      console.log('   📧 Email du compte:', response.data.email || 'Non disponible');
      console.log('   👤 Nom:', response.data.first_name || 'Non disponible', response.data.last_name || '');
    }
  } catch (error) {
    if (error.response) {
      console.log('   ❌ Erreur SendGrid API:');
      console.log('      Status:', error.response.status);
      console.log('      Message:', JSON.stringify(error.response.data, null, 2));
      
      if (error.response.status === 401) {
        console.log('\n   💡 La clé API est invalide ou expirée.');
        console.log('      Solution: Générez une nouvelle clé API dans SendGrid');
      } else if (error.response.status === 403) {
        console.log('\n   💡 La clé API n\'a pas les permissions nécessaires.');
        console.log('      Solution: Vérifiez les permissions de la clé API dans SendGrid');
      }
    } else {
      console.log('   ❌ Erreur de connexion:', error.message);
      console.log('      Vérifiez votre connexion internet');
    }
    process.exit(1);
  }
  
  // Test 2: Vérifier les emails vérifiés
  console.log('\n📬 Vérification des emails vérifiés...');
  try {
    const verifiedResponse = await axios.get('https://api.sendgrid.com/v3/verified_senders', {
      headers: {
        'Authorization': `Bearer ${apiKey}`,
      },
      timeout: 10000,
    });
    
    if (verifiedResponse.status === 200) {
      const verifiedEmails = verifiedResponse.data.results || [];
      console.log(`   ✅ ${verifiedEmails.length} email(s) vérifié(s):`);
      
      if (verifiedEmails.length === 0) {
        console.log('   ⚠️  Aucun email vérifié trouvé!');
        console.log('   💡 Solution: Vérifiez un email dans SendGrid (Settings > Sender Authentication)');
      } else {
        verifiedEmails.forEach((email, index) => {
          console.log(`      ${index + 1}. ${email.from.email} (${email.verified ? '✅ Vérifié' : '❌ Non vérifié'})`);
        });
        
        // Vérifier si l'email expéditeur est vérifié
        const fromAddress = fromEmail.match(/<(.+?)>/) ? fromEmail.match(/<(.+?)>/)[1] : fromEmail;
        const isVerified = verifiedEmails.some(e => e.from.email === fromAddress);
        
        if (!isVerified) {
          console.log(`\n   ⚠️  L'email expéditeur "${fromAddress}" n'est pas vérifié dans SendGrid!`);
          console.log('   💡 Solution: Vérifiez cet email dans SendGrid ou utilisez un email déjà vérifié');
        } else {
          console.log(`\n   ✅ L'email expéditeur "${fromAddress}" est vérifié!`);
        }
      }
    }
  } catch (error) {
    if (error.response && error.response.status === 403) {
      console.log('   ⚠️  Impossible de vérifier les emails (permissions insuffisantes)');
      console.log('   💡 Assurez-vous que la clé API a les permissions "Mail Send" et "Sender Authentication"');
    } else {
      console.log('   ⚠️  Impossible de vérifier les emails:', error.message);
    }
  }
  
  // Test 3: Tester l'envoi d'un email de test
  console.log('\n📧 Test d\'envoi d\'email...');
  const testEmail = process.argv[2] || null;
  
  if (testEmail) {
    console.log(`   Envoi d'un email de test à: ${testEmail}`);
    
    try {
      // Extraire l'email et le nom depuis fromEmail
      let fromAddress = fromEmail;
      let fromName = 'WeBoost';
      
      const fromMatch = fromEmail.match(/^(.+?)\s*<(.+?)>$/);
      if (fromMatch) {
        fromName = fromMatch[1].trim();
        fromAddress = fromMatch[2].trim();
      } else {
        fromAddress = fromEmail.trim();
      }
      
      const testResponse = await axios.post(
        'https://api.sendgrid.com/v3/mail/send',
        {
          personalizations: [
            {
              to: [{ email: testEmail }],
              subject: 'Test WeBoost - SendGrid Configuration',
            },
          ],
          from: {
            email: fromAddress,
            name: fromName,
          },
          content: [
            {
              type: 'text/plain',
              value: 'Ceci est un email de test pour vérifier la configuration SendGrid.',
            },
            {
              type: 'text/html',
              value: '<h1>Test WeBoost</h1><p>Ceci est un email de test pour vérifier la configuration SendGrid.</p>',
            },
          ],
        },
        {
          headers: {
            'Authorization': `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
          },
          timeout: 30000,
        }
      );
      
      if (testResponse.status === 202) {
        console.log('   ✅ Email de test envoyé avec succès!');
        console.log('      Vérifiez votre boîte de réception (et les spams)');
      } else {
        console.log(`   ⚠️  Status inattendu: ${testResponse.status}`);
      }
    } catch (error) {
      console.log('   ❌ Erreur lors de l\'envoi du test:');
      if (error.response) {
        console.log('      Status:', error.response.status);
        console.log('      Message:', JSON.stringify(error.response.data, null, 2));
      } else {
        console.log('      Message:', error.message);
      }
    }
  } else {
    console.log('   ℹ️  Pour tester l\'envoi, exécutez:');
    console.log('      npm run diagnose-sendgrid votre-email@example.com');
  }
  
  console.log('\n✅ Diagnostic terminé!');
  console.log('\n💡 Si les emails ne s\'envoient toujours pas:');
  console.log('   1. Vérifiez les logs du backend: pm2 logs weboost-backend');
  console.log('   2. Vérifiez que l\'email expéditeur est vérifié dans SendGrid');
  console.log('   3. Vérifiez que la clé API a les permissions "Mail Send"');
  console.log('   4. Redémarrez le backend: pm2 restart weboost-backend');
}

diagnoseSendGrid().catch(error => {
  console.error('❌ Erreur:', error.message);
  process.exit(1);
});

