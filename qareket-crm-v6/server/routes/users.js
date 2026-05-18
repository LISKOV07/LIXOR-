const express = require('express');
const { body } = require('express-validator');
const User = require('../models/User');
const validate = require('../middleware/validate');
const { auth, authorize } = require('../middleware/auth');
const router = express.Router();

// @route   GET /api/users
// @desc    Список активных пользователей (для пикера — доступно всем)
// @access  Private
router.get('/', auth, async (req, res, next) => {
  try {
    const isAdminOrCoord = ['admin', 'coordinator'].includes(req.user.role);
    const fields = isAdminOrCoord ? '-password' : 'name avatar role isActive phone department';
    const users = await User.find({ isActive: true }).select(fields).sort({ name: 1 });
    res.json({ success: true, count: users.length, data: users });
  } catch (err) {
    next(err);
  }
});

// @route   GET /api/users/all
// @desc    Все пользователи включая неактивных (только admin/coordinator)
// @access  Admin, Coordinator
router.get('/all', auth, authorize('admin', 'coordinator'), async (req, res, next) => {
  try {
    const users = await User.find().select('-password').sort({ createdAt: -1 });
    res.json({ success: true, count: users.length, data: users });
  } catch (err) {
    next(err);
  }
});

// @route   GET /api/users/online
// @desc    Пользователи онлайн
// @access  Private
router.get('/online', auth, async (req, res, next) => {
  try {
    const users = await User.find({ isActive: true }).select('name avatar role lastLogin');
    res.json({ success: true, data: users });
  } catch (err) {
    next(err);
  }
});

// @route   GET /api/users/:id
// @desc    Пользователь по ID
// @access  Private
router.get('/:id', auth, async (req, res, next) => {
  try {
    const user = await User.findById(req.params.id).select('-password');
    if (!user) {
      return res.status(404).json({ success: false, message: 'Пользователь не найден' });
    }
    res.json({ success: true, data: user });
  } catch (err) {
    next(err);
  }
});

// @route   POST /api/users
// @desc    Создать нового пользователя (только Admin)
// @access  Admin
router.post('/', auth, authorize('admin'),
  validate([
    body('name').trim().notEmpty().withMessage('Имя обязательно'),
    body('email').isEmail().withMessage('Неверный email').normalizeEmail(),
    body('password').isLength({ min: 6 }).withMessage('Пароль минимум 6 символов'),
    body('role').optional().isIn(['admin', 'coordinator', 'manager', 'engineer', 'accountant'])
      .withMessage('Неверная роль')
  ]),
  async (req, res, next) => {
    try {
      const { name, email, password, role, phone, department } = req.body;

      const existingUser = await User.findOne({ email });
      if (existingUser) {
        return res.status(400).json({ success: false, message: 'Email уже занят' });
      }

      const user = await User.create({
        name,
        email,
        password,
        role: role || 'manager',
        phone: phone || '',
        department: department || ''
      });

      res.status(201).json({ success: true, data: user.toJSON(), message: 'Пользователь создан' });
    } catch (err) {
      next(err);
    }
  }
);

// @route   PUT /api/users/:id
// @desc    Обновить пользователя
// @access  Admin
router.put('/:id', auth, authorize('admin'), async (req, res, next) => {
  try {
    // Whitelist — admin может менять только эти поля
    const updates = {
      ...(req.body.name       !== undefined && { name: String(req.body.name).trim().slice(0,100) }),
      ...(req.body.email      !== undefined && { email: String(req.body.email).toLowerCase().trim() }),
      ...(req.body.role       !== undefined && ['admin','coordinator','manager','engineer','accountant'].includes(req.body.role) && { role: req.body.role }),
      ...(req.body.phone      !== undefined && { phone: String(req.body.phone).slice(0,20) }),
      ...(req.body.department !== undefined && { department: String(req.body.department).slice(0,100) }),
      ...(req.body.avatar     !== undefined && { avatar: String(req.body.avatar).slice(0,500) }),
      ...(req.body.isActive   !== undefined && { isActive: Boolean(req.body.isActive) }),
    };

    if (req.body.password) {
      if (String(req.body.password).length < 6) {
        return res.status(400).json({ success: false, message: 'Пароль минимум 6 символов' });
      }
      const user = await User.findById(req.params.id);
      if (!user) return res.status(404).json({ success: false, message: 'Не найден' });
      user.set(updates);
      user.password = req.body.password; // pre-save hook захеширует
      await user.save();
      return res.json({ success: true, data: user.toJSON() });
    }

    const user = await User.findByIdAndUpdate(req.params.id, updates, { new: true, runValidators: true }).select('-password');
    if (!user) return res.status(404).json({ success: false, message: 'Не найден' });
    res.json({ success: true, data: user });
  } catch (err) {
    next(err);
  }
});

// @route   PATCH /api/users/:id/activate
// @desc    Активировать/деактивировать пользователя
// @access  Admin
router.patch('/:id/activate', auth, authorize('admin'), async (req, res, next) => {
  try {
    if (req.params.id === req.user._id.toString()) {
      return res.status(400).json({ success: false, message: 'Нельзя изменить свой статус' });
    }
    const { isActive } = req.body;
    const user = await User.findByIdAndUpdate(req.params.id, { isActive }, { new: true }).select('-password');
    if (!user) return res.status(404).json({ success: false, message: 'Не найден' });
    res.json({ success: true, data: user, message: isActive ? 'Пользователь активирован' : 'Пользователь деактивирован' });
  } catch (err) { next(err); }
});

// @route   DELETE /api/users/:id
// @desc    Полное удаление пользователя
// @access  Admin
router.delete('/:id', auth, authorize('admin'), async (req, res, next) => {
  try {
    if (req.params.id === req.user._id.toString()) {
      return res.status(400).json({ success: false, message: 'Нельзя удалить себя' });
    }
    await User.findByIdAndDelete(req.params.id);
    res.json({ success: true, message: 'Пользователь удалён' });
  } catch (err) { next(err); }
});

module.exports = router;
