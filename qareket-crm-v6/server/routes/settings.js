const express = require('express');
const ImapConfig = require('../models/ImapConfig');
const Email = require('../models/Email');
const { auth, authorize } = require('../middleware/auth');
const logger = require('../utils/logger');
const router = express.Router();

// Проверка доступа к конфигу
function canAccessConfig(user, cfg) {
  if (!cfg) return false;
  if (['admin', 'coordinator'].includes(user.role)) return true;    // admin видит всё
  if (cfg.isShared) return true;                                    // общий ящик — всем виден
  if (cfg.owner && cfg.owner.toString() === user._id.toString()) return true; // свой ящик
  return false;
}

function canEditConfig(user, cfg) {
  if (!cfg) return false;
  if (user.role === 'admin') return true;
  if (cfg.owner && cfg.owner.toString() === user._id.toString()) return true;
  return false;
}

// GET /api/settings/imap — только свои + общие (isShared) + admin видит все
router.get('/imap', auth, async (req, res, next) => {
  try {
    let query = {};
    if (!['admin', 'coordinator'].includes(req.user.role)) {
      // Не-admin: видит свои ящики + общие
      query = {
        $or: [
          { owner: req.user._id },
          { isShared: true },
          { owner: null, isShared: true } // легаси: старые ящики без owner помечены isShared
        ]
      };
    }
    const configs = await ImapConfig.find(query).select('-password -smtpPass');
    res.json({ success: true, data: configs });
  } catch (err) { next(err); }
});

// POST /api/settings/imap — любой юзер создаёт свой ящик
router.post('/imap', auth, async (req, res, next) => {
  try {
    const { name, email, host, port, tls, username, password, autoCreateLeads,
            smtpHost, smtpPort, smtpUser, smtpPass, signature, isShared } = req.body;

    if (!email || !host || !username || !password) {
      return res.status(400).json({ success: false, message: 'Заполните обязательные поля: email, host, username, password' });
    }

    const exists = await ImapConfig.findOne({ email: email.toLowerCase() });
    if (exists) {
      return res.status(400).json({ success: false, message: 'Ящик с таким email уже существует' });
    }

    const config = await ImapConfig.create({
      name: name || email,
      email: email.toLowerCase(),
      host, port: port || 993,
      tls: tls !== false,
      username, password,
      autoCreateLeads: autoCreateLeads !== false,
      smtpHost, smtpPort: smtpPort || 465,
      smtpUser, smtpPass, signature,
      owner: req.user._id,
      // Только admin/coordinator может сделать ящик общим
      isShared: ['admin', 'coordinator'].includes(req.user.role) ? (isShared === true) : false,
      status: 'connected'
    });

    const imapService = require('../services/imapService');
    try {
      await imapService.testConnection(config);
      config.status = 'connected'; config.lastError = null;
    } catch (testErr) {
      config.status = 'error'; config.lastError = testErr.message;
    }
    await config.save();

    logger.info(`IMAP ящик добавлен: ${email} (${req.user.name})`);
    const obj = config.toObject();
    delete obj.password; delete obj.smtpPass;
    res.status(201).json({
      success: true, data: obj,
      testResult: config.status === 'connected' ? 'Подключение успешно' : 'Ошибка: ' + config.lastError
    });
  } catch (err) { next(err); }
});

// PUT /api/settings/imap/:id — редактировать может owner или admin
router.put('/imap/:id', auth, async (req, res, next) => {
  try {
    const cfg = await ImapConfig.findById(req.params.id);
    if (!cfg) return res.status(404).json({ success: false, message: 'Ящик не найден' });
    if (!canEditConfig(req.user, cfg)) return res.status(403).json({ success: false, message: 'Нет прав на редактирование этого ящика' });

    const updates = { ...req.body, updatedAt: new Date() };
    if (!updates.password) delete updates.password;
    if (!updates.smtpPass) delete updates.smtpPass;
    // Только admin может менять isShared
    if (!['admin', 'coordinator'].includes(req.user.role)) delete updates.isShared;

    const updated = await ImapConfig.findByIdAndUpdate(req.params.id, updates, { new: true });
    const obj = updated.toObject();
    delete obj.password; delete obj.smtpPass;
    res.json({ success: true, data: obj });
  } catch (err) { next(err); }
});

