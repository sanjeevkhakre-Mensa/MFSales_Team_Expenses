const nodemailer = require('nodemailer');

// Pluggable like the distance provider: with SMTP_HOST unset this quietly no-ops so
// notification delivery never blocks or crashes the app in an environment without a mail
// server configured (spec section 71 explicitly designs for email as a future transport,
// not a hard dependency of the in-app notification system).
let transporter = null;
function getTransporter() {
  if (!process.env.SMTP_HOST) return null;
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: process.env.SMTP_SECURE === 'true',
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
    });
  }
  return transporter;
}

async function sendEmail({ to, subject, text }) {
  const t = getTransporter();
  if (!t || !to) return { sent: false, reason: !t ? 'SMTP not configured' : 'No recipient email' };

  try {
    const info = await t.sendMail({ from: process.env.SMTP_FROM || 'no-reply@fmcg-expense.local', to, subject, text });
    return { sent: true, messageId: info.messageId };
  } catch (err) {
    console.error('Email delivery failed:', err.message);
    return { sent: false, reason: err.message };
  }
}

module.exports = { sendEmail };
