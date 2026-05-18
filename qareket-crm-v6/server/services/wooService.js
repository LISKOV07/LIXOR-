const axios = require('axios');
const Product = require('../models/Product');
const logger = require('../utils/logger');

class WooService {
  constructor() {
    this.baseURL = process.env.WC_URL;
    this.consumerKey = process.env.WC_CONSUMER_KEY;
    this.consumerSecret = process.env.WC_CONSUMER_SECRET;
  }

  getAuth() {
    return {
      username: this.consumerKey,
      password: this.consumerSecret
    };
  }

  async syncProducts() {
    try {
      let page = 1;
      let allProducts = [];
      let hasMore = true;

      // Получаем все товары из WooCommerce
      while (hasMore && page <= 10) {
        const response = await axios.get(`${this.baseURL}/wp-json/wc/v3/products`, {
          auth: this.getAuth(),
          params: { per_page: 100, page, status: 'publish' }
        });

        if (response.data.length === 0) {
          hasMore = false;
        } else {
          allProducts = allProducts.concat(response.data);
          page++;
        }
      }

      let created = 0;
      let updated = 0;

      for (const wooProduct of allProducts) {
        const productData = {
          wooId: wooProduct.id,
          sku: wooProduct.sku,
          name: wooProduct.name,
          description: wooProduct.description,
          category: wooProduct.categories?.[0]?.name || 'Без категории',
          price: parseFloat(wooProduct.price) || 0,
          stock: wooProduct.stock_quantity || 0,
          images: wooProduct.images?.map(img => img.src) || [],
          lastSynced: new Date(),
          isActive: true
        };

        const existing = await Product.findOne({ wooId: wooProduct.id });

        if (existing) {
          await Product.findByIdAndUpdate(existing._id, productData);
          updated++;
        } else {
          // Добавляем эмодзи и цвет на основе категории
          productData.emoji = this.getEmojiForCategory(productData.category);
          productData.color = this.getColorForCategory(productData.category);
          await Product.create(productData);
          created++;
        }
      }

      logger.info(`WooCommerce синхронизация: создано ${created}, обновлено ${updated}`);

      return { created, updated, total: allProducts.length };
    } catch (err) {
      logger.error('Ошибка синхронизации WooCommerce:', err.message);
      throw new Error('Не удалось синхронизировать с WooCommerce: ' + err.message);
    }
  }

  getEmojiForCategory(category) {
    const map = {
      'Трансформаторы': '🔌',
      'Электрооборудование': '🔧',
      'Кабельная продукция': '🔗',
      'Услуги': '🛠️',
      'default': '📦'
    };
    return map[category] || map.default;
  }

  getColorForCategory(category) {
    const map = {
      'Трансформаторы': '#fef3c7',
      'Электрооборудование': '#dcfce7',
      'Кабельная продукция': '#dbeafe',
      'Услуги': '#ede9fe',
      'default': '#f1f5f9'
    };
    return map[category] || map.default;
  }
}

module.exports = new WooService();
