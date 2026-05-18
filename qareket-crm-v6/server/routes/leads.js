const express = require('express');
const { body, query } = require('express-validator');
const Lead = require('../models/Lead');
const Client = require('../models/Client');
const Activity = require('../models/Activity');
const validate = require('../middleware/validate');
const { auth, authorize } = require('../middleware/auth');
const { generateLeadId } = require('../utils/helpers');
const wsManager = require('../websocket/socket');
const router = express.Router();

// @route   GET /api/leads
// @desc    Список заявок с фильтрами
// @access  Private
router.get('/', auth, async (req, res, next) => {
  try {
    const { status, search, assignee, client, source, page = 1, limit = 20, sort = '-createdAt' } = req.query;

    // Whitelist сортировки — блокируем sort injection
    const ALLOWED_SORT = ['-createdAt','createdAt','-updatedAt','updatedAt','-sum','sum','title','-title','status','-status'];
    const safeSort = ALLOWED_SORT.includes(sort) ? sort : '-createdAt';

    // Ограничиваем limit — защита от DoS
    const safeLimit = Math.min(Math.max(parseInt(limit) || 20, 1), 100);
    const safePage  = Math.max(parseInt(page) || 1, 1);

    const filter = { isDeleted: false };
    if (status) filter.status = status;
    if (assignee) filter.assignee = assignee;
    if (client) filter.client = client;
    if (source) filter.source = source;
    if (search) {
      filter.$or = [
        { title: { $regex: search, $options: 'i' } },
        { description: { $regex: search, $options: 'i' } },
        { leadId: { $regex: search, $options: 'i' } },
        { clientName: { $regex: search, $options: 'i' } }
      ];
    }

    const [leads, total] = await Promise.all([
      Lead.find(filter)
        .populate('client', 'name color industry email phone')
        .populate('assignee', 'name avatar role')
        .populate('manager', 'name avatar')
        .sort(safeSort)
        .skip((safePage - 1) * safeLimit)
        .limit(safeLimit),
      Lead.countDocuments(filter)
    ]);

    // Статистика по статусам
    const stats = await Lead.aggregate([
      { $match: { isDeleted: false } },
      { $group: { _id: '$status', count: { $sum: 1 } } }
    ]);

    res.json({
      success: true,
      data: leads,
      pagination: { page: parseInt(page), limit: parseInt(limit), total, pages: Math.ceil(total / limit) },
      stats: stats.reduce((acc, s) => ({ ...acc, [s._id]: s.count }), {})
    });
  } catch (err) {
    next(err);
  }
});

// @route   GET /api/leads/dashboard
// @desc    Данные для дашборда
// @access  Private
router.get('/dashboard/stats', auth, async (req, res, next) => {
  try {
    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    const [totalLeads, newLeads, inProgress, pendingProposal, completed, revenue, myLeads] = await Promise.all([
      Lead.countDocuments({ isDeleted: false }),
      Lead.countDocuments({ status: 'Новая', isDeleted: false }),
      Lead.countDocuments({ status: 'В работе', isDeleted: false }),
      Lead.countDocuments({ status: 'Ожидает КП', isDeleted: false }),
      Lead.countDocuments({ status: 'Завершена', isDeleted: false }),
      Lead.aggregate([
        { $match: { status: 'Завершена', createdAt: { $gte: startOfMonth }, isDeleted: false } },
        { $group: { _id: null, total: { $sum: '$sum' } } }
      ]),
      Lead.countDocuments({ assignee: req.user._id, status: { $nin: ['Завершена', 'Отклонена'] }, isDeleted: false })
    ]);

    // Последние 5 заявок
    const latest = await Lead.find({ isDeleted: false })
      .populate('client', 'name')
      .populate('assignee', 'name avatar')
      .sort('-createdAt')
      .limit(5);

    res.json({
      success: true,
      kpi: {
        total: totalLeads,
        new: newLeads,
        inProgress,
        pendingProposal,
        completed,
        revenue: revenue[0]?.total || 0,
        myLeads
      },
      latest
    });
  } catch (err) {
    next(err);
  }
});

// @route   GET /api/leads/:id
// @desc    Заявка по ID
// @access  Private
router.get('/:id', auth, async (req, res, next) => {
  try {
    const lead = await Lead.findById(req.params.id)
      .populate('client')
      .populate('assignee', 'name avatar role phone')
      .populate('manager', 'name avatar role')
      .populate('products.product');

    if (!lead) {
      return res.status(404).json({ success: false, message: 'Заявка не найдена' });
    }

    res.json({ success: true, data: lead });
  } catch (err) {
    next(err);
  }
});

