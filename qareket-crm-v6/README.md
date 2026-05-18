# Qareket Engineering CRM

Полноценная CRM-система для инжиниринговой компании на Node.js + MongoDB.

## 🚀 Быстрый старт

### 1. Установка зависимостей

```bash
cd qareket-crm
npm install
```

### 2. Настройка окружения

```bash
cp .env.example .env
# Отредактируйте .env — укажите MONGODB_URI, JWT_SECRET и т.д.
```

### 3. Запуск MongoDB

Убедитесь, что MongoDB запущена локально:
```bash
mongod --dbpath /path/to/data
```

### 4. Заполнение демо-данными

```bash
npm run seed
```

### 5. Запуск сервера

```bash
npm run dev    # режим разработки (nodemon)
# или
npm start      # production режим
```

Сервер будет доступен на `http://localhost:3000`

## 📁 Структура проекта

```
qareket-crm/
├── server/
│   ├── config/          # Конфигурация (БД)
│   ├── middleware/      # Middleware (auth, validation, errors)
│   ├── models/          # Mongoose модели
│   ├── routes/          # API endpoints
│   ├── services/        # Бизнес-логика (IMAP, PDF, WooCommerce)
│   ├── utils/           # Хелперы, логгер, seed
│   ├── websocket/       # Socket.IO real-time
│   └── index.js         # Точка входа
├── client/              # Фронтенд (HTML/CSS/JS)
├── uploads/             # Загруженные файлы и PDF
├── logs/                # Логи
└── package.json
```

## 🔐 Аутентификация

Все API endpoints (кроме `/api/auth`) требуют JWT токен в заголовке:
```
Authorization: Bearer <token>
```

Получить токен: `POST /api/auth/login`

## 📡 API Endpoints

### Auth
- `POST /api/auth/register` — Регистрация
- `POST /api/auth/login` — Вход
- `GET /api/auth/me` — Текущий пользователь

### Заявки (Leads)
- `GET /api/leads` — Список с фильтрами
- `GET /api/leads/dashboard/stats` — Статистика для дашборда
- `POST /api/leads` — Создать заявку
- `PUT /api/leads/:id` — Обновить
- `POST /api/leads/:id/assign` — Назначить ответственного
- `DELETE /api/leads/:id` — Удалить

### Клиенты
- `GET /api/clients` — Список
- `POST /api/clients` — Создать
- `GET /api/clients/:id` — Детали с заявками

### КП (Proposals)
- `GET /api/proposals` — Список
- `POST /api/proposals` — Создать КП
- `POST /api/proposals/:id/send` — Отправить
- `POST /api/proposals/:id/accept` — Принять
- `GET /api/proposals/:id/pdf` — Сгенерировать PDF

### Товары
- `GET /api/products` — Каталог
- `POST /api/products/sync-woocommerce` — Синхронизация с WooCommerce

### Почта
- `GET /api/emails` — Список писем
- `POST /api/emails/:id/create-lead` — Создать заявку из письма
- `POST /api/emails/fetch-imap` — Проверить почту

### Задачи
- `GET /api/tasks` — Список
- `POST /api/tasks` — Создать
- `PUT /api/tasks/:id` — Обновить статус

### Активность
- `GET /api/activities` — Лента
- `GET /api/activities/dashboard` — Для дашборда

### Настройки
- `GET /api/settings/imap` — IMAP конфигурации
- `POST /api/settings/imap` — Добавить ящик
- `POST /api/settings/imap/:id/test` — Проверить подключение

## 🔌 WebSocket Events

Подключение: `ws://localhost:3000` (авторизация через `auth.token`)

### Исходящие (сервер → клиент)
- `connected` — Успешное подключение
- `new-lead` — Новая заявка
- `notification` — Персональное уведомление
- `activity` — Новая активность

### Входящие (клиент → сервер)
- `join-room` — Присоединиться к комнате
- `typing` — Индикатор набора текста

## 🛠️ Интеграции

### IMAP
Автоматическая проверка почты каждые N минут. Новые письма автоматически создают заявки.

### WooCommerce
Синхронизация каталога товаров через REST API.

### PDF
Генерация коммерческих предложений в PDF через Puppeteer.

## 🧪 Тестовые данные

После `npm run seed`:
- **Админ**: `admin@qareket.kz` / `admin123`
- **Иван Петров**: `ivan@qareket.kz` / `password123`
- **Мария Иванова**: `maria@qareket.kz` / `password123`

## 📄 Лицензия

MIT


## Production Deploy

### Docker
```bash
docker compose up -d
```

### PM2
```bash
npm install -g pm2
pm2 start ecosystem.config.js
```

### Features Added
- SMTP/IMAP
- Kanban Drag & Drop
- PDF generation
- Socket.IO realtime
- Docker support
- PM2 support
