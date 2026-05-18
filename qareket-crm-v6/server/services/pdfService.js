const puppeteer = require('puppeteer');
const fs = require('fs');
const path = require('path');
const logger = require('../utils/logger');

class PDFService {
  async generateProposalPDF(proposal) {
    const browser = await puppeteer.launch({ 
      headless: 'new',
      args: ['--no-sandbox', '--disable-setuid-sandbox']
    });

    try {
      const page = await browser.newPage();

      const html = this.buildProposalHTML(proposal);
      await page.setContent(html, { waitUntil: 'networkidle0' });

      const filename = `kp-${proposal.proposalId}-${Date.now()}.pdf`;
      const filepath = path.join(__dirname, '../../uploads', filename);

      await page.pdf({
        path: filepath,
        format: 'A4',
        printBackground: true,
        margin: { top: '20mm', right: '20mm', bottom: '20mm', left: '20mm' }
      });

      logger.info(`PDF сгенерирован: ${filename}`);
      return filename;
    } finally {
      await browser.close();
    }
  }

  buildProposalHTML(proposal) {
    const items = proposal.items.map((item, i) => `
      <tr>
        <td>${i + 1}</td>
        <td>${item.name}</td>
        <td>${item.quantity}</td>
        <td>${item.unitPrice.toLocaleString('ru-RU')} ₸</td>
        <td>${item.discount > 0 ? item.discount + '%' : '—'}</td>
        <td><b>${item.total.toLocaleString('ru-RU')} ₸</b></td>
      </tr>
    `).join('');

    return `
    <!DOCTYPE html>
    <html lang="ru">
    <head>
      <meta charset="UTF-8">
      <style>
        * { box-sizing: border-box; margin: 0; padding: 0; }
        body { font-family: 'Segoe UI', Arial, sans-serif; font-size: 14px; line-height: 1.5; color: #1a1a2e; }
        .header { text-align: center; padding: 30px 0; border-bottom: 3px solid #14b8a6; margin-bottom: 30px; }
        .header h1 { font-size: 28px; color: #0f172a; margin-bottom: 8px; }
        .header .subtitle { color: #64748b; font-size: 14px; }
        .info-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-bottom: 30px; }
        .info-block { background: #f8fafc; padding: 16px; border-radius: 8px; }
        .info-block h3 { font-size: 12px; text-transform: uppercase; color: #64748b; margin-bottom: 8px; letter-spacing: 1px; }
        .info-block p { font-size: 14px; font-weight: 600; }
        table { width: 100%; border-collapse: collapse; margin: 20px 0; }
        th { background: #0f172a; color: white; padding: 12px; text-align: left; font-size: 12px; text-transform: uppercase; }
        td { padding: 12px; border-bottom: 1px solid #e2e8f0; }
        tr:nth-child(even) { background: #f8fafc; }
        .totals { margin-top: 30px; text-align: right; }
        .totals .row { display: flex; justify-content: flex-end; gap: 40px; margin-bottom: 8px; }
        .totals .row.total { font-size: 20px; font-weight: 700; color: #14b8a6; margin-top: 16px; padding-top: 16px; border-top: 2px solid #e2e8f0; }
        .footer { margin-top: 60px; padding-top: 20px; border-top: 1px solid #e2e8f0; font-size: 12px; color: #64748b; text-align: center; }
        .stamp { margin-top: 40px; text-align: center; color: #94a3b8; font-size: 12px; }
      </style>
    </head>
    <body>
      <div class="header">
        <h1>Коммерческое предложение</h1>
        <div class="subtitle">№ ${proposal.proposalId} от ${new Date(proposal.createdAt).toLocaleDateString('ru-RU')}</div>
      </div>

      <div class="info-grid">
        <div class="info-block">
          <h3>Поставщик</h3>
          <p>ТОО "Qareket Engineering"</p>
          <p style="font-weight:400;font-size:12px;margin-top:4px">г. Алматы, пр. Назарбаева 123<br/>БИН: 940440012345<br/>sales@qareket.kz</p>
        </div>
        <div class="info-block">
          <h3>Клиент</h3>
          <p>${proposal.clientName || proposal.client?.name || '—'}</p>
          <p style="font-weight:400;font-size:12px;margin-top:4px">${proposal.client?.bin ? 'БИН: ' + proposal.client.bin : ''}</p>
        </div>
      </div>

      <h3 style="margin-bottom:16px">Позиции:</h3>
      <table>
        <thead>
          <tr><th>№</th><th>Наименование</th><th>Кол-во</th><th>Цена</th><th>Скидка</th><th>Сумма</th></tr>
        </thead>
        <tbody>${items}</tbody>
      </table>

      <div class="totals">
        ${proposal.subtotal ? `<div class="row"><span>Подытог:</span><span>${proposal.subtotal.toLocaleString('ru-RU')} ₸</span></div>` : ''}
        ${proposal.discount > 0 ? `<div class="row"><span>Скидка:</span><span style="color:#ef4444">-${proposal.discount.toLocaleString('ru-RU')} ₸</span></div>` : ''}
        ${proposal.tax > 0 ? `<div class="row"><span>НДС (12%):</span><span>${proposal.tax.toLocaleString('ru-RU')} ₸</span></div>` : ''}
        <div class="row total"><span>ИТОГО:</span><span>${proposal.total.toLocaleString('ru-RU')} ₸</span></div>
      </div>

      ${proposal.terms ? `<div style="margin-top:40px"><h3 style="margin-bottom:12px">Условия:</h3><p style="font-size:13px;color:#475569">${proposal.terms}</p></div>` : ''}

      ${proposal.notes ? `<div style="margin-top:30px"><h3 style="margin-bottom:12px">Примечания:</h3><p style="font-size:13px;color:#475569">${proposal.notes}</p></div>` : ''}

      <div class="stamp">
        Данное коммерческое предложение действительно в течение 14 календарных дней.<br/>
        Подпись и печать поставщика _______________
      </div>

      <div class="footer">
        ТОО "Qareket Engineering" · sales@qareket.kz · +7 727 333-12-45<br/>
        Сгенерировано автоматически из CRM системы
      </div>
    </body>
    </html>`;
  }
}

module.exports = new PDFService();
