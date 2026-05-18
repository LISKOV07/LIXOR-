const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const logger = require('../utils/logger');

class WebSocketManager {
  constructor() {
    this.io = null;
    this.userSockets = new Map(); // userId -> Set<socketId>
  }

  init(server) {
    this.io = new Server(server, {
      cors: {
        origin: '*',
        methods: ["GET", "POST"],
        credentials: false
      },
      pingTimeout: 60000,
      pingInterval: 25000
    });

    // JWT аутентификация
    this.io.use(async (socket, next) => {
      try {
        const token = socket.handshake.auth.token || socket.handshake.query.token;
        if (!token) {
          return next(new Error('Токен не предоставлен'));
        }

        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        const user = await User.findById(decoded.id).select('-password');

        if (!user || !user.isActive) {
          return next(new Error('Пользователь не найден'));
        }

        socket.userId = user._id.toString();
        socket.user = user;
        next();
      } catch (err) {
        next(new Error('Недействительный токен'));
      }
    });

    this.io.on('connection', (socket) => {
      logger.info(`WebSocket подключение: ${socket.user.name} (${socket.userId})`);

      // Регистрируем пользователя
      this.registerUser(socket.userId, socket.id);
      socket.join(`user:${socket.userId}`);

      // Присоединяем к комнатам по роли
      socket.join(`role:${socket.user.role}`);

      // Отправляем непрочитанные уведомления
      socket.emit('connected', {
        userId: socket.userId,
        message: 'Подключено к real-time серверу'
      });

      // Обработчики событий
      socket.on('join-room', (room) => {
        socket.join(room);
        logger.debug(`${socket.user.name} присоединился к комнате ${room}`);
      });

      socket.on('leave-room', (room) => {
        socket.leave(room);
      });

      socket.on('typing', (data) => {
        socket.to(`user:${data.to}`).emit('typing', {
          from: socket.userId,
          name: socket.user.name
        });
      });

      socket.on('disconnect', (reason) => {
        logger.info(`WebSocket отключение: ${socket.user.name}, причина: ${reason}`);
        this.unregisterUser(socket.userId, socket.id);
      });
    });

    logger.info('WebSocket сервер инициализирован');
    return this.io;
  }

  registerUser(userId, socketId) {
    if (!this.userSockets.has(userId)) {
      this.userSockets.set(userId, new Set());
    }
    this.userSockets.get(userId).add(socketId);
  }

  unregisterUser(userId, socketId) {
    const sockets = this.userSockets.get(userId);
    if (sockets) {
      sockets.delete(socketId);
      if (sockets.size === 0) {
        this.userSockets.delete(userId);
      }
    }
  }

  // Отправить уведомление конкретному пользователю
  sendToUser(userId, event, data) {
    if (this.io) {
      const room = `user:${userId}`;
      const sockets = this.io.sockets.adapter.rooms.get(room);
      const count = sockets ? sockets.size : 0;
      logger.info(`[WS] sendToUser → room=${room} sockets=${count} event=${event} data=${JSON.stringify(data).slice(0,120)}`);
      this.io.to(room).emit(event, {
        ...data,
        timestamp: new Date().toISOString()
      });
    } else {
      logger.warn('[WS] sendToUser: io не инициализирован!');
    }
  }

  // Отправить нескольким пользователям
  sendToUsers(userIds, event, data) {
    userIds.forEach(userId => this.sendToUser(userId, event, data));
  }

  // Отправить всем с определённой ролью
  sendToRole(role, event, data) {
    if (this.io) {
      this.io.to(`role:${role}`).emit(event, {
        ...data,
        timestamp: new Date().toISOString()
      });
    }
  }

  // Широковещательная рассылка
  broadcast(event, data) {
    if (this.io) {
      this.io.emit(event, {
        ...data,
        timestamp: new Date().toISOString()
      });
    }
  }

  // Уведомление о новой заявке
  notifyNewLead(lead, userIds = []) {
    this.broadcast('new-lead', {
      leadId: lead.leadId,
      title: lead.title,
      client: lead.clientName,
      status: lead.status,
      message: `Новая заявка ${lead.leadId} от ${lead.clientName}`
    });

    // Также отправляем конкретным пользователям
    if (userIds.length > 0) {
      this.sendToUsers(userIds, 'notification', {
        type: 'lead',
        title: 'Новая заявка',
        body: `${lead.title} — ${lead.clientName}`,
        link: `/leads/${lead._id}`
      });
    }
  }

  // Уведомление о назначении
  notifyAssignment(lead, assigneeId) {
    this.sendToUser(assigneeId, 'notification', {
      type: 'assignment',
      title: 'Вам назначена заявка',
      body: `${lead.leadId}: ${lead.title}`,
      link: `/leads/${lead._id}`
    });
  }

  // Уведомление об активности
  notifyActivity(activity) {
    this.broadcast('activity', {
      type: activity.type,
      title: activity.description,
      user: activity.userName,
      time: new Date().toISOString()
    });
  }
}

module.exports = new WebSocketManager();
