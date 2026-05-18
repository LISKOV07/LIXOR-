const fs   = require('fs');
const path = require('path');

const LOGO_PATH = path.join(__dirname, '../../client/img/logo.png');
function toBase64Logo() {
  try { if (fs.existsSync(LOGO_PATH)) return 'data:image/png;base64,' + fs.readFileSync(LOGO_PATH).toString('base64'); } catch(e) {}
  return '';
}
function fmtMoney(n) { return (parseFloat(n)||0).toLocaleString('ru-RU',{minimumFractionDigits:2}); }
function fmtDate(d) { return d ? new Date(d).toLocaleDateString('ru-RU') : '—'; }

function buildReportHtml({ managers, bestManager, totals, from, to, generatedBy }) {
  const logo = toBase64Logo();
  const period = (from && to) ? `${fmtDate(from)} — ${fmtDate(to)}` : 'Весь период';
  const now = new Date().toLocaleString('ru-RU');
  const STATUS_COLORS = { 'Принято':'#22c55e','Отклонено':'#ef4444','Отправлено':'#3b82f6','Черновик':'#94a3b8' };

  const managerRows = managers.map((m, idx) => {
    const conv = m.proposals.sent > 0 ? Math.round(m.proposals.won / m.proposals.sent * 100) : 0;
    const isBest = bestManager && bestManager.manager._id?.toString() === m.manager._id?.toString();
    return `
      <tr class="${idx % 2 === 1 ? 'alt' : ''}${isBest ? ' best-row' : ''}">
        <td class="tc">${idx + 1}</td>
        <td>
          <strong>${m.manager.name}</strong>${isBest ? ' 🏆' : ''}
          ${m.manager.department ? `<br/><small>${m.manager.department}</small>` : ''}
        </td>
        <td class="tc">${m.proposals.total}</td>
        <td class="tc">${m.proposals.sent}</td>
        <td class="tc" style="color:#22c55e;font-weight:600">${m.proposals.won}</td>
        <td class="tc" style="color:#ef4444">${m.proposals.lost}</td>
        <td class="tc">${conv}%</td>
        <td class="tr">${fmtMoney(m.amounts.total)}</td>
        <td class="tr" style="color:#22c55e;font-weight:700">${fmtMoney(m.amounts.won)}</td>
        <td style="font-size:7pt">${m.clients.slice(0,5).join(', ')}${m.clients.length > 5 ? ` +${m.clients.length-5}` : ''}</td>
      </tr>
    `;
  }).join('');

  const detailRows = managers.flatMap(m =>
    m.items.map(p => `
      <tr>
        <td class="mono">${p.proposalId}</td>
        <td>${m.manager.name}</td>
        <td>${p.client}</td>
        <td style="max-width:180px">${p.title}</td>
        <td class="tc"><span style="background:${STATUS_COLORS[p.status]||'#94a3b8'}22;color:${STATUS_COLORS[p.status]||'#94a3b8'};padding:2px 7px;border-radius:4px;font-size:7.5pt">${p.status}</span></td>
        <td class="tr">${fmtMoney(p.total)} ${p.currency||'KZT'}</td>
        <td class="tc">${fmtDate(p.createdAt)}</td>
      </tr>`)
  ).join('');

  return `<!DOCTYPE html><html lang="ru"><head><meta charset="UTF-8"/>
<title>Отчёт по КП — Qareket Engineering</title>
<style>
  *{margin:0;padding:0;box-sizing:border-box}
  body{font-family:Arial,sans-serif;font-size:9pt;color:#1a1a2e;background:#fff}
  .page{padding:20px 24px;max-width:1100px;margin:0 auto}
  .hdr{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:14px;padding-bottom:12px;border-bottom:2px solid #1A3A5C}
  .co-info{font-size:7.5pt;color:#333;line-height:1.7} .co-name{font-weight:700;font-size:9pt;color:#1A3A5C}
  .logo img{max-height:50px;max-width:200px;object-fit:contain}
  .report-title{text-align:center;font-size:13pt;font-weight:700;color:#1A3A5C;margin:10px 0 4px}
  .report-sub{text-align:center;font-size:9pt;color:#555;margin-bottom:14px}
  .kpi-grid{display:grid;grid-template-columns:repeat(5,1fr);gap:10px;margin-bottom:16px}
  .kpi{background:#f0f7ff;border:1px solid #c8dce8;border-radius:8px;padding:10px 12px;text-align:center}
  .kpi-val{font-size:16pt;font-weight:700;color:#1A3A5C} .kpi-lbl{font-size:7pt;color:#555;margin-top:2px}
  .best-box{background:linear-gradient(135deg,#1A3A5C,#2a5a8c);color:#fff;border-radius:10px;padding:14px 18px;margin-bottom:16px;display:flex;align-items:center;gap:16px}
  .best-name{font-size:13pt;font-weight:700} .best-sub{font-size:8pt;opacity:.85;margin-top:3px}
  .trophy{font-size:28pt}
  h3{font-size:11pt;font-weight:700;color:#1A3A5C;margin:14px 0 8px;display:flex;align-items:center;gap:6px}
  table{width:100%;border-collapse:collapse;font-size:8pt;margin-bottom:16px}
  thead tr{background:#1A3A5C;color:#fff}
  th{padding:6px 5px;text-align:center;border:1px solid #1A3A5C;font-size:7.5pt}
  td{padding:5px 5px;border:1px solid #c8dce8;vertical-align:middle}
  .alt{background:#f7fbfd} .best-row{background:#fffbeb}
  .tc{text-align:center}.tr{text-align:right}.mono{font-family:monospace;font-size:7.5pt}
  .footer{margin-top:14px;padding-top:8px;border-top:1px solid #c8dce8;font-size:7.5pt;color:#888;display:flex;justify-content:space-between}
  .no-print{text-align:right;margin-bottom:12px}
  .no-print button{background:#1A3A5C;color:#fff;border:none;padding:7px 16px;border-radius:6px;cursor:pointer;font-size:12px;font-weight:600;margin-left:8px}
  .no-print button.sec{background:#eee;color:#333}
  @media print{.no-print{display:none!important} body{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
</style></head><body><div class="page">

<div class="no-print">
  <button class="sec" onclick="window.close()">Закрыть</button>
  <button onclick="window.print()">🖨️ Печать / PDF</button>
</div>

<div class="hdr">
  <div class="co-info">
    <div class="co-name">Жауапкершілігі шектеулі серіктестігі "Qareket Engineering"</div>
    <div>ҚР, 090000, Орал қ, Гагарин көшесі 5/4. БИН: 181140018370</div>
    <div>тел.: +7 (7112) 25-08-55 | email: info@qareket-engineering.com</div>
  </div>
  <div class="logo">${logo ? `<img src="${logo}"/>` : '<strong style="font-size:11pt;color:#1A3A5C">QAREKET ENGINEERING</strong>'}</div>
</div>

<div class="report-title">Отчёт по коммерческим предложениям</div>
<div class="report-sub">Период: ${period} &nbsp;·&nbsp; Сформирован: ${now}${generatedBy ? ` &nbsp;·&nbsp; ${generatedBy}` : ''}</div>

<!-- KPI -->
<div class="kpi-grid">
  <div class="kpi"><div class="kpi-val">${totals.proposals}</div><div class="kpi-lbl">Всего КП</div></div>
  <div class="kpi"><div class="kpi-val">${totals.sent}</div><div class="kpi-lbl">Отправлено</div></div>
  <div class="kpi"><div class="kpi-val" style="color:#22c55e">${totals.won}</div><div class="kpi-lbl">Принято</div></div>
  <div class="kpi"><div class="kpi-val">${fmtMoney(totals.amount/1000000)} млн</div><div class="kpi-lbl">Общая сумма КП</div></div>
  <div class="kpi"><div class="kpi-val" style="color:#22c55e">${fmtMoney(totals.wonAmount/1000000)} млн</div><div class="kpi-lbl">Принято на сумму</div></div>
</div>

${bestManager ? `
<div class="best-box">
  <div class="trophy">🏆</div>
  <div>
    <div class="best-name">${bestManager.manager.name}</div>
    <div class="best-sub">Лучший менеджер периода · Принятых КП: ${bestManager.proposals.won} · Сумма: ${fmtMoney(bestManager.amounts.won)} KZT · Клиентов: ${bestManager.clients.length}</div>
  </div>
</div>` : ''}

<!-- Сводная таблица по менеджерам -->
<h3>📊 Эффективность менеджеров</h3>
<table>
  <thead><tr>
    <th>#</th><th>Менеджер</th><th>Всего КП</th><th>Отправлено</th>
    <th>Принято</th><th>Отклонено</th><th>Конверсия</th>
    <th>Сумма КП (KZT)</th><th>Принято (KZT)</th><th>Клиенты</th>
  </tr></thead>
  <tbody>${managerRows}</tbody>
</table>

<!-- Детальный список -->
<h3>📋 Все коммерческие предложения</h3>
<table>
  <thead><tr>
    <th>№ КП</th><th>Менеджер</th><th>Клиент</th><th>Название</th>
    <th>Статус</th><th>Сумма</th><th>Дата</th>
  </tr></thead>
  <tbody>${detailRows}</tbody>
</table>

<div class="footer">
  <span>Qareket CRM by LIXOR</span>
  <span>Отчёт сформирован автоматически · ${now}</span>
</div>

</div></body></html>`;
}

async function generateReportHtml(data, query) {
  const dir = path.join(__dirname, '../../uploads/reports');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const filename = `report_proposals_${Date.now()}.html`;
  const html = buildReportHtml({ ...data, from: query.from, to: query.to });
  fs.writeFileSync(path.join(dir, filename), html, 'utf8');
  return { htmlUrl: `/uploads/reports/${filename}` };
}

module.exports = { generateReportHtml };
