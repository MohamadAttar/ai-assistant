'use strict';
const crypto = require('crypto');
const config = require('../config/env');

let emailProvider = null;

/**
 * Initializes the email provider based on .env configuration.
 * Priority: BREVO_API_KEY → RESEND_API_KEY → SMTP credentials → Dev mode (console)
 */
function getProvider() {
  if (emailProvider) return emailProvider;

  // Option 1: Brevo API (free 300 emails/day, no custom domain needed)
  if (config.brevoApiKey) {
    const { BrevoClient } = require('@getbrevo/brevo');
    const client = new BrevoClient({ apiKey: config.brevoApiKey });
    console.log('[EmailService] Using Brevo API (free tier: 300 emails/day)');
    emailProvider = {
      name: 'brevo',
      sendMail: async ({ from, to, subject, html }) => {
        // Parse "Name <email>" format for Brevo's sender object
        const sender = parseSender(from || config.email.from);
        const response = await client.transactionalEmails.sendTransacEmail({
          sender,
          to: [{ email: to }],
          subject,
          htmlContent: html,
        });
        const messageId = response?.messageId || response?.body?.messageId || 'brevo-' + Date.now();
        return { messageId };
      },
    };
    return emailProvider;
  }

  // Option 2: Resend API (requires verified custom domain for non-sandbox use)
  if (config.resendApiKey) {
    const { Resend } = require('resend');
    const resend = new Resend(config.resendApiKey);
    console.log('[EmailService] Using Resend API');
    emailProvider = {
      name: 'resend',
      sendMail: async ({ from, to, subject, html }) => {
        const { data, error } = await resend.emails.send({
          from: from || config.email.from,
          to: [to],
          subject,
          html,
        });
        if (error) throw new Error(error.message);
        return { messageId: data.id };
      },
    };
    return emailProvider;
  }

  // Option 3: SMTP (Brevo SMTP, Gmail, etc.)
  if (config.email.user && config.email.pass) {
    const nodemailer = require('nodemailer');
    console.log(`[EmailService] Using SMTP: ${config.email.host}:${config.email.port} as ${config.email.user}`);
    const transporter = nodemailer.createTransport({
      host: config.email.host,
      port: config.email.port,
      secure: config.email.secure,
      auth: { user: config.email.user, pass: config.email.pass },
    });
    emailProvider = {
      name: 'smtp',
      sendMail: (opts) => transporter.sendMail(opts),
    };
    return emailProvider;
  }

  // Option 4: Dev mode — log to console
  console.warn('[EmailService] No email provider configured — emails will be logged to console.');
  emailProvider = {
    name: 'console',
    sendMail: async (o) => {
      console.log(`\n📧 EMAIL (dev mode — not sent)\n   To: ${o.to}\n   Subject: ${o.subject}\n`);
      return { messageId: 'dev-' + Date.now() };
    },
  };
  return emailProvider;
}

/**
 * Parses a "Display Name <email@example.com>" string into { name, email }.
 * Falls back to using the whole string as email if no angle brackets found.
 */
function parseSender(fromStr) {
  const match = fromStr.match(/^(.+?)\s*<(.+?)>$/);
  if (match) return { name: match[1].trim(), email: match[2].trim() };
  return { name: 'AI Assistant', email: fromStr.trim() };
}

function generateVerificationCode(length) {
  const len = length || config.verification.codeLength;
  return String(crypto.randomInt(Math.pow(10, len - 1), Math.pow(10, len)));
}

async function sendVerificationEmail(to, code) {
  try {
    const html = `<div style="font-family:Arial,sans-serif;max-width:500px;margin:0 auto;padding:30px;background:#f8f9fa;border-radius:12px;"><h1 style="color:#6366f1;text-align:center;">AI Assistant</h1><div style="background:white;padding:32px;border-radius:8px;"><h2 style="color:#1e293b;">Verify Your Email</h2><p style="color:#475569;">Enter this verification code:</p><div style="text-align:center;margin:24px 0;"><span style="font-size:36px;font-weight:bold;letter-spacing:8px;color:#6366f1;background:#eef2ff;padding:16px 32px;border-radius:8px;">${code}</span></div><p style="color:#94a3b8;font-size:13px;">Expires in ${config.verification.codeExpiry / 60000} minutes.</p></div></div>`;

    const provider = getProvider();
    const fromAddr = config.email.from;

    const info = await provider.sendMail({
      from: fromAddr,
      to,
      subject: `${code} — Your AI Assistant Verification Code`,
      html,
    });

    console.log(`[EmailService] ✅ Email sent to ${to} via ${provider.name} (ID: ${info.messageId})`);
    return { success: true, messageId: info.messageId };
  } catch (err) {
    console.error(`[EmailService] ❌ Failed to send email:`, err.message);
    return { success: false, error: err.message };
  }
}

