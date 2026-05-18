/**
 * sanitize.js — защита от NoSQL инъекций и опасных полей
 * 
 * Уязвимость: если req.body = { "password": { "$gt": "" } }
 * Mongoose выполнит запрос как оператор — обход аутентификации.
 */

// Рекурсивно удаляем ключи начинающиеся с $ и содержащие точки (dot notation)
function sanitizeObject(obj) {
  if (obj === null || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(sanitizeObject);

  return Object.keys(obj).reduce((acc, key) => {
    // Убиваем MongoDB операторы и dot notation в ключах
    if (key.startsWith('$') || key.includes('.')) return acc;
    acc[key] = sanitizeObject(obj[key]);
    return acc;
  }, {});
}

const sanitize = (req, res, next) => {
  if (req.body) req.body = sanitizeObject(req.body);
  if (req.query) req.query = sanitizeObject(req.query);
  if (req.params) req.params = sanitizeObject(req.params);
  next();
};

module.exports = sanitize;
