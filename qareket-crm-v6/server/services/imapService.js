const Imap = require('node-imap');
const { simpleParser } = require('mailparser');
const fs = require('fs');
const path = require('path');
const Email = require('../models/Email');
const Lead = require('../models/Lead');
const Client = require('../models/Client');
const ImapConfig = require('../models/ImapConfig');
const { generateLeadId, extractClientFromEmail } = require('../utils/helpers');
const logger = require('../utils/logger');
const wsManager = require('../websocket/socket');

class ImapService {
  constructor() {
    this.connections = new Map();
    this.isChecking = false;
  }

  async testConnection(config) {
    return new Promise((resolve, reject) => {
      const imap = new Imap({
        user: config.username || config.email,
        password: config.password,
        host: config.host,
        port: config.port || 993,
        tls: config.tls !== false,
        tlsOptions: { rejectUnauthorized: false },
        connTimeout: 10000,
        authTimeout: 10000
      });

      imap.once('ready', () => {
        imap.end();
        resolve(true);
      });

      imap.once('error', (err) => {
        reject(new Error(`IMAP ошибка: ${err.message}`));
      });

      imap.connect();
    });
  }

  async checkMail(configId = null) {
    if (this.isChecking) {
      logger.info('Проверка почты уже выполняется...');
      return { newEmails: 0, results: [] };
    }

    this.isChecking = true;

    try {
      const configs = configId 
        ? await ImapConfig.find({ _id: configId, isActive: true })
        : await ImapConfig.find({ isActive: true });

      if (configs.length === 0) {
        logger.info('Нет активных IMAP конфигураций');
        return { newEmails: 0, results: [] };
      }

      let totalNew = 0;
      const results = [];

      for (const config of configs) {
        try {
          logger.info(`Проверка ящика: ${config.email}`);
          const result = await this.processMailbox(config);
          totalNew += result.newEmails;
          results.push({ email: config.email, ...result });

          await ImapConfig.findByIdAndUpdate(config._id, {
            lastSync: new Date(),
            status: 'connected',
            lastError: null
          });
        } catch (err) {
          logger.error(`IMAP ошибка ${config.email}:`, err.message);
          await ImapConfig.findByIdAndUpdate(config._id, {
            status: 'error',
            lastError: err.message
          });
          results.push({ email: config.email, error: err.message, newEmails: 0 });
        }
      }

      return { newEmails: totalNew, results };
    } finally {
      this.isChecking = false;
    }
  }

