/**
 * WooCommerce proxy — поиск товаров с сайта qareket-engineering.com
 * Проксируем на сервере чтобы не светить WC credentials в браузере
 */
const express = require('express');
const https = require('https');
const { auth } = require('../middleware/auth');
const router = express.Router();

const WC_URL      = process.env.WC_URL      || 'https://www.qareket-engineering.com';
const WC_KEY      = process.env.WC_KEY      || '';  // Consumer Key
const WC_SECRET   = process.env.WC_SECRET   || '';  // Consumer Secret

function wcRequest(path) {
  return new Promise((resolve, reject) => {
    if (!WC_KEY || !WC_SECRET) {
      return reject(new Error('WooCommerce не настроен. Добавьте WC_KEY и WC_SECRET в .env'));
    }
    const auth = Buffer.from(`${WC_KEY}:${WC_SECRET}`).toString('base64');
    const url = `${WC_URL}/wp-json/wc/v3${path}`;

    const options = {
      headers: {
        'Authorization': `Basic ${auth}`,
        'Content-Type': 'application/json',
        'User-Agent': 'QareketCRM/1.0'
      },
      timeout: 10000
    };

    const req = https.get(url, options, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try { resolve(JSON.parse(data)); }
        catch(e) { reject(new Error('Неверный ответ от WooCommerce')); }
      });
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('Таймаут запроса к сайту')); });
  });
}

// GET /api/wc/products?search=...&page=1&per_page=20
router.get('/products', auth, async (req, res, next) => {
  try {
    // Санитизируем search — только безопасные символы для URL
    const search = String(req.query.search || '').replace(/[^\w\s\-.,()АаБбВвГгДдЕеЁёЖжЗзИиЙйКкЛлМмНнОоПпРрСсТтУуФфХхЦцЧчШшЩщЪъЫыЬьЭэЮюЯя]/g, '').slice(0, 100);
    const page     = Math.max(1, parseInt(req.query.page) || 1);
    const perPage  = Math.min(20, parseInt(req.query.per_page) || 10);

    const qs = new URLSearchParams({
      search,
      page,
      per_page: perPage,
      status: 'publish',
      orderby: 'relevance',
      _fields: 'id,name,sku,price,regular_price,sale_price,stock_status,stock_quantity,images,short_description,categories,permalink'
    }).toString();

    const products = await wcRequest(`/products?${qs}`);
    if (!Array.isArray(products)) {
      return res.status(502).json({ success: false, message: 'Ошибка API WooCommerce', raw: products });
    }

    const mapped = products.map(p => ({
      id:          p.id,
      name:        p.name,
      sku:         p.sku || '',
      price:       parseFloat(p.price) || 0,
      regularPrice:parseFloat(p.regular_price) || 0,
      salePrice:   parseFloat(p.sale_price) || 0,
      inStock:     p.stock_status === 'instock',
      stockQty:    p.stock_quantity,
      image:       p.images?.[0]?.src || '',
      description: p.short_description?.replace(/<[^>]+>/g,'').slice(0,200) || '',
      category:    p.categories?.[0]?.name || '',
      url:         p.permalink || ''
    }));

    res.json({ success: true, data: mapped });
  } catch (err) {
    // Если WC не настроен — возвращаем пустой результат, не 500
    res.json({ success: true, data: [], message: err.message });
  }
});

// GET /api/wc/products/:id — детали товара
router.get('/products/:id', auth, async (req, res, next) => {
  try {
    // Жёсткая валидация — только целое число, никаких строк/символов
    const idRaw = String(req.params.id).replace(/\D/g, '');
    const id = parseInt(idRaw, 10);
    if (!id || id < 1 || id > 9999999) return res.status(400).json({ success: false, message: 'Неверный ID' });

    const p = await wcRequest(`/products/${id}?_fields=id,name,sku,price,regular_price,stock_status,images,description,permalink`);
    res.json({ success: true, data: p });
  } catch (err) {
    res.status(502).json({ success: false, message: err.message });
  }
});

module.exports = router;
