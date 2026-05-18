const express = require('express');
const { body } = require('express-validator');
const Client = require('../models/Client');
const Lead = require('../models/Lead');
const Proposal = require('../models/Proposal');
const validate = require('../middleware/validate');
const { auth, authorize } = require('../middleware/auth');
const logger = require('../utils/logger');
const router = express.Router();

// @route   GET /api/clients
// @desc    Список клиентов с фильтрами и пагинацией
// @access  Private
router.get('/', auth, async (req, res, next) => {
  try {
    const { search, industry, status, page = 1, limit = 20, sort = '-createdAt' } = req.query;
    const ALLOWED_SORT = ['-createdAt','createdAt','-updatedAt','updatedAt','name','-name'];
    const safeSort  = ALLOWED_SORT.includes(sort) ? sort : '-createdAt';
    const safeLimit = Math.min(Math.max(parseInt(limit) || 20, 1), 100);
    const safePage  = Math.max(parseInt(page) || 1, 1);

    const filter = {};
    if (industry) filter.industry = industry;
    if (status) filter.status = status;
    if (search) {
      filter.$or = [
        { name: { $regex: search, $options: 'i' } },
        { shortName: { $regex: search, $options: 'i' } },
        { bin: { $regex: search, $options: 'i' } },
        { email: { $regex: search, $options: 'i' } },
        { 'contacts.name': { $regex: search, $options: 'i' } }
      ];
    }

    const [clients, total] = await Promise.all([
      Client.find(filter)
        .sort(safeSort)
        .skip((safePage - 1) * safeLimit)
        .limit(safeLimit),
      Client.countDocuments(filter)
    ]);

    // Статистика по статусам
    const statusStats = await Client.aggregate([
      { $match: {} },
      { $group: { _id: '$status', count: { $sum: 1 } } }
    ]);

    // Список индустрий
    const industries = await Client.distinct('industry');

    res.json({
      success: true,
      data: clients,
      stats: {
        total,
        byStatus: statusStats.reduce((acc, s) => ({ ...acc, [s._id]: s.count }), {}),
        industries
      },
      pagination: { page: parseInt(page), limit: parseInt(limit), total, pages: Math.ceil(total / limit) }
    });
  } catch (err) {
    next(err);
  }
});

// @route   GET /api/clients/:id
// @desc    Клиент по ID с полной информацией
// @access  Private
router.get('/:id', auth, async (req, res, next) => {
  try {
    const client = await Client.findById(req.params.id);
    if (!client) {
      return res.status(404).json({ success: false, message: 'Клиент не найден' });
    }

    // Получаем заявки клиента
    const leads = await Lead.find({ client: req.params.id, isDeleted: false })
      .populate('assignee', 'name avatar')
      .sort('-createdAt');

    // Получаем КП клиента
    const proposals = await Proposal.find({ client: req.params.id })
      .populate('manager', 'name avatar')
      .sort('-createdAt');

    res.json({ 
      success: true, 
      data: { 
        client, 
        leads,
        proposals,
        summary: {
          totalLeads: leads.length,
          totalProposals: proposals.length,
          totalRevenue: proposals.filter(p => p.status === 'Принято').reduce((sum, p) => sum + (p.total || 0), 0)
        }
      } 
    });
  } catch (err) {
    next(err);
  }
});

// @route   POST /api/clients
// @desc    Создать клиента
// @access  Private
router.post('/', auth,
  validate([body('name').trim().notEmpty().withMessage('Название обязательно')]),
  async (req, res, next) => {
    try {
      const { bin, name } = req.body;

      // Проверяем BIN на дубликат
      if (bin && bin.trim()) {
        const existing = await Client.findOne({ bin: bin.trim() });
        if (existing) {
          return res.status(409).json({
            success: false,
            message: `Компания с таким БИН уже существует: «${existing.name}»`,
            existingClient: { _id: existing._id, name: existing.name, bin: existing.bin }
          });
        }
      }

      // Мягкая проверка по названию (предупреждение)
      const sameName = await Client.findOne({ name: { $regex: new RegExp(`^${name.trim()}$`, 'i') } });
      if (sameName && !req.body.forceCreate) {
        return res.status(409).json({
          success: false,
          message: `Клиент с похожим названием уже существует: «${sameName.name}». Добавить всё равно?`,
          existingClient: { _id: sameName._id, name: sameName.name, bin: sameName.bin },
          isDuplicate: true,
          requireConfirm: true
        });
      }

      const client = await Client.create(req.body);
      logger.info(`Клиент создан: ${client.name} (${req.user.name})`);
      res.status(201).json({ success: true, data: client });
    } catch (err) {
      next(err);
    }
  }
);

