const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
require('dotenv').config();

const User = require('../models/User');
const Client = require('../models/Client');
const Product = require('../models/Product');
const Lead = require('../models/Lead');
const Proposal = require('../models/Proposal');
const Task = require('../models/Task');
const connectDB = require('../config/db');
const logger = require('./logger');

const seedData = async () => {
  try {
    await connectDB();

    // Очистка коллекций
    await Promise.all([
      User.deleteMany(),
      Client.deleteMany(),
      Product.deleteMany(),
      Lead.deleteMany(),
      Proposal.deleteMany(),
      Task.deleteMany()
    ]);
    logger.info('Коллекции очищены');

    // Создаём пользователей
    const users = await User.create([
      { name: 'Иван Петров', email: 'ivan@qareket.kz', password: 'password123', role: 'coordinator', avatar: 'https://i.pravatar.cc/80?img=12' },
      { name: 'Алексей Сидоров', email: 'alexey@qareket.kz', password: 'password123', role: 'engineer', avatar: 'https://i.pravatar.cc/80?img=33' },
      { name: 'Мария Иванова', email: 'maria@qareket.kz', password: 'password123', role: 'manager', avatar: 'https://i.pravatar.cc/80?img=47' },
      { name: 'Айгуль Касымова', email: 'aigul@qareket.kz', password: 'password123', role: 'accountant', avatar: 'https://i.pravatar.cc/80?img=44' },
      { name: 'Бауржан Жумабаев', email: 'baurzhan@qareket.kz', password: 'password123', role: 'engineer', avatar: 'https://i.pravatar.cc/80?img=15' },
      { name: 'Олег Кузнецов', email: 'oleg@qareket.kz', password: 'password123', role: 'engineer', avatar: 'https://i.pravatar.cc/80?img=68' },
      { name: 'Администратор', email: 'admin@qareket.kz', password: 'admin123', role: 'admin', avatar: 'https://i.pravatar.cc/80?img=11' }
    ]);
    logger.info(`Создано ${users.length} пользователей`);

    // Создаём клиентов
    const clients = await Client.create([
      { name: 'ТОО "KazBuild"', bin: '180440012345', color: '#0ea5e9', industry: 'Строительство', email: 'snab@kazbuild.kz', phone: '+7 727 333-12-45' },
      { name: 'ТОО "EnergoPro"', bin: '200340099887', color: '#f59e0b', industry: 'Энергетика', email: 'a.serikov@energopro.kz' },
      { name: 'АО "KMG Systems"', bin: '120240088776', color: '#a78bfa', industry: 'Нефтегаз', email: 'tender@kmg.kz' },
      { name: 'ТОО "СтройМонтаж"', bin: '190140034455', color: '#22c55e', industry: 'СМР', email: 'i.ivanova@stroimontazh.kz' },
      { name: 'ТОО "TechnoLine"', bin: '210640077223', color: '#ef4444', industry: 'IT-инфраструктура', email: 'info@technoline.kz' },
      { name: 'АО "Астана-Энерго"', bin: '010240015544', color: '#14b8a6', industry: 'Энергосбыт', email: 'zakup@astana-energo.kz' },
      { name: 'ТОО "Caspian Oil"', bin: '150840023311', color: '#06b6d4', industry: 'Нефтегаз', email: 'procurement@caspianoil.kz' },
      { name: 'ТОО "MetalKZ"', bin: '170940091122', color: '#f472b6', industry: 'Металлургия', email: 'support@metalkz.kz' }
    ]);
    logger.info(`Создано ${clients.length} клиентов`);

    // Создаём товары
    const products = await Product.create([
      { name: 'Трансформатор ТМГ-1000/10/0.4', category: 'Трансформаторы', price: 1850000, stock: 4, emoji: '🔌', color: '#fef3c7', sku: 'TMG-1000-10-04' },
      { name: 'Трансформатор ТМГ-630/10/0.4', category: 'Трансформаторы', price: 1240000, stock: 7, emoji: '⚡', color: '#dbeafe', sku: 'TMG-630-10-04' },
      { name: 'Трансформатор ТМГ-400/10/0.4', category: 'Трансформаторы', price: 890000, stock: 12, emoji: '🔋', color: '#fce7f3', sku: 'TMG-400-10-04' },
      { name: 'Автомат ABB Tmax T5 400A', category: 'Электрооборудование', price: 185000, stock: 24, emoji: '🔧', color: '#dcfce7', sku: 'ABB-T5-400A' },
      { name: 'Контактор Schneider LC1D80', category: 'Электрооборудование', price: 78000, stock: 18, emoji: '🔩', color: '#ede9fe', sku: 'SCH-LC1D80' },
      { name: 'УЗО Legrand DX3 4P 63A', category: 'Электрооборудование', price: 42000, stock: 36, emoji: '⚙️', color: '#fee2e2', sku: 'LEG-DX3-4P63' },
      { name: 'Кабель ВВГнг-LS 4х50', category: 'Кабельная продукция', price: 6500, stock: 480, emoji: '🔗', color: '#fef3c7', sku: 'VVGng-4x50' },
      { name: 'Кабель АВВГ 4х95', category: 'Кабельная продукция', price: 4800, stock: 320, emoji: '🧵', color: '#dbeafe', sku: 'AVVG-4x95' },
      { name: 'Кабель КГ 4х16', category: 'Кабельная продукция', price: 2400, stock: 0, emoji: '🪢', color: '#fce7f3', sku: 'KG-4x16' },
      { name: 'Монтаж ТП до 1000 кВА', category: 'Услуги', price: 850000, stock: 99, emoji: '🛠️', color: '#dcfce7', sku: 'SRV-MTP-1000', isService: true },
      { name: 'Проектирование электроснабжения', category: 'Услуги', price: 420000, stock: 99, emoji: '📐', color: '#ede9fe', sku: 'SRV-PROJ', isService: true },
      { name: 'Пуско-наладочные работы', category: 'Услуги', price: 280000, stock: 99, emoji: '⚡', color: '#fee2e2', sku: 'SRV-PNR', isService: true }
    ]);
    logger.info(`Создано ${products.length} товаров`);

    // Создаём заявки
    const leads = await Lead.create([
      {
        leadId: '2026-0523',
        title: 'Запрос на поставку трансформаторов 1000 кВА',
        description: 'Просим направить КП на поставку 4 шт. трансформаторов ТМГ-1000...',
        client: clients[0]._id,
        clientName: clients[0].name,
        status: 'Новая',
        source: 'E-mail (IMAP)',
        sum: 4200000
      },
      {
        leadId: '2026-0522',
        title: 'Коммерческое предложение по щитовому оборудованию',
        client: clients[1]._id,
        clientName: clients[1].name,
        status: 'В работе',
        source: 'Сайт',
        assignee: users[0]._id,
        manager: users[0]._id,
        sum: 2850000
      },
      {
        leadId: '2026-0521',
        title: 'Поставка масляных трансформаторов 10/0.4 кВ',
        client: clients[2]._id,
        clientName: clients[2].name,
        status: 'В работе',
        source: 'E-mail (IMAP)',
        assignee: users[1]._id,
        manager: users[0]._id,
        sum: 8900000
      },
      {
        leadId: '2026-0520',
        title: 'Расчёт стоимости проекта электроснабжения',
        client: clients[3]._id,
        clientName: clients[3].name,
        status: 'Ожидает КП',
        source: 'Звонок',
        assignee: users[2]._id,
        manager: users[0]._id,
        sum: 1400000
      },
      {
        leadId: '2026-0519',
        title: 'Консультация по кабельной продукции',
        client: clients[4]._id,
        clientName: clients[4].name,
        status: 'Новая',
        source: 'E-mail (IMAP)',
        sum: 0
      }
    ]);
    logger.info(`Создано ${leads.length} заявок`);

    // Создаём КП
    await Proposal.create([
      {
        proposalId: 'КП-2026-118',
        title: 'Щитовое оборудование для ТОО "EnergoPro"',
        lead: leads[1]._id,
        client: clients[1]._id,
        clientName: clients[1].name,
        items: [
          { name: 'Автомат ABB Tmax T5 400A', quantity: 4, unitPrice: 185000, total: 740000 },
          { name: 'Контактор Schneider LC1D80', quantity: 8, unitPrice: 78000, total: 624000 }
        ],
        subtotal: 1364000,
        total: 1364000,
        status: 'Отправлено',
        manager: users[0]._id
      }
    ]);
    logger.info('Создано 1 КП');

    // Создаём задачи
    await Task.create([
      { title: 'Подготовить КП для ТОО "KazBuild"', assignee: users[0]._id, creator: users[0]._id, dueDate: new Date('2026-05-14'), status: 'todo' },
      { title: 'Связаться с клиентом ТОО "EnergoPro"', assignee: users[2]._id, creator: users[0]._id, dueDate: new Date('2026-05-14'), status: 'todo' },
      { title: 'Подготовить техническое решение', assignee: users[4]._id, creator: users[0]._id, dueDate: new Date('2026-05-15'), status: 'in-progress' },
      { title: 'Согласование КП с руководством', assignee: users[0]._id, creator: users[0]._id, dueDate: new Date('2026-05-15'), status: 'todo' }
    ]);
    logger.info('Создано 4 задачи');

    logger.info('✅ Seed завершён успешно!');
    logger.info('Данные для входа: admin@qareket.kz / admin123');
    process.exit(0);
  } catch (err) {
    logger.error('Ошибка seed:', err);
    process.exit(1);
  }
};

seedData();
