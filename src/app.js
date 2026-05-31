'use strict';
const path    = require('path');
const express = require('express');
const helmet  = require('helmet');
const morgan  = require('morgan');
const cors    = require('cors');
const flash   = require('connect-flash');
const expressLayouts = require('express-ejs-layouts');

const config = require('./config/env');
const sessionMiddleware            = require('./config/session');
const { setLocals }                = require('./middleware/auth');
const { csrfProtection, csrfLocals } = require('./middleware/csrf');
const { notFound, globalErrorHandler } = require('./middleware/errorHandler');

const authRoutes      = require('./routes/auth.routes');
const dashboardRoutes = require('./routes/dashboard.routes');
const profileRoutes   = require('./routes/profile.routes');
const codesRoutes     = require('./routes/codes.routes');
const reviewsRoutes   = require('./routes/reviews.routes');
const gameRoutes      = require('./routes/game.routes');
const apiRoutes       = require('./routes/api.routes');
const adminRoutes     = require('./routes/admin.routes');
const lectureRoutes   = require('./routes/lectures.routes');
const examsRoutes     = require('./routes/exams.routes');
const searchRoutes    = require('./routes/search.routes');

const app = express();

if (config.nodeEnv === 'production') app.set('trust proxy', 1);

app.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], scriptSrc: ["'self'", "'unsafe-inline'", 'https://code.jquery.com', 'https://cdn.jsdelivr.net', 'https://stackpath.bootstrapcdn.com'], styleSrc: ["'self'", "'unsafe-inline'", 'https://stackpath.bootstrapcdn.com', 'https://cdn.jsdelivr.net', 'https://cdnjs.cloudflare.com', 'https://fonts.googleapis.com'], fontSrc: ["'self'", 'https://cdnjs.cloudflare.com', 'https://fonts.gstatic.com'], imgSrc: ["'self'", 'data:', 'https:'], connectSrc: ["'self'"] } }, crossOriginEmbedderPolicy: false }));
app.use(cors({ origin: config.server.baseUrl, credentials: true }));
app.use(express.urlencoded({ extended: true, limit: '5mb' }));
app.use(express.json({ limit: '5mb' }));
app.use(express.static(path.join(__dirname, '..', 'public'), { maxAge: config.nodeEnv === 'production' ? '1d' : 0 }));

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(expressLayouts);
app.set('layout', 'layouts/main');

app.use(morgan(config.nodeEnv === 'production' ? 'combined' : 'dev'));
app.use(sessionMiddleware);
app.use(flash());
app.use((req, res, next) => { res.locals.successMessages = req.flash('success'); res.locals.errorMessages = req.flash('error'); res.locals.infoMessages = req.flash('info'); next(); });
app.use(csrfProtection);
app.use(csrfLocals);
app.use(setLocals);
app.use((req, res, next) => { res.locals.baseUrl = config.server.baseUrl; res.locals.year = new Date().getFullYear(); next(); });

app.get('/health', async (req, res) => {
  try { const db = require('./config/database'); await db.raw('SELECT 1'); res.json({ status: 'ok', database: 'connected', uptime: process.uptime() }); }
  catch (err) { res.status(503).json({ status: 'error', database: 'disconnected', error: err.message }); }
});

app.use('/',          authRoutes);
app.use('/dashboard', dashboardRoutes);
app.use('/profile',   profileRoutes);
app.use('/codes',     codesRoutes);
app.use('/reviews',   reviewsRoutes);
app.use('/game',      gameRoutes);
app.use('/api',       apiRoutes);
app.use('/admin',     adminRoutes);
app.use('/lectures',  lectureRoutes);
app.use('/exams',     examsRoutes);
app.use('/search',    searchRoutes);

app.get('/', (req, res) => res.render('index', { title: 'AI Assistant — Coding Education Platform' }));

app.use(notFound);
app.use(globalErrorHandler);

module.exports = app;
