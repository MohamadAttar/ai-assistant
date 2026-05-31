'use strict';
const app    = require('./app');
const config = require('./config/env');
const db     = require('./config/database');
const cfService = require('./services/codeforces.service');
const examPdfService = require('./services/exam-pdf.service');
let server   = null;

async function start() {
  try {
    console.log('🔌 Testing database connection...');
    await db.testConnection();
    console.log('✅ Database connected successfully');
    const port = config.server.port;
    server = app.listen(port, () => {
      console.log(`\n🚀 AI Assistant running at ${config.server.baseUrl}\n   Environment: ${config.nodeEnv}\n   Health: ${config.server.baseUrl}/health\n`);
    });
    server.on('error', (err) => { console.error('❌ Server error:', err.code === 'EADDRINUSE' ? `Port ${port} already in use.` : err); process.exit(1); });
  } catch (err) { console.error('❌ Failed to start:', err.message); process.exit(1); }
}

async function shutdown(signal) {
  console.log(`\n📦 ${signal} received. Shutting down...`);
  if (server) await new Promise((r) => server.close(r));
  try { await cfService.shutdown(); } catch (e) { console.error('CF browser close error:', e.message); }
  try { await examPdfService.shutdown(); } catch (e) { console.error('Exam PDF browser close error:', e.message); }
  try { await db.closeConnection(); } catch (e) { console.error('DB close error:', e.message); }
  console.log('👋 Goodbye!');
  process.exit(0);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT',  () => shutdown('SIGINT'));
process.on('unhandledRejection', (reason) => { console.error('⚠️ Unhandled rejection:', reason); if (config.nodeEnv === 'production') shutdown('unhandledRejection'); });
process.on('uncaughtException',  (err)    => { console.error('💥 Uncaught exception:', err); shutdown('uncaughtException'); });

start();
