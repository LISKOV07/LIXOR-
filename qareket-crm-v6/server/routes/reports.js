const express = require('express');
const mongoose = require('mongoose');
const Lead = require('../models/Lead');
const Task = require('../models/Task');
const User = require('../models/User');
const { auth, authorize } = require('../middleware/auth');
const { generateReportHtml } = require('../services/reportPdf');
const router = express.Router();

// @route   GET /api/reports/users
// @desc    Отчёт по пользователям — заявки, задачи, конверсия
// @access  Admin, Coordinator
router.get('/users', auth, authorize('admin', 'coordinator'), async (req, res, next) => {
  try {
    const { from, to } = req.query;
    const dateFilter = {};

    // Валидация дат — защита от NaN и некорректных значений
    if (from) {
      const d = new Date(from);
      if (isNaN(d.getTime())) return res.status(400).json({ success: false, message: 'Неверная дата from' });
      dateFilter.$gte = d;
    }
    if (to) {
      const d = new Date(to);
      if (isNaN(d.getTime())) return res.status(400).json({ success: false, message: 'Неверная дата to' });
      dateFilter.$lte = new Date(d.setHours(23, 59, 59));
    }

    const users = await User.find({ isActive: true }).select('name email role avatar department');

    const stats = await Promise.all(users.map(async (u) => {
      const leadFilter = { assignee: u._id, isDeleted: { $ne: true } };
      if (from || to) leadFilter.createdAt = dateFilter;

      const taskFilter = { $or: [{ assignee: u._id }, { assignees: u._id }] };
      if (from || to) taskFilter.createdAt = dateFilter;

      const [
        totalLeads,
        leadsInWork,
        leadsWon,
        leadsLost,
        totalTasks,
        tasksDone
      ] = await Promise.all([
        Lead.countDocuments(leadFilter),
        Lead.countDocuments({ ...leadFilter, status: 'В работе' }),
        Lead.countDocuments({ ...leadFilter, status: 'Завершена' }),
        Lead.countDocuments({ ...leadFilter, status: 'Отклонена' }),
        Task.countDocuments(taskFilter),
        Task.countDocuments({ ...taskFilter, status: 'done' })
      ]);

      // Сумма выигранных заявок
      const wonLeads = await Lead.find({ ...leadFilter, status: 'Завершена' }).select('sum');
      const totalRevenue = wonLeads.reduce((acc, l) => acc + (l.sum || 0), 0);

      const conversionRate = totalLeads > 0 ? Math.round((leadsWon / totalLeads) * 100) : 0;
      const taskCompletionRate = totalTasks > 0 ? Math.round((tasksDone / totalTasks) * 100) : 0;

      return {
        user: { _id: u._id, name: u.name, email: u.email, role: u.role, avatar: u.avatar, department: u.department },
        leads: { total: totalLeads, inWork: leadsInWork, won: leadsWon, lost: leadsLost },
        tasks: { total: totalTasks, done: tasksDone },
        revenue: totalRevenue,
        conversionRate,
        taskCompletionRate
      };
    }));

    // Сортируем по заявкам
    stats.sort((a, b) => b.leads.total - a.leads.total);

    res.json({ success: true, data: stats });
  } catch (err) { next(err); }
});

// @route   GET /api/reports/leads
// @desc    Отчёт по заявкам — воронка, источники, динамика
// @access  Admin, Coordinator
router.get('/leads', auth, authorize('admin', 'coordinator'), async (req, res, next) => {
  try {
    const { from, to } = req.query;
    const dateFilter = {};
    if (from) dateFilter.$gte = new Date(from);
    if (to) dateFilter.$lte = new Date(new Date(to).setHours(23, 59, 59));

    const baseFilter = { isDeleted: { $ne: true } };
    if (from || to) baseFilter.createdAt = dateFilter;

    const [byStatus, bySource, recentDynamic] = await Promise.all([
      Lead.aggregate([
        { $match: baseFilter },
        { $group: { _id: '$status', count: { $sum: 1 }, revenue: { $sum: '$sum' } } }
      ]),
      Lead.aggregate([
        { $match: baseFilter },
        { $group: { _id: '$source', count: { $sum: 1 } } },
        { $sort: { count: -1 } }
      ]),
      // Динамика по дням (последние 30)
      Lead.aggregate([
        { $match: { ...baseFilter, createdAt: { $gte: new Date(Date.now() - 30 * 86400000) } } },
        { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } }, count: { $sum: 1 } } },
        { $sort: { _id: 1 } }
      ])
    ]);

    res.json({ success: true, data: { byStatus, bySource, recentDynamic } });
  } catch (err) { next(err); }
});

