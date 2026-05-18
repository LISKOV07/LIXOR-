const express = require('express');
const Email = require('../models/Email');
const ImapConfig = require('../models/ImapConfig');
const { auth, authorize } = require('../middleware/auth');
const router = express.Router();

// Получить ID конфигов доступных юзеру
// Admin/coordinator — все конфиги
// Manager — только конфиги которые ему явно назначены (или все если личные ящики)
// По умолчанию: все письма видны всем (как общий почтовый ящик компании)
// НО: если у конфига есть assignedTo — только им
async function getAccessibleConfigIds(user) {
  const configs = await ImapConfig.find({ isActive: true }).select('_id assignedTo');
  if (['admin', 'coordinator'].includes(user.role)) {
    return configs.map(c => c._id);
  }
  // Менеджеры видят общие ящики (без assignedTo) и свои
  return configs
    .filter(c => !c.assignedTo || c.assignedTo.length === 0 ||
      (c.assignedTo || []).some(id => id.toString() === user._id.toString()))
    .map(c => c._id);
}

// @route   GET /api/emails
router.get('/', auth, async (req, res, next) => {
  try {
    const { unread, autoLead, page = 1, limit = 50, configId } = req.query;
    const filter = {};
    if (unread === 'true') filter.isRead = false;
    if (autoLead === 'true') filter.isAutoLead = true;

    // Фильтр по конкретному конфигу если передан
    if (configId) {
      filter.imapConfigId = configId;
    } else {
      // Фильтруем по доступным конфигам
      const accessibleIds = await getAccessibleConfigIds(req.user);
      if (accessibleIds.length > 0) {
        filter.imapConfigId = { $in: accessibleIds };
      }
      // Если конфигов нет — показываем письма без imapConfigId (legacy)
    }

    const skip = (parseInt(page) - 1) * parseInt(limit);
    const [emails, total] = await Promise.all([
      Email.find(filter).sort({ date: -1 }).skip(skip).limit(parseInt(limit)),
      Email.countDocuments(filter)
    ]);

    res.json({ success: true, data: emails, pagination: { page: parseInt(page), limit: parseInt(limit), total } });
  } catch (err) { next(err); }
});

// @route   GET /api/emails/:id
router.get('/:id', auth, async (req, res, next) => {
  try {
    const email = await Email.findById(req.params.id);
    if (!email) return res.status(404).json({ success: false, message: 'Письмо не найдено' });
    if (!email.isRead) { email.isRead = true; await email.save(); }
    res.json({ success: true, data: email });
  } catch (err) { next(err); }
});

// @route   POST /api/emails/:id/create-lead
router.post('/:id/create-lead', auth, async (req, res, next) => {
  try {
    const Lead = require('../models/Lead');
    const { generateLeadId } = require('../utils/helpers');

    const email = await Email.findById(req.params.id);
    if (!email) return res.status(404).json({ success: false, message: 'Письмо не найдено' });

    const leadId = await generateLeadId();
    const lead = await Lead.create({
      leadId,
      title: email.subject || 'Заявка из письма',
      clientName: email.fromName || email.from,
      source: 'Email',
      status: 'Новая',
      description: email.bodyText || '',
      emailRef: email._id,
      manager: req.user._id,
      timeline: [{ action: 'created', user: req.user._id, note: `Создана из письма от ${email.from}` }]
    });

    email.isAutoLead = true;
    email.lead = lead._id;
    email.leadId = lead.leadId;
    await email.save();

    res.json({ success: true, data: lead });
  } catch (err) { next(err); }
});

// @route   POST /api/emails/fetch-imap
router.post('/fetch-imap', auth, async (req, res, next) => {
  try {
    const imapService = require('../services/imapService');
    const result = await imapService.checkMail();
    res.json({ success: true, message: `Проверка завершена. Новых писем: ${result.newEmails}`, data: result });
  } catch (err) { next(err); }
});

// @route   POST /api/emails/send  (поддержка multipart и JSON)
router.post('/send', auth, async (req, res, next) => {
  try {
    const nodemailer = require('nodemailer');
    const multer = require('multer');
    const ALLOWED_EMAIL_MIME = [
      'image/jpeg','image/png','image/gif','image/webp',
      'application/pdf',
      'application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'text/plain','text/csv','application/zip'
    ];

    const { configId, to, subject, body } = req.body;
    if (!configId || !to || !subject || !body) {
      return res.status(400).json({ success: false, message: 'Обязательные поля: configId, to, subject, body' });
    }
    // Валидируем email адреса получателей
    const toList = (Array.isArray(to) ? to : to.split(/[,;]+/)).map(e => e.trim()).filter(Boolean);
    const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const invalidEmails = toList.filter(e => !emailRe.test(e));
    if (invalidEmails.length > 0) {
      return res.status(400).json({ success: false, message: `Неверный email: ${invalidEmails[0]}` });
    }
    if (toList.length > 50) {
      return res.status(400).json({ success: false, message: 'Максимум 50 получателей' });
    }
    // Ограничение длины subject и body
    if (String(subject).length > 500) {
      return res.status(400).json({ success: false, message: 'Тема слишком длинная (макс 500)' });
    }

    const config = await ImapConfig.findById(configId);
    if (!config) return res.status(404).json({ success: false, message: 'SMTP конфиг не найден' });

    const smtpPort = config.smtpPort || 465;
    const secure = smtpPort === 465;

    const transporter = nodemailer.createTransport({
      host: config.smtpHost || config.host,
      port: smtpPort,
      secure,
      auth: {
        user: config.smtpUser || config.username,
        pass: config.smtpPass || config.password
      },
      tls: { rejectUnauthorized: process.env.NODE_ENV === 'production' }
    });

    const mailOpts = {
      from: `"${config.name}" <${config.email}>`,
      to,
      subject,
      html: body.replace(/\n/g, '<br>'),
      text: body
    };

    // Вложения из req.files (multipart/form-data)
    if (req.files && req.files.length > 0) {
      // Фильтруем файлы по MIME типу
      const safeFiles = req.files.filter(f => ALLOWED_EMAIL_MIME.includes(f.mimetype));
      mailOpts.attachments = safeFiles.map(f => ({
        // Санитизируем имя файла — убираем path traversal и спецсимволы
        filename: f.originalname.replace(/[/\\\0<>:"?*|]/g,'_').slice(0,255),
        content: f.buffer
      }));
    }

    await transporter.sendMail(mailOpts);
    res.json({ success: true, message: 'Письмо отправлено' });
  } catch (err) { next(err); }
});

module.exports = router;