// @route   PUT /api/clients/:id
// @desc    Обновить клиента
// @access  Private
router.put('/:id', auth, async (req, res, next) => {
  try {
    const client = await Client.findByIdAndUpdate(
      req.params.id, 
      {
        ...(req.body.name       !== undefined && { name: String(req.body.name).trim().slice(0,200) }),
        ...(req.body.bin        !== undefined && { bin: String(req.body.bin).replace(/\D/g,'').slice(0,12) }),
        ...(req.body.industry   !== undefined && { industry: req.body.industry }),
        ...(req.body.status     !== undefined && { status: req.body.status }),
        ...(req.body.email      !== undefined && { email: req.body.email }),
        ...(req.body.phone      !== undefined && { phone: req.body.phone }),
        ...(req.body.address    !== undefined && { address: req.body.address }),
        ...(req.body.color      !== undefined && { color: req.body.color }),
        ...(req.body.description!== undefined && { description: String(req.body.description).slice(0,2000) }),
        ...(req.body.contacts   !== undefined && { contacts: Array.isArray(req.body.contacts) ? req.body.contacts.slice(0,50) : [] }),
        updatedAt: new Date()
      },
      { new: true, runValidators: true }
    );

    if (!client) {
      return res.status(404).json({ success: false, message: 'Клиент не найден' });
    }

    res.json({ success: true, data: client });
  } catch (err) {
    next(err);
  }
});

// @route   POST /api/clients/:id/contacts
// @desc    Добавить контактное лицо
// @access  Private
router.post('/:id/contacts', auth, async (req, res, next) => {
  try {
    const client = await Client.findById(req.params.id);
    if (!client) {
      return res.status(404).json({ success: false, message: 'Клиент не найден' });
    }

    client.contacts.push(req.body);
    await client.save();

    res.status(201).json({ success: true, data: client.contacts });
  } catch (err) {
    next(err);
  }
});

// @route   DELETE /api/clients/:id/contacts/:contactId
// @desc    Удалить контактное лицо
// @access  Private
router.delete('/:id/contacts/:contactId', auth, async (req, res, next) => {
  try {
    const client = await Client.findById(req.params.id);
    if (!client) {
      return res.status(404).json({ success: false, message: 'Клиент не найден' });
    }

    client.contacts = client.contacts.filter(c => c._id.toString() !== req.params.contactId);
    await client.save();

    res.json({ success: true, data: client.contacts });
  } catch (err) {
    next(err);
  }
});

// @route   POST /api/clients/:id/history
// @desc    Добавить запись в историю
// @access  Private
router.post('/:id/history', auth, async (req, res, next) => {
  try {
    const client = await Client.findByIdAndUpdate(
      req.params.id,
      { 
        $push: { history: { note: String(req.body.note || '').slice(0,1000), type: req.body.type, user: req.user._id, createdAt: new Date() } },
        $set: { 'stats.lastContact': new Date() }
      },
      { new: true }
    );

    res.json({ success: true, data: client.history });
  } catch (err) {
    next(err);
  }
});

// @route   DELETE /api/clients/:id
// @desc    Удалить клиента
// @access  Admin, Coordinator
router.delete('/:id', auth, authorize('admin', 'coordinator'), async (req, res, next) => {
  try {
    await Client.findByIdAndDelete(req.params.id);
    res.json({ success: true, message: 'Клиент удалён' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