  async processMailbox(config) {
    return new Promise((resolve, reject) => {
      const imap = new Imap({
        user: config.username || config.email,
        password: config.password,
        host: config.host,
        port: config.port || 993,
        tls: config.tls !== false,
        tlsOptions: { rejectUnauthorized: false },
        connTimeout: 15000,
        authTimeout: 15000
      });

      const newEmails = [];
      let processedCount = 0;

      imap.once('ready', () => {
        imap.openBox('INBOX', false, (err, box) => {
          if (err) {
            imap.end();
            return reject(new Error(`Не удалось открыть INBOX: ${err.message}`));
          }

          logger.info(`INBOX открыт: ${box.messages.total} сообщений`);

          // Ищем непрочитанные письма за последние 30 дней
          const sinceDate = new Date();
          sinceDate.setDate(sinceDate.getDate() - 30);

          imap.search(['UNSEEN', ['SINCE', sinceDate]], (err, results) => {
            if (err) {
              imap.end();
              return reject(err);
            }

            if (!results || results.length === 0) {
              logger.info(`Нет новых писем в ${config.email}`);
              imap.end();
              return resolve({ newEmails: 0, emails: [], processed: 0 });
            }

            logger.info(`Найдено ${results.length} непрочитанных писем`);

            const fetch = imap.fetch(results, { 
              bodies: '',
              struct: true
            });

            fetch.on('message', (msg, seqno) => {
              let buffer = '';
              let attrs = null;

              msg.on('body', (stream) => {
                stream.on('data', (chunk) => {
                  buffer += chunk.toString('utf8');
                });
              });

              msg.once('attributes', (a) => {
                attrs = a;
              });

              msg.once('end', async () => {
                try {
                  processedCount++;

                  // Проверяем по messageId
                  const msgId = attrs?.uid ? `${config.email}_${attrs.uid}` : null;
                  if (msgId) {
                    const exists = await Email.findOne({ messageId: msgId });
                    if (exists) return;
                  }

                  const parsed = await simpleParser(buffer);

                  // Сохраняем вложения
                  const attachments = [];
                  if (parsed.attachments && parsed.attachments.length > 0) {
                    const uploadDir = path.join(__dirname, '../../uploads/attachments');
                    if (!fs.existsSync(uploadDir)) {
                      fs.mkdirSync(uploadDir, { recursive: true });
                    }

                    for (const att of parsed.attachments) {
                      const filename = `${Date.now()}_${att.filename || 'attachment'}`;
                      const filepath = path.join(uploadDir, filename);
                      fs.writeFileSync(filepath, att.content);
                      attachments.push({
                        filename: att.filename,
                        contentType: att.contentType,
                        size: att.size,
                        path: `/uploads/attachments/${filename}`
                      });
                    }
                  }

                  const emailData = {
                    messageId: msgId || parsed.messageId,
                    mailbox: config.email,
                    imapConfigId: config._id,
                    from: parsed.from?.value[0]?.address || '',
                    fromName: parsed.from?.value[0]?.name || parsed.from?.text || '',
                    to: parsed.to?.value.map(v => v.address) || [],
                    cc: parsed.cc?.value.map(v => v.address) || [],
                    subject: parsed.subject || '(Без темы)',
                    body: parsed.html || parsed.textAsHtml || '',
                    bodyText: parsed.text || '',
                    date: parsed.date || new Date(),
                    attachments,
                    isRead: false
                  };

                  const email = await Email.create(emailData);
                  newEmails.push(email);

                  // Автоматическое создание заявки
                  if (config.autoCreateLeads) {
                    await this.createLeadFromEmail(email, config);
                  }

                  // Помечаем как прочитанное на сервере
                  if (attrs && attrs.uid) {
                    imap.addFlags(attrs.uid, ['\Seen'], (err) => {
                      if (err) logger.warn('Не удалось пометить письмо:', err.message);
                    });
                  }
                } catch (parseErr) {
                  logger.error('Ошибка обработки письма:', parseErr.message);
                }
              });
            });

            fetch.once('error', (err) => {
              imap.end();
              reject(err);
            });

            fetch.once('end', () => {
              setTimeout(() => {
                imap.end();
                resolve({ 
                  newEmails: newEmails.length, 
                  emails: newEmails,
                  processed: processedCount
                });
              }, 1000);
            });
          });
        });
      });

      imap.once('error', (err) => reject(err));

      imap.once('end', () => {
        logger.info(`Соединение с ${config.email} закрыто`);
      });

      imap.connect();
    });
  }

  async createLeadFromEmail(email, config) {
    try {
      const clientName = extractClientFromEmail(email.from, email.bodyText || email.body);

      let client = await Client.findOne({ 
        $or: [{ name: clientName }, { email: email.from }] 
      });

      if (!client) {
        client = await Client.create({
          name: clientName,
          email: email.from,
          color: '#' + Math.floor(Math.random()*16777215).toString(16).padStart(6, '0'),
          source: 'E-mail (IMAP)'
        });
        logger.info(`Создан новый клиент: ${clientName}`);
      }

      const lead = await Lead.create({
        leadId: generateLeadId(),
        title: email.subject || 'Заявка из письма',
        description: email.bodyText || email.body,
        client: client._id,
        clientName: client.name,
        status: 'Новая',
        source: 'E-mail (IMAP)',
        emailRef: email._id
      });

      email.isAutoLead = true;
      email.lead = lead._id;
      email.leadId = lead.leadId;
      await email.save();

      logger.info(`Автозаявка создана: ${lead.leadId} из письма от ${email.from}`);

      // WebSocket уведомление
      wsManager.notifyNewLead(lead);
    } catch (err) {
      logger.error('Ошибка создания заявки из письма:', err.message);
    }
  }

  async startAutoCheck(intervalMinutes = 5) {
    try {
      // Используем setInterval вместо node-cron для простоты
      setInterval(async () => {
        logger.info('Автоматическая проверка почты...');
        try {
          await this.checkMail();
        } catch (err) {
          logger.error('Ошибка авто-проверки:', err.message);
        }
      }, intervalMinutes * 60 * 1000);

      logger.info(`IMAP авто-проверка: каждые ${intervalMinutes} мин`);
    } catch (err) {
      logger.warn('Авто-проверка не запущена:', err.message);
    }
  }
}

module.exports = new ImapService();
