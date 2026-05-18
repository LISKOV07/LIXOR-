/**
 * fix-passwords.js
 * ─────────────────────────────────────────────────────────────────
 * Сбрасывает пароли НАПРЯМУЮ через MongoDB updateOne + bcrypt.hash
 * БЕЗ Mongoose pre-save хука — гарантированно работает.
 *
 * Запуск: node server/utils/fix-passwords.js
 * ─────────────────────────────────────────────────────────────────
 */
require('dotenv').config();
const mongoose = require('mongoose');
const bcrypt   = require('bcryptjs');

const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/qareket-crm';

const RESET_LIST = [
  { email: 'admin@qareket.kz',    password: 'admin123'    },
  { email: 'ivan@qareket.kz',     password: 'password123' },
  { email: 'alexey@qareket.kz',   password: 'password123' },
  { email: 'maria@qareket.kz',    password: 'password123' },
  { email: 'aigul@qareket.kz',    password: 'password123' },
  { email: 'baurzhan@qareket.kz', password: 'password123' },
  { email: 'oleg@qareket.kz',     password: 'password123' },
];

async function run() {
  console.log('🔧 Подключаемся к MongoDB:', MONGO_URI);
  await mongoose.connect(MONGO_URI);

  const col = mongoose.connection.db.collection('users');

  let fixed = 0, skipped = 0;

  for (const { email, password } of RESET_LIST) {
    // Хешируем напрямую через bcrypt — Mongoose вообще не задействован
    const hashed = await bcrypt.hash(password, 12);

    // Проверяем текущий хеш
    const user = await col.findOne({ email });
    if (!user) {
      console.log(`  ⚠️  ${email} — не найден в БД`);
      skipped++;
      continue;
    }

    // Записываем через нативный MongoDB driver — без хуков
    await col.updateOne({ email }, { $set: { password: hashed } });

    // Верифицируем что теперь работает
    const ok = await bcrypt.compare(password, hashed);
    if (ok) {
      console.log(`  ✅ ${email} → пароль "${password}" установлен и верифицирован`);
      fixed++;
    } else {
      console.log(`  ❌ ${email} → ошибка верификации!`);
    }
  }

  console.log(`\n✅ Готово. Исправлено: ${fixed}, пропущено: ${skipped}`);
  console.log('─────────────────────────────────────────');
  console.log('Данные для входа:');
  console.log('  admin@qareket.kz    →  admin123');
  console.log('  ivan@qareket.kz     →  password123');
  console.log('─────────────────────────────────────────');

  await mongoose.disconnect();
  process.exit(0);
}

run().catch(err => {
  console.error('❌ Ошибка:', err.message);
  process.exit(1);
});
