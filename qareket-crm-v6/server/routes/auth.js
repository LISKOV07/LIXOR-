const express = require('express');
const jwt = require('jsonwebtoken');
const { body } = require('express-validator');
const User = require('../models/User');
const validate = require('../middleware/validate');
const { auth, authorize } = require('../middleware/auth');
const logger = require('../utils/logger');
const router = express.Router();

// Генерация JWT
const generateToken = (id) => {
  return jwt.sign({ id }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRE || '7d' });
};

// @route   POST /api/auth/register
// @desc    Регистрация нового пользователя
// @access  Public
// @route   POST /api/auth/register
// @desc    Создание нового пользователя — ТОЛЬКО для admin
// @access  Private (admin only)
router.post('/register',
  auth,
  authorize('admin'),
  validate([
    body('name').trim().notEmpty().withMessage('Имя обязательно').isLength({ max: 100 }),
    body('email').isEmail().withMessage('Неверный email').normalizeEmail(),
    body('password').isLength({ min: 6, max: 128 }).withMessage('Пароль 6–128 символов'),
    body('role').optional().isIn(['admin', 'coordinator', 'manager', 'engineer', 'accountant'])
      .withMessage('Неверная роль')
  ]),
  async (req, res, next) => {
    try {
      const { name, email, password, role, department, phone } = req.body;

      const existingUser = await User.findOne({ email });
      if (existingUser) {
        return res.status(409).json({ success: false, message: 'Пользователь с таким email уже существует' });
      }

      // Только admin может создать другого admin
      const assignedRole = role || 'manager';
      if (assignedRole === 'admin' && req.user.role !== 'admin') {
        return res.status(403).json({ success: false, message: 'Создать admin может только admin' });
      }

      const user = await User.create({
        name:       String(name).trim().slice(0, 100),
        email,
        password,
        role:       assignedRole,
        department: department ? String(department).slice(0, 100) : '',
        phone:      phone      ? String(phone).slice(0, 20) : ''
      });

      logger.info(`Новый пользователь создан: ${email} (роль: ${assignedRole}, создал: ${req.user.email})`);

      res.status(201).json({ success: true, user: user.toJSON() });
    } catch (err) {
      next(err);
    }
  }
);

// @route   POST /api/auth/login
// @desc    Авторизация
// @access  Public
router.post('/login',
  validate([
    body('email').isEmail().withMessage('Введите корректный email'),
    body('password').notEmpty().withMessage('Введите пароль')
  ]),
  async (req, res, next) => {
    try {
      const { email, password } = req.body;

      const user = await User.findOne({ email }).select('+password');
      if (!user) {
        return res.status(401).json({ success: false, message: 'Неверный email или пароль' });
      }

      const isMatch = await user.comparePassword(password);
      if (!isMatch) {
        return res.status(401).json({ success: false, message: 'Неверный email или пароль' });
      }

      // Обновляем lastLogin через updateOne — не триггерим pre-save hook на password
      await User.updateOne({ _id: user._id }, { lastLogin: new Date() });

      const token = generateToken(user._id);

      logger.info(`Пользователь вошёл: ${email}`);

      res.json({
        success: true,
        token,
        user: user.toJSON()
      });
    } catch (err) {
      next(err);
    }
  }
);

// @route   GET /api/auth/me
// @desc    Получить текущего пользователя
// @access  Private
router.get('/me', auth, async (req, res) => {
  res.json({ success: true, user: req.user });
});

// @route   PUT /api/auth/me
// @desc    Обновить профиль
// @access  Private
router.put('/me', auth, async (req, res, next) => {
  try {
    // Whitelist — пользователь может менять только свои личные данные
    const updates = {
      ...(req.body.name     !== undefined && { name: String(req.body.name).trim().slice(0,100) }),
      ...(req.body.phone    !== undefined && { phone: String(req.body.phone).slice(0,20) }),
      ...(req.body.avatar   !== undefined && { avatar: String(req.body.avatar).slice(0,500) }),
      ...(req.body.settings !== undefined && { settings: req.body.settings }),
      // НЕ принимаем: role, isActive, permissions — только админ через /api/users/:id
    };

    const user = await User.findByIdAndUpdate(req.user._id, updates, { new: true, runValidators: true }).select('-password');
    res.json({ success: true, user });
  } catch (err) {
    next(err);
  }
});

// @route   POST /api/auth/change-password
// @desc    Сменить пароль
// @access  Private
router.post('/change-password', auth,
  validate([
    body('currentPassword').notEmpty(),
    body('newPassword').isLength({ min: 6 })
  ]),
  async (req, res, next) => {
    try {
      const { currentPassword, newPassword } = req.body;
      const user = await User.findById(req.user._id).select('+password');

      const isMatch = await user.comparePassword(currentPassword);
      if (!isMatch) {
        return res.status(400).json({ success: false, message: 'Текущий пароль неверный' });
      }

      user.password = newPassword;
      await user.save();

      res.json({ success: true, message: 'Пароль успешно изменён' });
    } catch (err) {
      next(err);
    }
  }
);

// @route   POST /api/auth/avatar
// @desc    Загрузка аватарки текущего пользователя
// @access  Private
const multer = require('multer');
const path = require('path');
const fs = require('fs');

// Аватарки — сохраняем напрямую на диск, без нативных зависимостей
const avatarStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    const dir = path.join(__dirname, '../../uploads/avatars');
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    const ext = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif' }[file.mimetype] || '.jpg';
    cb(null, `avatar_${req.user._id}_${Date.now()}${ext}`);
  }
});

const avatarUpload = multer({
  storage: avatarStorage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    if (allowed.includes(file.mimetype)) return cb(null, true);
    cb(new Error('Только изображения: JPEG, PNG, WebP, GIF'));
  }
});

router.post('/avatar', auth, avatarUpload.single('avatar'), async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'Файл не загружен' });
    }

    // Удаляем старую аватарку если была локальной
    const oldAvatar = req.user.avatar;
    if (oldAvatar && oldAvatar.startsWith('/uploads/avatars/')) {
      const oldPath = path.join(__dirname, '../../', oldAvatar);
      try { if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath); } catch(e) {}
    }

    const avatarUrl = `/uploads/avatars/${req.file.filename}`;
    await User.findByIdAndUpdate(req.user._id, { avatar: avatarUrl });

    res.json({ success: true, avatar: avatarUrl, message: 'Аватарка обновлена' });
  } catch (err) { next(err); }
});

module.exports = router;
