const mongoose = require('mongoose');
const logger = require('../utils/logger');

const connectDB = async () => {
  try {
    const conn = await mongoose.connect(process.env.MONGODB_URI, {
      // Mongoose 8+ не требует устаревших опций
    });
    logger.info(`MongoDB подключена: ${conn.connection.host}`);
  } catch (err) {
    logger.error(`Ошибка подключения к MongoDB: ${err.message}`);
    process.exit(1);
  }
};

module.exports = connectDB;