// @route   GET /api/reports/summary
// @desc    Сводный отчёт для дашборда
// @access  Admin, Coordinator
router.get('/summary', auth, authorize('admin', 'coordinator'), async (req, res, next) => {
  try {
    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const startOfLastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const endOfLastMonth = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59);

    const [thisMonth, lastMonth, overdueTasks, topManagers] = await Promise.all([
      Lead.aggregate([
        { $match: { isDeleted: { $ne: true }, createdAt: { $gte: startOfMonth } } },
        { $group: { _id: null, count: { $sum: 1 }, won: { $sum: { $cond: [{ $eq: ['$status', 'Завершена'] }, 1, 0] } }, revenue: { $sum: '$sum' } } }
      ]),
      Lead.aggregate([
        { $match: { isDeleted: { $ne: true }, createdAt: { $gte: startOfLastMonth, $lte: endOfLastMonth } } },
        { $group: { _id: null, count: { $sum: 1 }, won: { $sum: { $cond: [{ $eq: ['$status', 'Завершена'] }, 1, 0] } }, revenue: { $sum: '$sum' } } }
      ]),
      Task.countDocuments({ status: { $nin: ['done', 'cancelled'] }, dueDate: { $lt: now } }),
      Lead.aggregate([
        { $match: { isDeleted: { $ne: true }, assignee: { $ne: null } } },
        { $group: { _id: '$assignee', count: { $sum: 1 }, won: { $sum: { $cond: [{ $eq: ['$status', 'Завершена'] }, 1, 0] } } } },
        { $sort: { count: -1 } },
        { $limit: 5 },
        { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'user' } },
        { $unwind: '$user' },
        { $project: { name: '$user.name', avatar: '$user.avatar', count: 1, won: 1 } }
      ])
    ]);

    res.json({
      success: true,
      data: {
        thisMonth: thisMonth[0] || { count: 0, won: 0, revenue: 0 },
        lastMonth: lastMonth[0] || { count: 0, won: 0, revenue: 0 },
        overdueTasks,
        topManagers
      }
    });
  } catch (err) { next(err); }
});


// GET /api/reports/proposals — отчёт по КП для admin
router.get('/proposals', auth, authorize('admin', 'coordinator'), async (req, res, next) => {
  try {
    const Proposal = require('../models/Proposal');
    const { from, to } = req.query;
    const dateFilter = {};
    if (from) { const d = new Date(from); if (!isNaN(d)) dateFilter.$gte = d; }
    if (to)   { const d = new Date(to);   if (!isNaN(d)) dateFilter.$lte = new Date(d.setHours(23,59,59)); }

    const baseMatch = {};
    if (from || to) baseMatch.createdAt = dateFilter;

    const users = await User.find({ isActive: true }).select('name avatar role department');

    // Статистика по каждому менеджеру
    const managerStats = await Promise.all(users.map(async (u) => {
      const filter = { manager: u._id, ...baseMatch };
      const proposals = await Proposal.find(filter)
        .populate('client', 'name bin')
        .select('proposalId title total currency status client clientName createdAt sentAt');

      const totalAmount = proposals.reduce((s, p) => s + (p.total || 0), 0);
      const wonAmount   = proposals.filter(p => p.status === 'Принято').reduce((s, p) => s + (p.total || 0), 0);

      // Уникальные клиенты
      const uniqueClients = [...new Set(
        proposals.map(p => p.client?.name || p.clientName || '').filter(Boolean)
      )];

      return {
        manager: { _id: u._id, name: u.name, avatar: u.avatar, role: u.role, department: u.department },
        proposals: {
          total: proposals.length,
          sent: proposals.filter(p => p.status !== 'Черновик').length,
          won:  proposals.filter(p => p.status === 'Принято').length,
          lost: proposals.filter(p => p.status === 'Отклонено').length,
          draft: proposals.filter(p => p.status === 'Черновик').length
        },
        amounts: { total: totalAmount, won: wonAmount },
        clients: uniqueClients,
        items: proposals.map(p => ({
          proposalId: p.proposalId, title: p.title,
          total: p.total, currency: p.currency,
          status: p.status,
          client: p.client?.name || p.clientName || '—',
          createdAt: p.createdAt
        }))
      };
    }));

    // Убираем менеджеров без КП если не нужны
    const filtered = managerStats.filter(m => m.proposals.total > 0);
    filtered.sort((a, b) => b.amounts.won - a.amounts.won);

    // Лучший менеджер
    const bestManager = filtered[0] || null;

    // Общая статистика
    const totals = filtered.reduce((acc, m) => ({
      proposals: acc.proposals + m.proposals.total,
      sent:      acc.sent     + m.proposals.sent,
      won:       acc.won      + m.proposals.won,
      amount:    acc.amount   + m.amounts.total,
      wonAmount: acc.wonAmount+ m.amounts.won
    }), { proposals: 0, sent: 0, won: 0, amount: 0, wonAmount: 0 });

    res.json({ success: true, data: { managers: filtered, bestManager, totals } });
  } catch (err) { next(err); }
});