// @route   POST /api/leads
// @desc    Создать заявку
// @access  Private
router.post('/', auth,
  validate([
    body('title').trim().notEmpty().withMessage('Тема обязательна'),
    body('client').notEmpty().withMessage('Клиент обязателен'),
    body('source').optional().isIn(['Сайт', 'E-mail (IMAP)', 'Звонок', 'Вручную', 'Реферал', 'Выставка'])
  ]),
  async (req, res, next) => {
    try {
      const leadData = {
        ...req.body,
        leadId: generateLeadId(),
        manager: req.user._id
      };

      // Если клиент передан как строка — ищем или создаём
      if (typeof req.body.client === 'string' && !req.body.client.match(/^[0-9a-fA-F]{24}$/)) {
        let client = await Client.findOne({ name: req.body.client });
        if (!client) {
          client = await Client.create({ name: req.body.client });
        }
        leadData.client = client._id;
        leadData.clientName = client.name;
      }

      const lead = await Lead.create(leadData);
      await lead.populate('client assignee');

      // Обновляем статистику клиента
      await Client.findByIdAndUpdate(lead.client, {
        $inc: { 'stats.totalLeads': 1 },
        $set: { 'stats.lastLeadDate': new Date() }
      });

      // Лог активности
      await Activity.create({
        type: 'lead_created',
        user: req.user._id,
        userName: req.user.name,
        targetType: 'lead',
        targetId: lead._id,
        targetName: lead.title,
        description: `Создана заявка ${lead.leadId}`,
        icon: 'inbox',
        color: '#60a5fa'
      });

      res.status(201).json({ success: true, data: lead });
    } catch (err) {
      next(err);
    }
  }
);

// @route   PUT /api/leads/:id
// @desc    Обновить заявку
// @access  Private
router.put('/:id', auth, async (req, res, next) => {
  try {
    const oldLead = await Lead.findById(req.params.id);
    if (!oldLead) {
      return res.status(404).json({ success: false, message: 'Заявка не найдена' });
    }

    const lead = await Lead.findByIdAndUpdate(
      req.params.id, 
      {
        // Whitelist обновляемых полей
        ...(req.body.title       !== undefined && { title: req.body.title }),
        ...(req.body.description !== undefined && { description: req.body.description }),
        ...(req.body.status      !== undefined && { status: req.body.status }),
        ...(req.body.priority    !== undefined && { priority: req.body.priority }),
        ...(req.body.sum         !== undefined && { sum: Number(req.body.sum) }),
        ...(req.body.source      !== undefined && { source: req.body.source }),
        ...(req.body.clientName  !== undefined && { clientName: req.body.clientName }),
        ...(req.body.client      !== undefined && { client: req.body.client }),
        ...(req.body.assignee    !== undefined && { assignee: req.body.assignee }),
        ...(req.body.dueDate     !== undefined && { dueDate: req.body.dueDate }),
        ...(req.body.tags        !== undefined && { tags: Array.isArray(req.body.tags) ? req.body.tags.slice(0,20) : [] }),
        updatedAt: new Date()
      },
      { new: true }
    ).populate('client assignee');

    // Лог изменения статуса
    if (req.body.status && oldLead.status !== req.body.status) {
      await Activity.create({
        type: 'lead_updated',
        user: req.user._id,
        userName: req.user.name,
        targetType: 'lead',
        targetId: lead._id,
        targetName: lead.title,
        description: `Статус изменён: ${oldLead.status} → ${req.body.status}`,
        icon: 'refresh-cw',
        color: '#f59e0b'
      });
    }

    res.json({ success: true, data: lead });
  } catch (err) {
    next(err);
  }
});

// @route   POST /api/leads/:id/assign
// @desc    Назначить / сменить ответственного
// @access  Private
router.post('/:id/assign', auth, async (req, res, next) => {
  try {
    const { assigneeId, note } = req.body;

    const lead = await Lead.findById(req.params.id);
    if (!lead) {
      return res.status(404).json({ success: false, message: 'Заявка не найдена' });
    }

    const oldAssignee = lead.assignee;
    const wasAssigned = !!oldAssignee;

    // Обновляем заявку
    lead.assignee = assigneeId;
    if (lead.status === 'Новая') {
      lead.status = 'В работе';
    }

    // Добавляем в timeline
    lead.timeline.push({
      action: wasAssigned ? 'assignee_changed' : 'assigned',
      user: req.user._id,
      note: note || `Назначен ответственный`,
      timestamp: new Date()
    });

    await lead.save();
    await lead.populate('client assignee manager');

    // Лог активности
    await Activity.create({
      type: 'lead_assigned',
      user: req.user._id,
      userName: req.user.name,
      targetType: 'lead',
      targetId: lead._id,
      targetName: lead.title,
      description: wasAssigned 
        ? `Ответственный изменён на ${lead.assignee?.name || 'Неизвестно'}`
        : `Назначен ответственный: ${lead.assignee?.name || 'Неизвестно'}`,
      icon: 'user-check',
      color: '#14b8a6'
    });

    res.json({ 
      success: true, 
      data: lead,
      message: wasAssigned ? 'Ответственный изменён' : 'Ответственный назначен'
    });

    // WebSocket уведомление назначенному
    if (assigneeId && assigneeId !== req.user._id.toString()) {
      wsManager.sendToUser(assigneeId.toString(), 'notification', {
        type: 'assignment',
        title: wasAssigned ? '🔄 Заявка переназначена вам' : '📋 Вам назначена заявка',
        body: `${lead.leadId}: ${lead.title}`,
        color: '#14b8a6',
        icon: 'user-check',
        link: `/leads/${lead._id}`
      });
    }
  } catch (err) {
    next(err);
  }
});

