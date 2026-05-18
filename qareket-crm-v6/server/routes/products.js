const express = require('express');
const { body } = require('express-validator');
const Product = require('../models/Product');
const validate = require('../middleware/validate');
const { auth } = require('../middleware/auth');
const router = express.Router();

// @route   GET /api/products
// @desc    Список товаров
// @access  Private
router.get('/', auth, async (req, res, next) => {
  try {
    const { search, category, inStock, page = 1, limit = 50 } = req.query;

    const filter = { isActive: true };
    if (category) filter.category = category;
    if (inStock === 'true') filter.stock = { $gt: 0 };
    if (search) {
      filter.$or = [
        { name: { $regex: search, $options: 'i' } },
        { sku: { $regex: search, $options: 'i' } }
      ];
    }

    const skip = (parseInt(page) - 1) * parseInt(limit);

    const [products, total] = await Promise.all([
      Product.find(filter).sort({ category: 1, name: 1 }).skip(skip).limit(parseInt(limit)),
      Product.countDocuments(filter)
    ]);

    // Статистика по категориям
    const categories = await Product.aggregate([
      { $match: { isActive: true } },
      { $group: { _id: '$category', count: { $sum: 1 } } }
    ]);

    res.json({
      success: true,
      data: products,
      categories: categories.reduce((acc, c) => ({ ...acc, [c._id]: c.count }), {}),
      pagination: { page: parseInt(page), limit: parseInt(limit), total }
    });
  } catch (err) {
    next(err);
  }
});

// @route   GET /api/products/:id
// @desc    Товар по ID
// @access  Private
router.get('/:id', auth, async (req, res, next) => {
  try {
    const product = await Product.findById(req.params.id);
    if (!product) {
      return res.status(404).json({ success: false, message: 'Товар не найден' });
    }
    res.json({ success: true, data: product });
  } catch (err) {
    next(err);
  }
});

// @route   POST /api/products
// @desc    Создать товар
// @access  Admin, Coordinator
router.post('/', auth, async (req, res, next) => {
  try {
    const product = await Product.create(req.body);
    res.status(201).json({ success: true, data: product });
  } catch (err) {
    next(err);
  }
});

// @route   PUT /api/products/:id
// @desc    Обновить товар
// @access  Private
router.put('/:id', auth, async (req, res, next) => {
  try {
    const product = await Product.findByIdAndUpdate(req.params.id, req.body, { new: true });
    res.json({ success: true, data: product });
  } catch (err) {
    next(err);
  }
});

// @route   POST /api/products/sync-woocommerce
// @desc    Синхронизация с WooCommerce
// @access  Admin
router.post('/sync-woocommerce', auth, async (req, res, next) => {
  try {
    const wooService = require('../services/wooService');
    const result = await wooService.syncProducts();

    res.json({
      success: true,
      message: 'Синхронизация завершена',
      ...result
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
