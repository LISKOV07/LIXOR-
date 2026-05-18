const express = require('express');
const Task = require('../models/Task');
const { auth } = require('../middleware/auth');
const wsManager = require('../websocket/socket');
const router = express.Router();

const POPULATE_TASK = [
  { path: 'assignee', select: 'name avatar' },
  { path: 'assignees', select: 'name avatar role' },
  { path: 'creator', select: 'name avatar' },
  { path: 'lead', select: 'leadId title' },
  { path: 'client', select: 'name' },
  { path: 'comments.author', select: 'name avatar' }
];

// GET /api/tasks
router.get('/', auth, async (req, res, next) => {
  try {
    const { status, assignee, overdue, page = 1, limit = 100 } = req.query;
    const safeLimit = Math.min(Math.max(parseInt(limit) || 100, 1), 200);
    const safePage  = Math.max(parseInt(page) || 1, 1);
    const filter = {};
    if (status) filter.status = status;
    if (assignee) {
      filter.$or = [{ assignee }, { assignees: assignee }];
    }
    if (overdue === 'true') {
      filter.dueDate = { $lt: new Date() };
      filter.status = { $nin: ['done', 'cancelled'] };
    }
    const skip = (parseInt(page) - 1) * parseInt(limit);
    const [tasks, total] = await Promise.all([
      Task.find(filter).populate(POPULATE_TASK).sort({ dueDate: 1, createdAt: -1 }).skip(skip).limit(parseInt(limit)),
      Task.countDocuments(filter)
    ]);
    res.json({ success: true, data: tasks, pagination: { page: parseInt(page), limit: parseInt(limit), total } });
  } catch (err) { next(err); }
});

// GET /api/tasks/:id
router.get('/:id', auth, async (req, res, next) => {
  try {
    const task = await Task.findById(req.params.id).populate(POPULATE_TASK);
    if (!task) return res.status(404).json({ success: false, message: 'Задача не найдена' });
    res.json({ success: true, data: task });
  } catch (err) { next(err); }
});

// POST /api/tasks
router.post('/', auth, async (req, res, next) => {
  try {
    const body = {
      title:       req.body.title,
      description: req.body.description,
      status:      req.body.status || 'todo',
      priority:    req.body.priority || 'medium',
      dueDate:     req.body.dueDate,
      assignees:   Array.isArray(req.body.assignees) ? req.body.assignees.slice(0,20) : [],
      lead:        req.body.lead,
      client:      req.body.client,
      tags:        Array.isArray(req.body.tags) ? req.body.tags.slice(0,10) : [],
      creator:     req.user._id
    };
    // assignees: если передан assignee и нет assignees, синхронизируем
    if (body.assignee && (!body.assignees || body.assignees.length === 0)) {
      body.assignees = [body.assignee];
    }
    if (body.assignees && body.assignees.length > 0 && !body.assignee) {
      body.assignee = body.assignees[0];
    }

    const task = await Task.create(body);
    await task.populate(POPULATE_TASK);

    // Уведомления всем исполнителям
    const notifyIds = (task.assignees || []).map(u => u._id?.toString() || u.toString());
    console.log('[TASKS] Создана задача:', task.title, '| assignees:', notifyIds, '| creator:', req.user._id.toString());
    notifyIds.forEach(uid => {
      if (uid && uid !== req.user._id.toString()) {
        console.log('[TASKS] Отправляю уведомление юзеру:', uid);
        wsManager.sendToUser(uid, 'notification', {
          type: 'task', title: '✅ Вам назначена задача', body: task.title, color: '#f59e0b', icon: 'check-square'
        });
      }
    });

    res.status(201).json({ success: true, data: task });
  } catch (err) { next(err); }
});

// PUT /api/tasks/:id
router.put('/:id', auth, async (req, res, next) => {
  try {
    const update = {
      ...(req.body.title       !== undefined && { title: req.body.title }),
      ...(req.body.description !== undefined && { description: req.body.description }),
      ...(req.body.status      !== undefined && { status: req.body.status }),
      ...(req.body.priority    !== undefined && { priority: req.body.priority }),
      ...(req.body.dueDate     !== undefined && { dueDate: req.body.dueDate }),
      ...(req.body.assignees   !== undefined && { assignees: Array.isArray(req.body.assignees) ? req.body.assignees.slice(0,20) : [] }),
      ...(req.body.tags        !== undefined && { tags: Array.isArray(req.body.tags) ? req.body.tags.slice(0,10) : [] }),
    };
    if (update.status === 'done') update.completedAt = new Date();

    // Синхронизировать assignee и assignees
    if (update.assignees && update.assignees.length > 0) update.assignee = update.assignees[0];

    const oldTask = await Task.findById(req.params.id).populate('assignees creator');
    const task = await Task.findByIdAndUpdate(req.params.id, update, { new: true }).populate(POPULATE_TASK);

    // Новые исполнители = те кто появился
    const oldIds = new Set((oldTask?.assignees || []).map(u => u._id?.toString() || u.toString()));
    const newIds = (task.assignees || []).map(u => u._id?.toString() || u.toString());
    newIds.forEach(uid => {
      if (!oldIds.has(uid) && uid !== req.user._id.toString()) {
        wsManager.sendToUser(uid, 'notification', {
          type: 'task', title: '✅ Вам назначена задача', body: task.title, color: '#f59e0b'
        });
      }
    });

    // Уведомление создателю при завершении
    if (req.body.status === 'done' && oldTask?.creator) {
      const creatorId = oldTask.creator._id?.toString() || oldTask.creator.toString();
      if (creatorId !== req.user._id.toString()) {
        wsManager.sendToUser(creatorId, 'notification', {
          type: 'task', title: '✔️ Задача выполнена', body: task.title, color: '#22c55e'
        });
      }
    }

    res.json({ success: true, data: task });
  } catch (err) { next(err); }
});

// POST /api/tasks/:id/comment  — добавить комментарий
router.post('/:id/comment', auth, async (req, res, next) => {
  try {
    const { text } = req.body;
    if (!text?.trim()) return res.status(400).json({ success: false, message: 'Пустой комментарий' });

    const task = await Task.findByIdAndUpdate(
      req.params.id,
      { $push: { comments: { author: req.user._id, text: text.trim() } } },
      { new: true }
    ).populate(POPULATE_TASK);

    if (!task) return res.status(404).json({ success: false, message: 'Задача не найдена' });

    // Уведомить всех участников задачи кроме автора коммента
    const notify = new Set([
      ...(task.assignees || []).map(u => u._id?.toString() || u.toString()),
      task.creator?._id?.toString() || task.creator?.toString()
    ]);
    notify.delete(req.user._id.toString());
    notify.forEach(uid => {
      if (uid) wsManager.sendToUser(uid, 'notification', {
        type: 'task_comment', title: '💬 Новый комментарий к задаче', body: `${req.user.name}: ${text.substring(0, 60)}`, color: '#60a5fa'
      });
    });

    res.json({ success: true, data: task });
  } catch (err) { next(err); }
});

// DELETE /api/tasks/:id
router.delete('/:id', auth, async (req, res, next) => {
  try {
    await Task.findByIdAndDelete(req.params.id);
    res.json({ success: true, message: 'Задача удалена' });
  } catch (err) { next(err); }
});

module.exports = router;
