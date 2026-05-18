/**
 * proposalPdf.js — генерация КП без Puppeteer
 * Сервер генерирует HTML, клиент открывает и печатает как PDF
 * Работает на любом сервере без нативных зависимостей
 */
const path = require('path');
const fs   = require('fs');

const LOGO_PATH = path.join(__dirname, '../../client/img/logo.png');

function toBase64Logo() {
  try {
    if (fs.existsSync(LOGO_PATH)) {
      return 'data:image/png;base64,' + fs.readFileSync(LOGO_PATH).toString('base64');
    }
  } catch(e) {}
  return '';
}

function fmtMoney(n) {
  return (parseFloat(n) || 0).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function buildProposalHtml(proposal) {
  const logoB64   = toBase64Logo();
  const date      = new Date(proposal.createdAt || Date.now()).toLocaleDateString('ru-RU');
  const validUntil= proposal.validUntil ? new Date(proposal.validUntil).toLocaleDateString('ru-RU') : null;
  const currency  = proposal.currency || 'KZT';
  const manager   = typeof proposal.manager === 'object' ? (proposal.manager?.name || '') : '';
  const clientName= proposal.client?.name || proposal.clientName || '—';
  const clientPhone = proposal.client?.phone || '';
  const clientEmail = proposal.client?.email || '';
  const clientAddr  = proposal.client?.address?.city || '';
  const items     = proposal.items || [];

  const itemRows = items.map((item, idx) => {
    const qty  = parseFloat(item.quantity) || 0;
    const up   = parseFloat(item.unitPrice) || 0;
    const tot  = parseFloat(item.total) || up * qty;
    return `<tr>
      <td class="tc">${idx + 1}</td>
      <td class="desc">
        <strong>${item.name || '—'}</strong>
        ${item.description ? `<br/><small class="muted">${item.description}</small>` : ''}
        ${item.url ? `<br/><a href="${item.url}" style="font-size:7pt;color:#1a6da8;word-break:break-all">${item.url}</a>` : ''}
      </td>
      <td class="tc img-cell">${item.imageUrl ? `<img src="${item.imageUrl}" style="max-width:55px;max-height:38px;object-fit:contain"/>` : ''}</td>
      <td class="tc mono">${item.partCode || item.sku || '—'}</td>
      <td class="tc">${item.manufacturer || '—'}</td>
      <td class="tc">${item.deliveryTime || 'in stock'}</td>
      <td class="tc">${qty.toLocaleString('ru-RU')}</td>
      <td class="tc">${item.unit || 'pcs'}</td>
      <td class="tr">${fmtMoney(up)}</td>
      <td class="tr bold">${fmtMoney(tot)}</td>
    </tr>`;
  }).join('');

  const subtotal = parseFloat(proposal.subtotal) || 0;
  const discount = parseFloat(proposal.discount) || 0;
  const taxAmt   = parseFloat(proposal.tax)      || 0;
  const grand    = parseFloat(proposal.total)    || subtotal - discount + taxAmt;

  return `<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="UTF-8"/>
<title>${proposal.proposalId}</title>
<style>
  *{margin:0;padding:0;box-sizing:border-box}
  body{font-family:Arial,sans-serif;font-size:9pt;color:#1a1a2e;background:#fff}
  .page{padding:18px 22px;max-width:1140px;margin:0 auto}

  /* Header */
  .hdr{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:8px}
  .co-info{font-size:7.5pt;color:#333;line-height:1.7}
  .co-info .co-name{font-weight:700;font-size:9pt;color:#1a1a2e}
  .logo img{max-height:54px;max-width:220px;object-fit:contain}
  .doc-title{text-align:center;font-size:10pt;font-weight:700;letter-spacing:.5px;margin:10px 0 6px}

  /* Table */
  table{width:100%;border-collapse:collapse;font-size:8pt}
  thead tr{background:#1a3a5c;color:#fff}
  thead th{padding:6px 4px;text-align:center;border:1px solid #1a3a5c;font-weight:600;font-size:7.5pt;white-space:nowrap}
  .cli-row td{background:#e8f4f8;padding:5px 6px;border:1px solid #c0d8e8;font-size:8pt;font-weight:500;text-align:center}
  tbody tr:nth-child(even){background:#f7fbfd}
  td{padding:5px 4px;border:1px solid #cdd8e4;vertical-align:middle}
  .tc{text-align:center}.tr{text-align:right}.bold{font-weight:700}
  .mono{font-family:Courier New,monospace;font-size:7.5pt}
  .desc{max-width:260px}
  .muted{color:#666;font-size:7.5pt}
  .img-cell{width:62px}

  /* Totals */
  .totals{width:290px;margin-left:auto;border-collapse:collapse;margin-top:4px}
  .totals td{padding:4px 8px;border:1px solid #cdd8e4;font-size:8.5pt}
  .totals td:last-child{text-align:right;font-variant-numeric:tabular-nums}
  .totals .grand{background:#1a3a5c;color:#fff;font-weight:700;font-size:9.5pt}

  /* Footer */
  hr{border:none;border-top:1px solid #cdd8e4;margin:10px 0}
  .notes{font-size:7.5pt;color:#444;line-height:1.75;font-style:italic}
  .contact{margin-top:8px;font-size:8pt}

  /* Print */
  @media print{
    body{-webkit-print-color-adjust:exact;print-color-adjust:exact}
    .no-print{display:none!important}
    .page{padding:10px 14px}
  }
</style>
</head>
<body>
<div class="page">

  <!-- Кнопка печати (скрывается при печати) -->
  <div class="no-print" style="text-align:right;margin-bottom:12px;display:flex;gap:8px;justify-content:flex-end">
    <button onclick="window.print()" style="background:#1a3a5c;color:#fff;border:none;padding:8px 18px;border-radius:6px;cursor:pointer;font-size:13px;font-weight:600">
      🖨️ Печать / Сохранить PDF
    </button>
    <button onclick="window.close()" style="background:#eee;color:#333;border:none;padding:8px 14px;border-radius:6px;cursor:pointer;font-size:13px">
      Закрыть
    </button>
  </div>

  <div class="hdr">
    <div class="co-info">
      <div class="co-name">Жауапкершілігі шектеулі серіктестігі "Qareket Engineering"</div>
      <div>ҚР, 090000, Орал қ, Гагарин көшесі 5/4. БИН: 181140018370</div>
      <div>тел.: +7 (7112) 25-08-55, сот: +7 7023060710</div>
      <div>email: info@qareket-engineering.com</div>
    </div>
    <div class="logo">
      ${logoB64
        ? `<img src="${logoB64}" alt="Qareket Engineering"/>`
        : `<div style="font-size:14pt;font-weight:900;color:#1a3a5c;text-align:right">QAREKET<br/>ENGINEERING</div>`}
    </div>
  </div>

  <div class="doc-title">${proposal.proposalId}</div>

  <table>
    <thead>
      <tr>
        <th style="width:26px">№</th>
        <th>Catalog Description</th>
        <th style="width:64px">Link/Image</th>
        <th style="width:82px">Part Code</th>
        <th style="width:72px">Manufacturer</th>
        <th style="width:68px">Delivery time</th>
        <th style="width:38px">QTY</th>
        <th style="width:34px">UOM</th>
        <th style="width:82px">Unit price</th>
        <th style="width:90px">Total Price</th>
      </tr>
    </thead>
    <tbody>
      <tr class="cli-row">
        <td colspan="10">
          ${clientName}${clientPhone ? ' | Tel: ' + clientPhone : ''}${clientEmail ? ' | E-mail: ' + clientEmail : ''}${clientAddr ? ' | ' + clientAddr : ''}
        </td>
      </tr>
      ${itemRows}
    </tbody>
  </table>

  <table class="totals">
    ${discount > 0 ? `<tr><td>Скидка</td><td>-${fmtMoney(discount)}</td></tr>` : ''}
    ${taxAmt   > 0 ? `<tr><td>НДС</td><td>${fmtMoney(taxAmt)}</td></tr>` : ''}
    <tr class="grand"><td>Grand Total (${currency}):</td><td>${fmtMoney(grand)}</td></tr>
  </table>

  <hr/>

  <div class="notes">
    <div>Всего на сумму: ${fmtMoney(grand)} ${currency}</div>
    <div>Цены указаны в ${currency}${taxAmt > 0 ? ', с учётом НДС 16%' : ', без НДС'}</div>
    <br/>
    <div>Поставка товара осуществляется на условиях DDP РК</div>
    <div>Наличие товара на складе постоянно меняется. Резервирование происходит только после выставления счёта.</div>
    <div>Для расчёта времени доставки ориентируйтесь на "Срок поставки" в таблице.</div>
    <div>Коммерческое предложение действительно в течение 3-х дней</div>
    <div>Дата: ${date} г.${validUntil ? ' &nbsp;·&nbsp; Действительно до: ' + validUntil : ''}</div>
    ${proposal.notes ? `<br/><div>${proposal.notes}</div>` : ''}
  </div>
  <div class="contact">
    CRR: ${proposal.proposalId}${manager ? '<br/>Исп.: ' + manager : ''}
  </div>

</div>
</body>
</html>`;
}

async function generateProposalPDF(proposal) {
  const dir = path.join(__dirname, '../../uploads/proposals');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

  const filename = `${proposal.proposalId}_${Date.now()}.html`;
  const filepath = path.join(dir, filename);
  const html = buildProposalHtml(proposal);

  fs.writeFileSync(filepath, html, 'utf8');
  return { htmlUrl: `/uploads/proposals/${filename}`, pdfUrl: null };
}

module.exports = { generateProposalPDF, buildProposalHtml };