// GET /api/reports/proposals/pdf
router.get('/proposals/pdf', auth, authorize('admin', 'coordinator'), async (req, res, next) => {
  try {
    const Proposal = require('../models/Proposal');
    const { from, to } = req.query;
    const dateFilter = {};
    if (from) { const d = new Date(from); if (!isNaN(d)) dateFilter.$gte = d; }
    if (to)   { const d = new Date(to);   if (!isNaN(d)) dateFilter.$lte = new Date(d.setHours(23,59,59)); }

    const baseMatch = {};
    if (from || to) baseMatch.createdAt = dateFilter;

    const users = await User.find({ isActive: true }).select('name avatar role department');
    const managerStats = await Promise.all(users.map(async (u) => {
      const filter = { manager: u._id, ...baseMatch };
      const proposals = await Proposal.find(filter)
        .populate('client','name bin')
        .select('proposalId title total currency status client clientName createdAt');
      const totalAmount = proposals.reduce((s,p) => s + (p.total||0), 0);
      const wonAmount   = proposals.filter(p => p.status==='Принято').reduce((s,p) => s + (p.total||0), 0);
      const uniqueClients = [...new Set(proposals.map(p => p.client?.name || p.clientName || '').filter(Boolean))];
      return {
        manager: { _id: u._id, name: u.name, avatar: u.avatar, role: u.role, department: u.department },
        proposals: {
          total: proposals.length, sent: proposals.filter(p=>p.status!=='Черновик').length,
          won: proposals.filter(p=>p.status==='Принято').length,
          lost: proposals.filter(p=>p.status==='Отклонено').length,
          draft: proposals.filter(p=>p.status==='Черновик').length
        },
        amounts: { total: totalAmount, won: wonAmount },
        clients: uniqueClients,
        items: proposals.map(p => ({
          proposalId: p.proposalId, title: p.title, total: p.total,
          currency: p.currency, status: p.status,
          client: p.client?.name || p.clientName || '—', createdAt: p.createdAt
        }))
      };
    }));

    const filtered = managerStats.filter(m => m.proposals.total > 0);
    filtered.sort((a,b) => b.amounts.won - a.amounts.won);
    const bestManager = filtered[0] || null;
    const totals = filtered.reduce((acc,m) => ({
      proposals: acc.proposals + m.proposals.total, sent: acc.sent + m.proposals.sent,
      won: acc.won + m.proposals.won, amount: acc.amount + m.amounts.total,
      wonAmount: acc.wonAmount + m.amounts.won
    }), { proposals:0, sent:0, won:0, amount:0, wonAmount:0 });

    const result = await generateReportHtml(
      { managers: filtered, bestManager, totals, generatedBy: req.user.name },
      { from, to }
    );
    res.json({ success: true, ...result });
  } catch(err) { next(err); }
});

module.exports = router;
