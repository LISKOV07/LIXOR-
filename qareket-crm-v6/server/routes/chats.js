const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const Chat = require('../models/Chat');
const Message = require('../models/Message');
const User = require('../models/User');
const { auth } = require('../middleware/auth');
const wsManager = require('../websocket/socket');
const router = express.Router();

// Multer для файлов чата
const ALLOWED_MIME_TYPES = [
  'image/jpeg','image/png','image/gif','image/webp','image/svg+xml',
  'application/pdf',
  'application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/plain','text/csv',
  'application/zip','application/x-rar-compressed',
  'video/mp4','audio/mpeg','audio/wav'
];

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const dir = path.join(__dirname, '../../uploads/chat');
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    // Безопасное имя файла — только расширение из mimetype, не из originalname
    const ext = path.extname(file.originalname).replace(/[^a-zA-Z0-9.]/g, '').slice(0, 10);
    cb(null, `chat_${Date.now()}_${Math.random().toString(36).slice(2)}${ext}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 20 * 1024 * 1024, files: 10 },
  fileFilter: (req, file, cb) => {
    if (ALLOWED_MIME_TYPES.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error(`Тип файла не разрешён: ${file.mimetype}`), false);
    }
  }
});

const POPULATE_CHAT = [
  { path: 'members', select: 'name avatar role' },
  { path: 'admins', select: 'name avatar role' },
  { path: 'lastMessage.sender', select: 'name avatar' }
];

const POPULATE_MSG = [
  { path: 'sender', select: 'name avatar role' },
  { path: 'replyTo', populate: { path: 'sender', select: 'name avatar' } }
];

// GET /api/chats — список чатов текущего юзера
router.get('/', auth, async (req, res, next) => {
  try {
    const chats = await Chat.find({ members: req.user._id })
      .populate(POPULATE_CHAT)
      .sort({ 'lastMessage.at': -1, updatedAt: -1 });

    // Добавляем unread count
    const result = await Promise.all(chats.map(async chat => {
      const unread = await Message.countDocuments({
        chat: chat._id,
        sender: { $ne: req.user._id },
        readBy: { $nin: [req.user._id] },
        isDeleted: false
      });
      const obj = chat.toObject();
      obj.unread = unread;
      return obj;
    }));

    res.json({ success: true, data: result });
  } catch (err) { next(err); }
});

// POST /api/chats/direct — создать или найти личный чат
router.post('/direct', auth, async (req, res, next) => {
  try {
    const { userId } = req.body;
    if (!userId) return res.status(400).json({ success: false, message: 'userId обязателен' });

    const me = req.user._id;
    // Ищем существующий direct чат между этими двумя
    let chat = await Chat.findOne({
      type: 'direct',
      members: { $all: [me, userId], $size: 2 }
    }).populate(POPULATE_CHAT);

    if (!chat) {
      chat = await Chat.create({ type: 'direct', members: [me, userId], createdBy: me });
      await chat.populate(POPULATE_CHAT);
    }

    const unread = await Message.countDocuments({
      chat: chat._id, sender: { $ne: me }, readBy: { $nin: [me] }, isDeleted: false
    });
    const obj = chat.toObject(); obj.unread = unread;
    res.json({ success: true, data: obj });
  } catch (err) { next(err); }
});

// POST /api/chats/group — создать групповой чат
router.post('/group', auth, async (req, res, next) => {
  try {
    const { name, memberIds } = req.body;
    if (!name || !memberIds?.length) return res.status(400).json({ success: false, message: 'name и memberIds обязательны' });

    const members = [...new Set([req.user._id.toString(), ...memberIds])];
    const chat = await Chat.create({
      type: 'group', name, members,
      admins: [req.user._id], createdBy: req.user._id
    });
    await chat.populate(POPULATE_CHAT);

    // Уведомляем всех участников
    members.forEach(uid => {
      if (uid !== req.user._id.toString()) {
        wsManager.sendToUser(uid, 'chat:new-group', {
          chat: chat.toObject(),
          from: req.user.name
        });
      }
    });

    res.status(201).json({ success: true, data: chat });
  } catch (err) { next(err); }
});

// PUT /api/chats/:id — обновить группу (название, участники)
router.put('/:id', auth, async (req, res, next) => {
  try {
    const chat = await Chat.findById(req.params.id);
    if (!chat) return res.status(404).json({ success: false, message: 'Чат не найден' });
    if (chat.type !== 'group') return res.status(400).json({ success: false, message: 'Только групповые чаты можно редактировать' });
    if (!chat.admins.map(a => a.toString()).includes(req.user._id.toString())) {
      return res.status(403).json({ success: false, message: 'Только администратор группы' });
    }
    const { name, memberIds } = req.body;
    if (name) chat.name = name;
    if (memberIds) chat.members = [...new Set([req.user._id.toString(), ...memberIds])];
    await chat.save();
    await chat.populate(POPULATE_CHAT);
    res.json({ success: true, data: chat });
  } catch (err) { next(err); }
});

// GET /api/chats/:id/messages — получить сообщения
router.get('/:id/messages', auth, async (req, res, next) => {
  try {
    const chat = await Chat.findOne({ _id: req.params.id, members: req.user._id });
    if (!chat) return res.status(403).json({ success: false, message: 'Нет доступа' });

    const limit = parseInt(req.query.limit) || 50;
    const before = req.query.before; // для пагинации

    const filter = { chat: req.params.id, isDeleted: false };
    if (before) filter.createdAt = { $lt: new Date(before) };

    const messages = await Message.find(filter)
      .populate(POPULATE_MSG)
      .sort({ createdAt: -1 })
      .limit(limit);

    // Помечаем как прочитанные
    await Message.updateMany(
      { chat: req.params.id, sender: { $ne: req.user._id }, readBy: { $nin: [req.user._id] } },
      { $addToSet: { readBy: req.user._id } }
    );

    res.json({ success: true, data: messages.reverse() });
  } catch (err) { next(err); }
});

// POST /api/chats/:id/messages — отправить сообщение
router.post('/:id/messages', auth, upload.array('files', 10), async (req, res, next) => {
  try {
    const chat = await Chat.findOne({ _id: req.params.id, members: req.user._id });
    if (!chat) return res.status(403).json({ success: false, message: 'Нет доступа' });

    const { text, replyTo } = req.body;
    if (!text?.trim() && !req.files?.length) {
      return res.status(400).json({ success: false, message: 'Пустое сообщение' });
    }
    // Ограничение длины сообщения
    if (text && text.length > 10000) {
      return res.status(400).json({ success: false, message: 'Сообщение слишком длинное (макс 10000 символов)' });
    }

    const attachments = (req.files || []).map(f => ({
      name: f.originalname, url: `/uploads/chat/${f.filename}`,
      size: f.size, mime: f.mimetype
    }));

    const msg = await Message.create({
      chat: req.params.id, sender: req.user._id,
      text: text?.trim() || '',
      attachments,
      replyTo: replyTo || null,
      readBy: [req.user._id]
    });
    await msg.populate(POPULATE_MSG);

    // Обновляем lastMessage в чате
    chat.lastMessage = { text: text?.trim() || `📎 ${attachments.length} файл(ов)`, sender: req.user._id, at: new Date() };
    await chat.save();

    // Рассылаем всем участникам через WS
    chat.members.forEach(memberId => {
      wsManager.sendToUser(memberId.toString(), 'chat:message', {
        chatId: req.params.id,
        message: msg.toObject(),
        chatType: chat.type,
        chatName: chat.name
      });
    });

    res.status(201).json({ success: true, data: msg });
  } catch (err) { next(err); }
});

// DELETE /api/chats/:chatId/messages/:msgId — удалить своё сообщение
router.delete('/:chatId/messages/:msgId', auth, async (req, res, next) => {
  try {
    const msg = await Message.findOne({ _id: req.params.msgId, chat: req.params.chatId });
    if (!msg) return res.status(404).json({ success: false, message: 'Сообщение не найдено' });
    if (msg.sender.toString() !== req.user._id.toString() && req.user.role !== 'admin') {
      return res.status(403).json({ success: false, message: 'Нет прав' });
    }
    msg.isDeleted = true; msg.text = ''; msg.attachments = [];
    await msg.save();

    // Уведомляем чат об удалении
    const chat = await Chat.findById(req.params.chatId);
    if (chat) {
      chat.members.forEach(memberId => {
        wsManager.sendToUser(memberId.toString(), 'chat:message-deleted', {
          chatId: req.params.chatId, messageId: req.params.msgId
        });
      });
    }
    res.json({ success: true });
  } catch (err) { next(err); }
});

module.exports = router;