// @route   POST /api/leads/:id/unassign
// @desc    Снять ответственного
// @access  Private
router.post('/:id/unassign', auth, async (req, res, next) => {
  try {
    const lead = await Lead.findByIdAndUpdate(
      req.params.id,
      { assignee: null, status: 'Новая' },
      { new: true }
    ).populate('client');

    if (!lead) {
      return res.status(404).json({ success: false, message: 'Заявка не найдена' });
    }

    await Activity.create({
      type: 'lead_updated',
      user: req.user._id,
      userName: req.user.name,
      targetType: 'lead',
      targetId: lead._id,
      targetName: lead.title,
      description: 'Ответственный снят, заявка возвращена в "Новые"',
      icon: 'user-x',
      color: '#ef4444'
    });

    res.json({ success: true, data: lead, message: 'Ответственный снят' });
  } catch (err) {
    next(err);
  }
});

// @route   POST /api/leads/bulk/assign
// @desc    Массовое назначение ответственного
// @access  Coordinator, Admin
router.post('/bulk/assign', auth, authorize('coordinator', 'admin'), async (req, res, next) => {
  try {
    const { leadIds, assigneeId } = req.body;

    const result = await Lead.updateMany(
      { _id: { $in: leadIds } },
      { assignee: assigneeId, status: 'В работе' }
    );

    res.json({ 
      success: true, 
      message: `Назначено ${result.modifiedCount} заявок`,
      modifiedCount: result.modifiedCount
    });
  } catch (err) {
    next(err);
  }
});

// @route   DELETE /api/leads/:id
// @desc    Мягкое удаление заявки
// @access  Private
router.delete('/:id', auth, async (req, res, next) => {
  try {
    await Lead.findByIdAndUpdate(req.params.id, { isDeleted: true });
    res.json({ success: true, message: 'Заявка удалена' });
  } catch (err) {
    next(err);
  }
});

// @route   POST /api/leads/:id/archive
// @desc    Архивировать заявку (статус = Отклонена + archived флаг)
router.post('/:id/archive', auth, async (req, res, next) => {
  try {
    const lead = await Lead.findByIdAndUpdate(
      req.params.id,
      { status: 'Отклонена', $push: { timeline: { action: 'archived', user: req.user._id, note: 'Заявка архивирована' } } },
      { new: true }
    );
    if (!lead) return res.status(404).json({ success: false, message: 'Заявка не найдена' });
    res.json({ success: true, data: lead, message: 'Заявка архивирована' });
  } catch (err) { next(err); }
});

// @route   POST /api/leads/:id/attach-email
// @desc    Привязать письмо к заявке
router.post('/:id/attach-email', auth, async (req, res, next) => {
  try {
    const { emailId } = req.body;
    const lead = await Lead.findByIdAndUpdate(
      req.params.id,
      { emailRef: emailId, $push: { timeline: { action: 'email_attached', user: req.user._id, note: 'Письмо прикреплено' } } },
      { new: true }
    ).populate('assignee', 'name avatar').populate('emailRef');
    res.json({ success: true, data: lead });
  } catch (err) { next(err); }
});

// @route   POST /api/leads/:id/comment
// @desc    Добавить комментарий к заявке в timeline
router.post('/:id/comment', auth, async (req, res, next) => {
  try {
    const { text } = req.body;
    if (!text?.trim()) return res.status(400).json({ success: false, message: 'Текст не должен быть пустым' });
    const lead = await Lead.findByIdAndUpdate(
      req.params.id,
      { $push: { timeline: { action: 'comment', user: req.user._id, note: text.trim() } } },
      { new: true }
    ).populate('timeline.user', 'name avatar');
    res.json({ success: true, data: lead });
  } catch (err) { next(err); }
});

// POST /api/leads/:id/link-email — привязать письмо к переписке заявки
router.post('/:id/link-email', auth, async (req, res, next) => {
  try {
    const { emailId } = req.body;
    if (!emailId) return res.status(400).json({ success: false, message: 'emailId обязателен' });
    const lead = await Lead.findByIdAndUpdate(
      req.params.id,
      {
        $addToSet: { linkedEmails: emailId },
        $push: { timeline: { action: 'email_linked', user: req.user._id, note: 'Письмо добавлено в переписку заявки' } }
      },
      { new: true }
    );
    res.json({ success: true, data: lead });
  } catch (err) { next(err); }
});

// DELETE /api/leads/:id/link-email/:emailId — отвязать письмо
router.delete('/:id/link-email/:emailId', auth, async (req, res, next) => {
  try {
    const lead = await Lead.findByIdAndUpdate(
      req.params.id,
      { $pull: { linkedEmails: req.params.emailId } },
      { new: true }
    );
    res.json({ success: true, data: lead });
  } catch (err) { next(err); }
});

module.exports = router;
