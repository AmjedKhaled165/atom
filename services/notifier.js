/**
 * Notifier Service
 * Sends email notifications via Gmail SMTP when a pipeline run completes
 */

const nodemailer = require('nodemailer');

let transporter = null;

function getTransporter() {
  if (transporter) return transporter;

  transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  });

  return transporter;
}

/**
 * Send a completion notification email
 * @param {string} searchTerm - The search term used
 * @param {string} location - The location searched
 * @param {number} leadsCount - Number of leads processed
 */
async function sendCompletionEmail(searchTerm, location, leadsCount) {
  const smtpUser = process.env.SMTP_USER;
  const notificationEmail = process.env.NOTIFICATION_EMAIL || smtpUser;

  if (!smtpUser || !process.env.SMTP_PASS) {
    console.warn('[Notifier] SMTP credentials not set, skipping email notification');
    return;
  }

  const subject = `The leads "${searchTerm}" in ${location} is complete`;
  const html = `
    <div style="font-family: Arial, sans-serif; padding: 20px; background: #1a1a2e; color: #eee; border-radius: 12px;">
      <h2 style="color: #00d4aa;">✅ Lead Generation Complete!</h2>
      <p><strong>Search Term:</strong> ${searchTerm}</p>
      <p><strong>Location:</strong> ${location}</p>
      <p><strong>Leads Processed:</strong> ${leadsCount}</p>
      <p style="color: #888; margin-top: 20px;">— Lead Gen Tool (VPS)</p>
    </div>
  `;

  try {
    await getTransporter().sendMail({
      from: smtpUser,
      to: notificationEmail,
      subject,
      html,
    });
    console.log('[Notifier] Completion email sent successfully');
  } catch (err) {
    console.error('[Notifier] Failed to send email:', err.message);
  }
}

module.exports = { sendCompletionEmail };
