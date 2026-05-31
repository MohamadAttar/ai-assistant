'use strict';
const path   = require('path');
const dotenv = require('dotenv');
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const REQUIRED = ['DB_HOST', 'DB_USER', 'DB_NAME', 'SESSION_SECRET'];
const missing  = REQUIRED.filter((k) => !process.env[k]);
if (missing.length) throw new Error(`Missing env vars: ${missing.join(', ')}`);

module.exports = Object.freeze({
  nodeEnv: process.env.NODE_ENV || 'development',
  server:  Object.freeze({ port: parseInt(process.env.PORT, 10) || 3000, baseUrl: process.env.BASE_URL || 'http://localhost:3000' }),
  db:      Object.freeze({ host: process.env.DB_HOST, port: parseInt(process.env.DB_PORT, 10) || 3306, user: process.env.DB_USER, password: process.env.DB_PASSWORD || '', name: process.env.DB_NAME, ssl: process.env.DB_SSL === 'true' }),
  session: Object.freeze({ secret: process.env.SESSION_SECRET, timeout: parseInt(process.env.SESSION_TIMEOUT, 10) || 1800000 }),
  jdoodle: Object.freeze({ clientId: process.env.JDOODLE_CLIENT_ID || '', clientSecret: process.env.JDOODLE_CLIENT_SECRET || '' }),
  openrouter: Object.freeze({ apiKey: process.env.OPENROUTER_API_KEY || '' }),
  brevoApiKey: process.env.BREVO_API_KEY || '',
  resendApiKey: process.env.RESEND_API_KEY || '',
  email:   Object.freeze({ host: process.env.SMTP_HOST || 'smtp.gmail.com', port: parseInt(process.env.SMTP_PORT, 10) || 587, secure: process.env.SMTP_SECURE === 'true', user: process.env.SMTP_USER || '', pass: process.env.SMTP_PASS || '', from: process.env.EMAIL_FROM || 'AI Assistant <noreply@ai-assistant.com>' }),
  verification: Object.freeze({ codeLength: parseInt(process.env.VERIFICATION_CODE_LENGTH, 10) || 6, codeExpiry: parseInt(process.env.VERIFICATION_CODE_EXPIRY, 10) || 600000 }),
});
