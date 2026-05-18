/**
 * proposalExcel.js — генерация Excel КП через ExcelJS
 * ExcelJS — pure JS, без нативных зависимостей, работает везде
 */
const path = require('path');
const fs   = require('fs');

const LOGO_PATH = path.join(__dirname, '../../client/img/logo.png');

const DARK_BLUE  = '1A3A5C';
const LIGHT_BLUE = 'E8F4F8';
const ALT_ROW    = 'F7FBFD';
const BORDER_CLR = 'C8D8E8';

function fmtMoney(n) {
  return (parseFloat(n) || 0).toLocaleString('ru-RU', {
    minimumFractionDigits: 2, maximumFractionDigits: 2
  });
}

function thinBorder() {
  const s = { style: 'thin', color: { argb: 'FF' + BORDER_CLR } };
  return { top: s, left: s, bottom: s, right: s };
}

async function generateProposalExcel(proposal) {
  let ExcelJS;
  try { ExcelJS = require('exceljs'); }
  catch(e) { throw new Error('exceljs не установлен. Запустите npm install'); }

  const wb = new ExcelJS.Workbook();
  wb.creator  = 'Qareket Engineering CRM';
  wb.created  = new Date();

  const currency = proposal.currency || 'KZT';
  const client   = proposal.client || {};
  const items    = proposal.items  || [];
  const manager  = typeof proposal.manager === 'object' ? proposal.manager : {};
  const date     = new Date(proposal.createdAt || Date.now())
    .toLocaleDateString('ru-RU');

  const wsName = (proposal.proposalId || 'КП').slice(0, 31);
  const ws = wb.addWorksheet(wsName, {
    pageSetup: {
      paperSize: 9,           // A4
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 }
    },
    properties: { defaultRowHeight: 15 }
  });

  // ── Ширина колонок ────────────────────────────────────────────────
  ws.columns = [
    { key: 'num',   width: 5  },  // A - №
    { key: 'desc',  width: 55 },  // B - Описание
    { key: 'link',  width: 14 },  // C - Link/Image
    { key: 'part',  width: 14 },  // D - Part Code
    { key: 'manuf', width: 14 },  // E - Manufacturer
    { key: 'dtime', width: 13 },  // F - Delivery time
    { key: 'qty',   width: 8  },  // G - QTY
    { key: 'uom',   width: 7  },  // H - UOM
    { key: 'up',    width: 14 },  // I - Unit price
    { key: 'total', width: 16 },  // J - Total Price
  ];

  // ── Шапка компании (строки 1-4) ──────────────────────────────────
  for (let r = 1; r <= 4; r++) ws.getRow(r).height = 14;

  ws.mergeCells('A1:F4');
  const coCell = ws.getCell('A1');
  coCell.value = [
    'Жауапкершілігі шектеулі серіктестігі "Qareket Engineering"',
    'ҚР, 090000, Орал қ, Гагарин көшесі 5/4. БИН: 181140018370',
    'тел.: +7 (7112) 25-08-55, сот: +7 7023060710',
    'email: info@qareket-engineering.com'
  ].join('\n');
  coCell.font      = { name: 'Arial', size: 8, color: { argb: 'FF333333' } };
  coCell.alignment = { horizontal: 'left', vertical: 'top', wrapText: true };

  ws.mergeCells('G1:J4');
  const logoCell = ws.getCell('G1');
  if (fs.existsSync(LOGO_PATH)) {
    try {
      const logoId = wb.addImage({ filename: LOGO_PATH, extension: 'png' });
      ws.addImage(logoId, {
        tl: { col: 6, row: 0 },
        br: { col: 10, row: 4 },
        editAs: 'oneCell'
      });
      logoCell.value = '';
    } catch(e) {
      logoCell.value = 'QAREKET ENGINEERING';
      logoCell.font  = { name: 'Arial', size: 13, bold: true, color: { argb: 'FF' + DARK_BLUE } };
    }
  } else {
    logoCell.value = 'QAREKET ENGINEERING';
    logoCell.font  = { name: 'Arial', size: 13, bold: true, color: { argb: 'FF' + DARK_BLUE } };
  }
  logoCell.alignment = { horizontal: 'right', vertical: 'middle' };

  // ── Заголовок документа (строка 5) ───────────────────────────────
  ws.getRow(5).height = 20;
  ws.mergeCells('A5:J5');
  const titleCell = ws.getCell('A5');
  titleCell.value     = proposal.proposalId || '';
  titleCell.font      = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF' + DARK_BLUE } };
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };

  // ── Строка клиента (строка 6) ─────────────────────────────────────
  ws.getRow(6).height = 20;
  ws.mergeCells('A6:J6');
  const cliParts = [client.name || ''];
  if (client.phone) cliParts.push(`Tel: ${client.phone}`);
  if (client.email) cliParts.push(`E-mail: ${client.email}`);
  const addr = client.address || {};
  if (addr.city) cliParts.push(addr.city);
  const cliCell = ws.getCell('A6');
  cliCell.value     = cliParts.filter(Boolean).join(' | ');
  cliCell.font      = { name: 'Arial', size: 9, bold: true, color: { argb: 'FF' + DARK_BLUE } };
  cliCell.fill      = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + LIGHT_BLUE } };
  cliCell.alignment = { horizontal: 'center', vertical: 'middle' };
  cliCell.border    = thinBorder();

  // ── Заголовки таблицы (строка 7) ─────────────────────────────────
  ws.getRow(7).height = 28;
  const hdrLabels = ['№','Catalog Description','Link/Image','Part Code',
    'Manufacturer','Delivery time','QTY','UOM','Unit price','Total Price'];
  hdrLabels.forEach((lbl, i) => {
    const c = ws.getCell(7, i + 1);
    c.value     = lbl;
    c.font      = { name: 'Arial', size: 9, bold: true, color: { argb: 'FF' + 'FFFFFF' } };
    c.fill      = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + DARK_BLUE } };
    c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    c.border    = { top: { style:'thin', color:{ argb:'FF'+DARK_BLUE } }, bottom: { style:'thin', color:{ argb:'FF'+DARK_BLUE } }, left: { style:'thin', color:{ argb:'FF'+DARK_BLUE } }, right: { style:'thin', color:{ argb:'FF'+DARK_BLUE } } };
  });

  // ── Строки товаров ────────────────────────────────────────────────
  const DATA_START = 8;
  const moneyFmt   = '#,##0.00';

  items.forEach((item, idx) => {
    const row     = DATA_START + idx;
    const rowH    = Math.max(40, Math.min(80, Math.ceil((item.name || '').length / 3)));
    ws.getRow(row).height = rowH;

    const isAlt = idx % 2 === 1;
    const fillColor = isAlt ? ALT_ROW : 'FFFFFF';
    const fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + fillColor } };

    const qty   = parseFloat(item.quantity)  || 0;
    const up    = parseFloat(item.unitPrice) || 0;
    const total = parseFloat(item.total)     || qty * up;

    // A - №
    const cNum = ws.getCell(row, 1);
    cNum.value     = idx + 1;
    cNum.font      = { name: 'Arial', size: 9, bold: true };
    cNum.alignment = { horizontal: 'center', vertical: 'middle' };
    cNum.fill      = fill; cNum.border = thinBorder();

    // B - Описание
    const cDesc = ws.getCell(row, 2);
    cDesc.value     = item.name || '';
    cDesc.font      = { name: 'Arial', size: 8 };
    cDesc.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
    cDesc.fill      = fill; cDesc.border = thinBorder();

    // C - Link
    const cLink = ws.getCell(row, 3);
    if (item.url) {
      cLink.value = { text: item.url.slice(0, 50) + (item.url.length > 50 ? '…' : ''), hyperlink: item.url };
      cLink.font  = { name: 'Arial', size: 7, color: { argb: 'FF1A6DA8' }, underline: true };
    } else { cLink.value = ''; }
    cLink.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cLink.fill = fill; cLink.border = thinBorder();

    // D - Part Code
    const cPart = ws.getCell(row, 4);
    cPart.value     = item.partCode || '—';
    cPart.font      = { name: 'Courier New', size: 8 };
    cPart.alignment = { horizontal: 'center', vertical: 'middle' };
    cPart.fill = fill; cPart.border = thinBorder();

    // E - Manufacturer
    const cMnf = ws.getCell(row, 5);
    cMnf.value     = item.manufacturer || '—';
    cMnf.alignment = { horizontal: 'center', vertical: 'middle' };
    cMnf.fill = fill; cMnf.border = thinBorder();
    cMnf.font = { name: 'Arial', size: 9 };

    // F - Delivery
    const cDel = ws.getCell(row, 6);
    cDel.value     = item.deliveryTime || 'in stock';
    cDel.alignment = { horizontal: 'center', vertical: 'middle' };
    cDel.fill = fill; cDel.border = thinBorder();
    cDel.font = { name: 'Arial', size: 9 };

    // G - QTY
    const cQty = ws.getCell(row, 7);
    cQty.value     = qty;
    cQty.numFmt    = '#,##0.###';
    cQty.alignment = { horizontal: 'center', vertical: 'middle' };
    cQty.fill = fill; cQty.border = thinBorder();
    cQty.font = { name: 'Arial', size: 9 };

    // H - UOM
    const cUom = ws.getCell(row, 8);
    cUom.value     = item.unit || 'pcs';
    cUom.alignment = { horizontal: 'center', vertical: 'middle' };
    cUom.fill = fill; cUom.border = thinBorder();
    cUom.font = { name: 'Arial', size: 9 };

    // I - Unit price
    const cUp = ws.getCell(row, 9);
    cUp.value     = up;
    cUp.numFmt    = moneyFmt;
    cUp.alignment = { horizontal: 'right', vertical: 'middle' };
    cUp.fill = fill; cUp.border = thinBorder();
    cUp.font = { name: 'Arial', size: 9 };

    // J - Total
    const cTot = ws.getCell(row, 10);
    cTot.value     = total;
    cTot.numFmt    = moneyFmt;
    cTot.alignment = { horizontal: 'right', vertical: 'middle' };
    cTot.fill = fill; cTot.border = thinBorder();
    cTot.font = { name: 'Arial', size: 9, bold: true };
  });

  // ── Grand Total ───────────────────────────────────────────────────
  const totalRow = DATA_START + items.length;
  ws.getRow(totalRow).height = 22;
  ws.mergeCells(`A${totalRow}:I${totalRow}`);

  const gtLabel = ws.getCell(`A${totalRow}`);
  gtLabel.value     = `Grand Total (${currency}):`;
  gtLabel.font      = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
  gtLabel.fill      = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + DARK_BLUE } };
  gtLabel.alignment = { horizontal: 'right', vertical: 'middle' };

  const gtVal = ws.getCell(`J${totalRow}`);
  gtVal.value     = parseFloat(proposal.total) || 0;
  gtVal.numFmt    = moneyFmt;
  gtVal.font      = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
  gtVal.fill      = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + DARK_BLUE } };
  gtVal.alignment = { horizontal: 'right', vertical: 'middle' };

  // Скидка / НДС
  let extraRow = totalRow + 1;
  const discount = parseFloat(proposal.discount) || 0;
  const taxAmt   = parseFloat(proposal.tax)      || 0;

  if (discount > 0) {
    ws.getRow(extraRow).height = 16;
    ws.mergeCells(`A${extraRow}:I${extraRow}`);
    ws.getCell(`A${extraRow}`).value = 'Скидка:';
    ws.getCell(`A${extraRow}`).alignment = { horizontal: 'right' };
    ws.getCell(`J${extraRow}`).value  = -discount;
    ws.getCell(`J${extraRow}`).numFmt = moneyFmt;
    ws.getCell(`J${extraRow}`).alignment = { horizontal: 'right' };
    extraRow++;
  }
  if (taxAmt > 0) {
    ws.getRow(extraRow).height = 16;
    ws.mergeCells(`A${extraRow}:I${extraRow}`);
    ws.getCell(`A${extraRow}`).value = 'НДС:';
    ws.getCell(`A${extraRow}`).alignment = { horizontal: 'right' };
    ws.getCell(`J${extraRow}`).value  = taxAmt;
    ws.getCell(`J${extraRow}`).numFmt = moneyFmt;
    ws.getCell(`J${extraRow}`).alignment = { horizontal: 'right' };
    extraRow++;
  }

  // ── Примечания ────────────────────────────────────────────────────
  const noteRow   = extraRow + 1;
  const grand     = parseFloat(proposal.total) || 0;
  const manName   = manager.name  || '';
  const manPhone  = manager.phone || '';

  const notesText = [
    `Всего на сумму: ${fmtMoney(grand)} ${currency}`,
    `Цены указаны в ${currency}${taxAmt > 0 ? ', с учётом НДС 16%' : ', без НДС'}`,
    '',
    'Поставка товара осуществляется на условиях DDP РК',
    'Наличие товара на складе постоянно меняется. Резервирование происходит только после выставления счёта.',
    'Для расчёта времени доставки ориентируйтесь на "Срок поставки" в таблице.',
    'В случае поставки за пределы РК включает: экспортные таможенные процедуры, транспортировку.',
    'Коммерческое предложение действительно в течение 3-х дней',
    `Дата: ${date} г.`,
    ...(proposal.notes ? ['', proposal.notes] : [])
  ].join('\n');

  ws.mergeCells(`A${noteRow}:J${noteRow + 8}`);
  for (let r = noteRow; r <= noteRow + 8; r++) ws.getRow(r).height = 13;
  const noteCell     = ws.getCell(`A${noteRow}`);
  noteCell.value     = notesText;
  noteCell.font      = { name: 'Arial', size: 8, italic: true, color: { argb: 'FF444444' } };
  noteCell.alignment = { horizontal: 'left', vertical: 'top', wrapText: true };

  const contactRow   = noteRow + 10;
  ws.getRow(contactRow).height = 13;
  ws.getRow(contactRow + 1).height = 13;
  ws.getRow(contactRow + 2).height = 13;
  ws.mergeCells(`A${contactRow}:J${contactRow + 2}`);
  const contactText  = [
    `CRR: ${proposal.proposalId || ''}`,
    manName  ? `Исп.: ${manName}`   : '',
    manPhone ? `Моб.: ${manPhone}`  : ''
  ].filter(Boolean).join('\n');
  const contactCell     = ws.getCell(`A${contactRow}`);
  contactCell.value     = contactText;
  contactCell.font      = { name: 'Arial', size: 8, color: { argb: 'FF1A1A2E' } };
  contactCell.alignment = { horizontal: 'left', vertical: 'top', wrapText: true };

  // ── Заморозка и повтор заголовка ─────────────────────────────────
  ws.views = [{ state: 'frozen', ySplit: 7 }];
  ws.pageSetup.printTitlesRow = '7:7';

  // ── Сохраняем ────────────────────────────────────────────────────
  const dir      = path.join(__dirname, '../../uploads/proposals');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const filename = `${proposal.proposalId || 'KP'}_${Date.now()}.xlsx`;
  const filepath = path.join(dir, filename);

  await wb.xlsx.writeFile(filepath);
  return { xlsxUrl: `/uploads/proposals/${filename}` };
}

module.exports = { generateProposalExcel };
