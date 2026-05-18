const express = require('express');
const Activity = require('../models/Activity');
const { auth } = require('../middleware/auth');
const router = express.Router();

// @route   GET /api/activities
// @desc    Лента активности
// @access  Private
router.get('/', auth, async (req, res, next) => {
  try {
    const { limit = 50 } = req.query;

    const activities = await Activity.find()
      .populate('user', 'name avatar')
      .sort({ createdAt: -1 })
      .limit(parseInt(limit));

    res.json({ success: true, data: activities });
  } catch (err) {
    next(err);
  }
});

// @route   GET /api/activities/dashboard
// @desc    Активность для дашборда
// @access  Private
router.get('/dashboard', auth, async (req, res, next) => {
  try {
    const activities = await Activity.find()
      .populate('user', 'name avatar')
      .sort({ createdAt: -1 })
      .limit(10);

    res.json({ success: true, data: activities });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
