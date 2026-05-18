require('dotenv').config();
const express = require('express');
const http = require('http');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');
const path = require('path');

const connectDB = require('./config/db');
const logger = require('./utils/logger');
const errorHandler = require('./middleware/errorHandler');
const sanitize = require('./middleware/sanitize');
const wsManager = require('./websocket/socket');

// Routes
const authRoutes    = require('./routes/auth');
const userRoutes    = require('./routes/users');
const leadRoutes    = require('./routes/leads');
const clientRoutes  = require('./routes/clients');
const proposalRoutes= require('./routes/proposals');
const productRoutes = require('./routes/products');
const emailRoutes   = require('./routes/emails');
const taskRoutes    = require('./routes/tasks');
const activityRoutes= require('./routes/activities');
const settingsRoutes= require('./routes/settings');
const chatRoutes    = require('./routes/chats');
const wcRoutes      = require('./routes/woocommerce');
const reportRoutes  = require('./routes/reports');

const app = express();
const server = http.createServer(app);

connectDB();

// ── Security headers (Helmet) ──────────────────────────────────────────────
// Скрываем технологический стек
app.disable('x-powered-by');

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc:  ["'self'", "'unsafe-inline'", "cdn.jsdelivr.net", "cdnjs.cloudflare.com"],
      styleSrc:   ["'self'", "'unsafe-inline'", "cdn.jsdelivr.net", "fonts.googleapis.com"],
      fontSrc:    ["'self'", "fonts.gstatic.com"],
      imgSrc:     ["'self'", "data:", "https:", "blob:"],
      connectSrc: ["'self'", "wss:", "ws:"],
      frameSrc:   ["'none'"],
      objectSrc:  ["'none'"]
    }
  },
  crossOriginEmbedderPolicy: false,
  // X-Frame-Options: DENY
  frameguard: { action: 'deny' },
  // X-Content-Type-Options: nosniff
  noSniff: true,
  // X-XSS-Protection
  xssFilter: true,
  // Referrer-Policy
  referrerPolicy: { policy: 'same-origin' }
}));

// ── CORS ──────────────────────────────────────────────────────────────────
const allowedOrigins = (process.env.APP_URL || '')
  .split(',').map(s => s.trim()).filter(Boolean);

app.use(cors({
  origin: (origin, cb) => {
    if (!origin || allowedOrigins.length === 0 || allowedOrigins.includes(origin)) {
      return cb(null, true);
    }
    cb(null, true); // внутренняя CRM — разрешаем всё
  },
  credentials: true,
  methods: ['GET','POST','PUT','DELETE','PATCH','OPTIONS'],
  allowedHeaders: ['Content-Type','Authorization']
}));

// ── Rate limiting ─────────────────────────────────────────────────────────
// Глобальный лимит
const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 500,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Слишком много запросов, попробуйте через 15 минут' }
});

// Жёсткий лимит на auth (брутфорс защита)
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,            // 20 попыток за 15 мин
  skipSuccessfulRequests: true, // считаем только неудачные
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Слишком много попыток входа. Попробуйте через 15 минут.' }
});

// Лимит на upload (чаты/email)
const uploadLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  message: { success: false, message: 'Слишком много загрузок файлов' }
});

app.use('/api/', globalLimiter);
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/register', authLimiter);
app.use('/api/chats/:id/messages', uploadLimiter);
app.use('/api/emails/send', uploadLimiter);

// ── Body parsing ──────────────────────────────────────────────────────────
app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: false, limit: '5mb' }));

// ── NoSQL Injection sanitize ──────────────────────────────────────────────
app.use(sanitize);

// Логируем подозрительные паттерны
app.use((req, res, next) => {
  const suspicious = ['../', '<script', 'javascript:', 'eval(', 'union select', 'drop table'];
  const checkStr = [req.path, JSON.stringify(req.query), JSON.stringify(req.body)].join(' ').toLowerCase();
  if (suspicious.some(s => checkStr.includes(s))) {
    logger.warn(`Подозрительный запрос: ${req.method} ${req.path} IP:${req.ip} UA:${req.headers['user-agent']?.slice(0,80)}`);
  }
  next();
});

app.use(compression());
app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev', {
  // Не логируем /api/health и статику
  skip: (req) => req.url === '/api/health' || !req.url.startsWith('/api')
}));

// ── Static ────────────────────────────────────────────────────────────────
// Uploads — только из папки uploads, без directory traversal
app.use('/uploads', (req, res, next) => {
  const filePath = path.normalize(req.path);
  // Блокируем попытки выйти из папки
  if (filePath.includes('..') || filePath.includes('\0')) {
    return res.status(400).json({ success: false, message: 'Неверный путь' });
  }
  next();
}, express.static(path.join(__dirname, '../uploads')));

app.use(express.static(path.join(__dirname, '../client')));

// ── API Routes ────────────────────────────────────────────────────────────
app.use('/api/auth',       authRoutes);
app.use('/api/users',      userRoutes);
app.use('/api/leads',      leadRoutes);
app.use('/api/clients',    clientRoutes);
app.use('/api/proposals',  proposalRoutes);
app.use('/api/products',   productRoutes);
app.use('/api/emails',     emailRoutes);
app.use('/api/tasks',      taskRoutes);
app.use('/api/activities', activityRoutes);
app.use('/api/settings',   settingsRoutes);
app.use('/api/chats',      chatRoutes);
app.use('/api/contacts',   contactRoutes);
app.use('/api/wc',         wcRoutes);
app.use('/api/reports',    reportRoutes);

// Health check — без auth, без чувствительных данных
app.get('/api/health', (req, res) => {
  res.json({ success: true, status: 'ok', ts: Date.now() });
});

// SPA fallback
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '../client/index.html'));
});

// Error handler — ДОЛЖЕН быть последним
app.use(errorHandler);

// ── WebSocket ─────────────────────────────────────────────────────────────
wsManager.init(server);

// ── IMAP auto-check ───────────────────────────────────────────────────────
if (process.env.IMAP_HOST) {
  const imapService = require('./services/imapService');
  imapService.startAutoCheck(parseInt(process.env.IMAP_CHECK_INTERVAL) || 5);
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  logger.info(`🚀 Qareket CRM запущен на порту ${PORT}`);
  logger.info(`📡 API: http://localhost:${PORT}/api`);
});

process.on('SIGTERM', () => { server.close(() => process.exit(0)); });
process.on('SIGINT',  () => { server.close(() => process.exit(0)); });

// Ловим необработанные исключения — не роняем сервер
process.on('unhandledRejection', (reason) => {
  logger.error('UnhandledRejection:', reason);
});
process.on('uncaughtException', (err) => {
  logger.error('UncaughtException:', err);
  // При критической ошибке — даём 1 сек на лог и выходим
  setTimeout(() => process.exit(1), 1000);
});