// DELETE /api/settings/imap/:id — удалять может owner или admin
router.delete('/imap/:id', auth, async (req, res, next) => {
  try {
    const cfg = await ImapConfig.findById(req.params.id);
    if (!cfg) return res.status(404).json({ success: false, message: 'Ящик не найден' });
    if (!canEditConfig(req.user, cfg)) return res.status(403).json({ success: false, message: 'Нет прав на удаление этого ящика' });

    // Удаляем все письма этого ящика
    const emailCount = await Email.countDocuments({ imapConfigId: req.params.id });
    await Email.deleteMany({ imapConfigId: req.params.id });
    await ImapConfig.findByIdAndDelete(req.params.id);
    logger.info(`IMAP ящик удалён: ${cfg.email}, писем удалено: ${emailCount}`);
    res.json({ success: true, message: `IMAP ящик удалён. Писем удалено: ${emailCount}` });
  } catch (err) { next(err); }
});

// POST /api/settings/imap/:id/test
router.post('/imap/:id/test', auth, async (req, res, next) => {
  try {
    const cfg = await ImapConfig.findById(req.params.id);
    if (!cfg) return res.status(404).json({ success: false, message: 'Ящик не найден' });
    if (!canAccessConfig(req.user, cfg)) return res.status(403).json({ success: false, message: 'Нет доступа' });

    const imapService = require('../services/imapService');
    try {
      await imapService.testConnection(cfg);
      cfg.status = 'connected'; cfg.lastError = null; cfg.lastSync = new Date();
      await cfg.save();
      res.json({ success: true, connected: true, message: 'Подключение успешно' });
    } catch (err) {
      cfg.status = 'error'; cfg.lastError = err.message;
      await cfg.save();
      res.status(400).json({ success: false, connected: false, message: 'Ошибка: ' + err.message });
    }
  } catch (err) { next(err); }
});

// POST /api/settings/imap/:id/sync
router.post('/imap/:id/sync', auth, async (req, res, next) => {
  try {
    const cfg = await ImapConfig.findById(req.params.id);
    if (!cfg) return res.status(404).json({ success: false, message: 'Ящик не найден' });
    if (!canAccessConfig(req.user, cfg)) return res.status(403).json({ success: false, message: 'Нет доступа' });

    const imapService = require('../services/imapService');
    const result = await imapService.checkMail(cfg._id.toString());
    res.json({ success: true, message: `Синхронизация завершена. Новых писем: ${result.newEmails}`, data: result });
  } catch (err) { next(err); }
});

// GET /api/settings/smtp
router.get('/smtp', auth, authorize('admin'), async (req, res, next) => {
  try {
    res.json({ success: true, data: { host: process.env.SMTP_HOST, port: process.env.SMTP_PORT, user: process.env.SMTP_USER, from: process.env.SMTP_FROM } });
  } catch (err) { next(err); }
});

// POST /api/settings/smtp/test
router.post('/smtp/test', auth, authorize('admin'), async (req, res, next) => {
  try {
    const nodemailer = require('nodemailer');
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST, port: process.env.SMTP_PORT || 587, secure: false,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
    });
    await transporter.sendMail({
      from: process.env.SMTP_FROM, to: req.user.email,
      subject: 'Тестовое письмо из Qareket CRM',
      html: '<p>Если вы получили это письмо — SMTP настроен правильно!</p>'
    });
    res.json({ success: true, message: 'Тестовое письмо отправлено на ' + req.user.email });
  } catch (err) { next(err); }
});

module.exports = router;
