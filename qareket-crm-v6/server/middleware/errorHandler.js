const logger = require('../utils/logger');

const errorHandler = (err, req, res, next) => {
  // Логируем с контекстом запроса
  logger.error(`${req.method} ${req.path} — ${err.message}`, {
    stack: err.stack,
    user: req.user?._id,
    body: process.env.NODE_ENV === 'development' ? req.body : '[hidden]'
  });

  // Mongoose duplicate key
  if (err.code === 11000) {
    const field = Object.keys(err.keyValue || {})[0] || 'поле';
    return res.status(409).json({ success: false, message: `Запись с таким «${field}» уже существует.` });
  }

  // Mongoose validation
  if (err.name === 'ValidationError') {
    const messages = Object.values(err.errors).map(v => v.message);
    return res.status(400).json({ success: false, message: messages.join('; ') });
  }

  // Mongoose CastError (неверный ObjectId)
  if (err.name === 'CastError') {
    return res.status(400).json({ success: false, message: 'Неверный формат идентификатора' });
  }

  // JWT errors
  if (err.name === 'JsonWebTokenError') {
    return res.status(401).json({ success: false, message: 'Недействительный токен.' });
  }
  if (err.name === 'TokenExpiredError') {
    return res.status(401).json({ success: false, message: 'Сессия истекла. Войдите снова.' });
  }

  // Multer errors
  if (err.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ success: false, message: 'Файл слишком большой (макс 20МБ)' });
  }
  if (err.code === 'LIMIT_FILE_COUNT') {
    return res.status(400).json({ success: false, message: 'Слишком много файлов (макс 10)' });
  }
  if (err.message?.startsWith('Тип файла не разрешён')) {
    return res.status(400).json({ success: false, message: err.message });
  }

  // Rate limit (передаётся как обычный error иногда)
  if (err.status === 429) {
    return res.status(429).json({ success: false, message: err.message });
  }

  // Всё остальное — 500, без деталей в production
  const isProd = process.env.NODE_ENV === 'production';
  res.status(err.statusCode || 500).json({
    success: false,
    message: isProd ? 'Внутренняя ошибка сервера' : (err.message || 'Ошибка сервера'),
    ...(isProd ? {} : { stack: err.stack })
  });
};

module.exports = errorHandler;
