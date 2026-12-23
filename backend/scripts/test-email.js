require('dotenv').config({ path: require('path').join(__dirname, '../.env') });
const nodemailer = require('nodemailer');
const axios = require('axios');

async function sendEmailViaSendGrid(to, subject, text, html, from) {
  try {
    const fromEmail = from || process.env.SENDGRID_FROM || process.env.SMTP_FROM || process.env.SENDGRID_VERIFIED_EMAIL || 'WeBoost Software <noreply@weboost.com>';
    let fromAddress = fromEmail;
    let fromName = 'WeBoost Software';
    
    const fromMatch = fromEmail.match(/^(.+?)\s*<(.+?)>$/);
    if (fromMatch) {
      fromName = fromMatch[1].trim();
      fromAddress = fromMatch[2].trim();
    } else {
      fromAddress = fromEmail.trim();
      if (fromAddress.includes('@')) {
        const domain = fromAddress.split('@')[1];
        fromName = domain.split('.')[0].charAt(0).toUpperCase() + domain.split('.')[0].slice(1);
      }
    }
    
    console.log(`📧 Tentative d'envoi d'email à ${to} via SendGrid API...`);
    
    const response = await axios.post(
      'https://api.sendgrid.com/v3/mail/send',
      {
        personalizations: [
          {
            to: [{ email: to }],
            subject: subject,
          },
        ],
        from: {
          email: fromAddress,
          name: fromName,
        },
        content: [
          {
            type: 'text/plain',
            value: text,
          },
          ...(html ? [{
            type: 'text/html',
            value: html,
          }] : []),
        ],
      },
      {
        headers: {
          'Authorization': `Bearer ${process.env.SENDGRID_API_KEY}`,
          'Content-Type': 'application/json',
        },
        timeout: 30000,
      }
    );
    
    if (response.status === 202) {
      console.log(`✅ Email envoyé avec succès à ${to} via SendGrid`);
      return true;
    } else {
      console.error(`❌ Erreur SendGrid: Status ${response.status}`);
      return false;
    }
  } catch (error) {
    console.error('❌ Erreur lors de l\'envoi d\'email via SendGrid:', error.message);
    if (error.response) {
      console.error('   Status:', error.response.status);
      console.error('   Data:', JSON.stringify(error.response.data, null, 2));
    }
    return false;
  }
}

async function sendEmailViaSMTP(to, subject, text, html, from) {
  try {
    if (!process.env.SMTP_HOST) {
      console.warn('⚠️ SMTP not configured, using test transport');
      const testTransporter = nodemailer.createTransport({
        host: 'smtp.ethereal.email',
        port: 587,
        secure: false,
        auth: {
          user: 'test@example.com',
          pass: 'test',
        },
      });
      console.error('❌ Transport de test utilisé - les emails ne seront pas réellement envoyés!');
      return false;
    }
    
    const port = parseInt(process.env.SMTP_PORT || '587');
    const secure = process.env.SMTP_SECURE === 'true' || port === 465;
    
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: port,
      secure: secure,
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS || process.env.SMTP_PASSWORD,
      },
      connectionTimeout: 60000,
      greetingTimeout: 30000,
      socketTimeout: 60000,
      tls: {
        rejectUnauthorized: false,
      },
      debug: process.env.NODE_ENV === 'development',
      logger: process.env.NODE_ENV === 'development',
    });
    
    const mailOptions = {
      from: from || process.env.SMTP_FROM || 'WeBoost Software <noreply@weboost.com>',
      to,
      subject,
      text,
      html,
    };
    
    console.log(`📧 Tentative d'envoi d'email à ${to} via SMTP...`);
    const info = await transporter.sendMail(mailOptions);
    console.log(`✅ Email envoyé avec succès à ${to}. MessageId: ${info.messageId}`);
    return true;
  } catch (error) {
    console.error('❌ Erreur lors de l\'envoi d\'email:', error.message);
    console.error('   Détails:', {
      code: error.code,
      command: error.command,
      response: error.response,
      responseCode: error.responseCode,
    });
    return false;
  }
}

async function testEmail() {
  const testEmail = process.argv[2] || 'test@example.com';
  
  console.log('📧 Test d\'envoi d\'email...\n');
  console.log(`📤 Destinataire: ${testEmail}\n`);
  
  const subject = 'Test WeBoost - Configuration Email';
  const text = 'Ceci est un email de test pour vérifier la configuration email de WeBoost.';
  const html = `
    <h1>Test WeBoost</h1>
    <p>Ceci est un email de test pour vérifier la configuration email de WeBoost.</p>
    <p>Si vous recevez cet email, la configuration est correcte ! ✅</p>
  `;
  
  let result = false;
  
  try {
    if (process.env.SENDGRID_API_KEY) {
      result = await sendEmailViaSendGrid(testEmail, subject, text, html);
    } else {
      result = await sendEmailViaSMTP(testEmail, subject, text, html);
    }
    
    if (result) {
      console.log('\n✅ Email envoyé avec succès!');
      console.log('   Vérifiez votre boîte de réception (et les spams).');
    } else {
      console.log('\n❌ Échec de l\'envoi de l\'email.');
      console.log('   Vérifiez les logs ci-dessus pour plus de détails.');
    }
  } catch (error) {
    console.error('❌ Erreur:', error.message);
  }
  
  process.exit(result ? 0 : 1);
}

testEmail();