/**
 * Sends a password reset link to the user.
 * @param {string} to        Recipient email
 * @param {string} resetUrl  Full absolute reset link (e.g. https://.../auth/reset-password?token=XXX)
 * @returns {Promise<{success:boolean, messageId?:string, error?:string}>}
 */
async function sendPasswordResetEmail(to, resetUrl) {
  try {
    const html = `<div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;padding:30px;background:#f8f9fa;border-radius:12px;"><h1 style="color:#6366f1;text-align:center;">AI Assistant</h1><div style="background:white;padding:32px;border-radius:8px;"><h2 style="color:#1e293b;">Reset Your Password</h2><p style="color:#475569;">Someone (hopefully you) requested a password reset for your AI Assistant account. Click the button below to choose a new password:</p><div style="text-align:center;margin:24px 0;"><a href="${resetUrl}" style="background:#6366f1;color:white;padding:14px 28px;border-radius:8px;text-decoration:none;font-weight:bold;display:inline-block;">Reset Password</a></div><p style="color:#94a3b8;font-size:13px;">Or paste this link into your browser:<br><span style="word-break:break-all;color:#6366f1;">${resetUrl}</span></p><p style="color:#94a3b8;font-size:13px;">This link expires in <strong>1 hour</strong>. If you didn't request a reset, you can safely ignore this email.</p></div></div>`;

    const provider = getProvider();
    const info = await provider.sendMail({
      from: config.email.from,
      to,
      subject: 'Reset your AI Assistant password',
      html,
    });
    console.log(`[EmailService] ✅ Password reset email sent to ${to} via ${provider.name}`);
    return { success: true, messageId: info.messageId };
  } catch (err) {
    console.error(`[EmailService] ❌ Failed to send password reset email:`, err.message);
    return { success: false, error: err.message };
  }
}

/**
 * Sends a streak-at-risk reminder email.
 * @param {string} to        Recipient email
 * @param {string} fullName  Recipient display name
 * @param {number} streak    The user's current streak (days)
 * @returns {Promise<{success:boolean, messageId?:string, error?:string}>}
 */
async function sendStreakReminderEmail(to, fullName, streak) {
  try {
    const baseUrl = config.server.baseUrl;
    const html = `<div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;padding:30px;background:#f8f9fa;border-radius:12px;"><h1 style="color:#ef4444;text-align:center;">🔥 Don't Lose Your Streak!</h1><div style="background:white;padding:32px;border-radius:8px;"><h2 style="color:#1e293b;">Hey ${fullName || 'there'},</h2><p style="color:#475569;">Your current solve streak is <strong style="color:#ef4444;font-size:1.2em;">${streak} day${streak === 1 ? '' : 's'}</strong> — and you haven't solved a challenge yet today.</p><p style="color:#475569;">Don't let it reset! It only takes one quick challenge to keep the fire going.</p><div style="text-align:center;margin:24px 0;"><a href="${baseUrl}/game" style="background:#ef4444;color:white;padding:14px 28px;border-radius:8px;text-decoration:none;font-weight:bold;display:inline-block;">Solve a Challenge</a></div><p style="color:#94a3b8;font-size:13px;">Your streak resets at midnight. Quick — pick a 5-minute problem and keep <strong>${streak}</strong> on the board.</p></div></div>`;

    const provider = getProvider();
    const info = await provider.sendMail({
      from: config.email.from,
      to,
      subject: `🔥 Your ${streak}-day streak is at risk!`,
      html,
    });
    console.log(`[EmailService] ✅ Streak reminder sent to ${to} via ${provider.name}`);
    return { success: true, messageId: info.messageId };
  } catch (err) {
    console.error(`[EmailService] ❌ Failed to send streak reminder:`, err.message);
    return { success: false, error: err.message };
  }
}

module.exports = {
  generateVerificationCode,
  sendVerificationEmail,
  sendPasswordResetEmail,
  sendStreakReminderEmail,
  getProvider,
};
