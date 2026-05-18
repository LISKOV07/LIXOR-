const express = require('express');
const { body } = require('express-validator');
const Contact  = require('../models/Contact');
const { auth } = require('../middleware/auth');
const validate = require('../middleware/validate');
const router   = express.Router();

// Всё строго по owner — пользователь видит только свои контакты

// GET /api/contacts
router.get('/', auth, async (req, res, next) => {
  try {
    const { search = '', favorite, page = 1, limit = 100 } = req.query;
    const safeLimit = Math.min(200, Math.max(1, parseInt(limit) || 100));
    const safePage  = Math.max(1, parseInt(page) || 1);

    const filter = { owner: req.user._id };
    if (favorite === 'true') filter.favorite = true;
    if (search.trim()) {
      const s = search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').slice(0, 100);
      filter.$or = [
        { name:    { $regex: s, $options: 'i' } },
        { phone:   { $regex: s, $options: 'i' } },
        { email:   { $regex: s, $options: 'i' } },
        { company: { $regex: s, $options: 'i' } },
      ];
    }

    const [contacts, total] = await Promise.all([
      Contact.find(filter)
        .sort({ favorite: -1, name: 1 })
        .skip((safePage - 1) * safeLimit)
        .limit(safeLimit),
      Contact.countDocuments(filter)
    ]);

    res.json({ success: true, data: contacts, pagination: { total, page: safePage, limit: safeLimit } });
  } catch (err) { next(err); }
});

// POST /api/contacts
router.post('/', auth,
  validate([
    body('name').trim().notEmpty().withMessage('Имя обязательно').isLength({ max: 200 })
  ]),
  async (req, res, next) => {
    try {
      const contact = await Contact.create({
        owner:    req.user._id,
        name:     String(req.body.name).trim().slice(0, 200),
        phone:    String(req.body.phone    || '').slice(0, 50),
        phone2:   String(req.body.phone2   || '').slice(0, 50),
        email:    String(req.body.email    || '').toLowerCase().slice(0, 200),
        company:  String(req.body.company  || '').slice(0, 200),
        position: String(req.body.position || '').slice(0, 200),
        telegram: String(req.body.telegram || '').slice(0, 100),
        whatsapp: String(req.body.whatsapp || '').slice(0, 50),
        notes:    String(req.body.notes    || '').slice(0, 2000),
        favorite: Boolean(req.body.favorite),
        tags:     Array.isArray(req.body.tags) ? req.body.tags.slice(0, 10).map(t => String(t).slice(0, 50)) : []
      });
      res.status(201).json({ success: true, data: contact });
    } catch (err) { next(err); }
  }
);

// PUT /api/contacts/:id
router.put('/:id', auth, async (req, res, next) => {
  try {
    // Проверяем владельца
    const existing = await Contact.findOne({ _id: req.params.id, owner: req.user._id });
    if (!existing) return res.status(404).json({ success: false, message: 'Контакт не найден' });

    const updates = {
      ...(req.body.name     !== undefined && { name:     String(req.body.name).trim().slice(0, 200) }),
      ...(req.body.phone    !== undefined && { phone:    String(req.body.phone).slice(0, 50) }),
      ...(req.body.phone2   !== undefined && { phone2:   String(req.body.phone2).slice(0, 50) }),
      ...(req.body.email    !== undefined && { email:    String(req.body.email).toLowerCase().slice(0, 200) }),
      ...(req.body.company  !== undefined && { company:  String(req.body.company).slice(0, 200) }),
      ...(req.body.position !== undefined && { position: String(req.body.position).slice(0, 200) }),
      ...(req.body.telegram !== undefined && { telegram: String(req.body.telegram).slice(0, 100) }),
      ...(req.body.whatsapp !== undefined && { whatsapp: String(req.body.whatsapp).slice(0, 50) }),
      ...(req.body.notes    !== undefined && { notes:    String(req.body.notes).slice(0, 2000) }),
      ...(req.body.favorite !== undefined && { favorite: Boolean(req.body.favorite) }),
      ...(req.body.tags     !== undefined && { tags: Array.isArray(req.body.tags) ? req.body.tags.slice(0,10).map(t=>String(t).slice(0,50)) : [] }),
    };

    const contact = await Contact.findByIdAndUpdate(req.params.id, updates, { new: true });
    res.json({ success: true, data: contact });
  } catch (err) { next(err); }
});

// DELETE /api/contacts/:id
router.delete('/:id', auth, async (req, res, next) => {
  try {
    const result = await Contact.findOneAndDelete({ _id: req.params.id, owner: req.user._id });
    if (!result) return res.status(404).json({ success: false, message: 'Контакт не найден' });
    res.json({ success: true, message: 'Контакт удалён' });
  } catch (err) { next(err); }
});

// POST /api/contacts/:id/favorite — переключить избранное
router.post('/:id/favorite', auth, async (req, res, next) => {
  try {
    const contact = await Contact.findOne({ _id: req.params.id, owner: req.user._id });
    if (!contact) return res.status(404).json({ success: false, message: 'Контакт не найден' });
    contact.favorite = !contact.favorite;
    await contact.save();
    res.json({ success: true, data: contact });
  } catch (err) { next(err); }
});

module.exports = router;
