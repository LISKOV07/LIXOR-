/* ============ QAREKET CRM — FULL APP v2 ============ */

const $ = (s, c = document) => c.querySelector(s);
const $$ = (s, c = document) => [...c.querySelectorAll(s)];

let currentUser = null;
let socket = null;
let charts = {};
let allUsers = []; // Кэш пользователей

/* =============== AUTH =============== */
async function initAuth() {
  const token = localStorage.getItem('qareket_token');

  if (!token) {
    showAuthScreen();
    return;
  }

  try {
    api.setToken(token);
    const res = await api.me();
    currentUser = res.user;

    // Загружаем список пользователей для смены ответственного
    const usersRes = await api.getUsers();
    allUsers = usersRes.data || [];

    showMainApp();
    initSocket();
    loadDashboard();
  } catch (err) {
    console.error('Auth error:', err);
    showAuthScreen();
  }
}

function showAuthScreen() {
  $('#authScreen').style.display = 'flex';
  $('#mainApp').style.display = 'none';
}

function showMainApp() {
  $('#authScreen').style.display = 'none';
  $('#mainApp').style.display = 'flex';

  $('#userName').textContent = currentUser.name;
  $('#userRole').textContent = getRoleName(currentUser.role);
  $('#userAvatar').src = currentUser.avatar || `https://ui-avatars.com/api/?name=${encodeURIComponent(currentUser.name)}&background=14b8a6&color=fff`;

  feather.replace();
}

function getRoleName(role) {
  const map = {
    admin: 'Администратор',
    coordinator: 'Координатор',
    manager: 'Менеджер',
    engineer: 'Инженер',
    accountant: 'Бухгалтер'
  };
  return map[role] || role;
}

$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = $('#loginEmail').value;
  const password = $('#loginPassword').value;

  try {
    const res = await api.login(email, password);
    api.setToken(res.token);
    currentUser = res.user;
    showMainApp();
    initSocket();
    loadDashboard();
    $('#loginError').textContent = '';
  } catch (err) {
    $('#loginError').textContent = err.message || 'Ошибка входа';
  }
});

$('#logoutBtn').addEventListener('click', () => {
  api.clearToken();
  if (socket) socket.disconnect();
  window.location.reload();
});

/* =============== SOCKET.IO =============== */
function initSocket() {
  if (socket) { try { socket.disconnect(); } catch(e) {} socket = null; }

  const token = localStorage.getItem('qareket_token');
  if (!token) { console.warn('initSocket: нет токена'); return; }

  socket = io(window.location.origin, {
    auth: { token },
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionAttempts: 10,
    reconnectionDelay: 2000,
    timeout: 10000
  });

  socket.on('connect', () => {
    console.log('✅ Socket подключён id:', socket.id);
    const dot = $('#syncStatusDot'); if (dot) dot.className = 'status-dot ok';
    const txt = $('#syncStatusText'); if (txt) txt.textContent = 'Online';
    const ss = $('#socketStatusText'); if (ss) ss.innerHTML = '🟢 Подключено — уведомления активны';
  });

  socket.on('connect_error', (err) => {
    console.error('❌ Socket ошибка:', err.message);
    const dot = $('#syncStatusDot'); if (dot) dot.className = 'status-dot';
    const ss = $('#socketStatusText'); if (ss) ss.innerHTML = '🔴 Нет связи: ' + err.message;
  });

  socket.on('new-lead', (data) => {
    toast('Новая заявка', data.message || data.title || '', 'info');
    updateBadge('navLeadBadge', +1);
    playNotifSound();
    addNotification({ title: 'Новая заявка', body: data.message || '', icon: 'inbox', color: '#14b8a6', type: 'lead' });
    if (currentView === 'dashboard') loadDashboard();
    if (currentView === 'leads') loadLeads();
  });

  socket.on('notification', (data) => {
    const typeMap = { assignment: 'info', task: 'warning', lead: 'info' };
    toast(data.title || 'Уведомление', data.body || '', typeMap[data.type] || 'info');
    updateBadge('notifDot', +1);
    addNotification({
      title: data.title || 'Уведомление',
      body: data.body || '',
      icon: data.icon || (data.type === 'task' ? 'check-square' : data.type === 'assignment' ? 'user-check' : 'bell'),
      color: data.color || '#14b8a6',
      type: data.type
    });
    playNotifSound();
    if (data.type === 'task' && currentView === 'tasks') loadTasks();
    if (data.type === 'assignment' && currentView === 'leads') loadLeads();
  });

  socket.on('activity', () => {
    if (currentView === 'dashboard') loadActivity();
  });

  socket.on('chat:message', (data) => {
    // Входящее сообщение — обновляем UI если мессенджер открыт
    if (currentView === 'messenger') {
      if (activeChatId === data.chatId) {
        appendChatMessage(data.message);
        markChatRead(data.chatId);
      } else {
        updateChatListUnread(data.chatId, +1);
        // Звук для входящего сообщения в другом чате
        playNotifSound();
      }
      refreshChatList();
    } else {
      // Мессенджер закрыт — показываем уведомление
      const senderName = data.message.sender?.name || 'Кто-то';
      const preview = data.message.text ? data.message.text.slice(0, 60) : '📎 Файл';
      toast(`💬 ${senderName}`, preview, 'info');
      updateBadge('messengerBadge', +1);
      addNotification({ title: `💬 ${senderName}`, body: preview, icon: 'message-circle', color: '#818cf8', type: 'chat' });
      playNotifSound();
    }
  });

  socket.on('chat:new-group', (data) => {
    toast('💬 Новый групповой чат', `Вас добавили в «${data.chat.name}»`, 'info');
    updateBadge('messengerBadge', +1);
    if (currentView === 'messenger') refreshChatList();
  });

  socket.on('chat:message-deleted', (data) => {
    if (currentView === 'messenger' && activeChatId === data.chatId) {
      const el = document.querySelector(`[data-msg-id="${data.messageId}"]`);
      if (el) el.innerHTML = '<span class="msg-deleted">Сообщение удалено</span>';
    }
  });

  socket.on('disconnect', (reason) => {
    console.log('Socket отключён:', reason);
    const dot = $('#syncStatusDot'); if (dot) dot.className = 'status-dot';
  });
}

/* =============== NAVIGATION =============== */
let currentView = 'dashboard';

function navigate(view) {
  currentView = view;
  $$('.nav-item').forEach(n => n.classList.toggle('active', n.dataset.view === view));

  switch(view) {
    case 'dashboard': loadDashboard(); break;
    case 'leads': loadLeads(); break;
    case 'proposals': loadProposals(); break;
    case 'clients': loadClients(); break;
    case 'products': loadProducts(); break;
    case 'tasks': loadTasks(); break;
    case 'mail': loadMail(); break;
    case 'settings': loadSettings(); break;
    case 'reports': loadReports(); break;
    case 'calendar': loadCalendar(); break;
    case 'messenger': loadMessenger(); break;
    case 'contacts': loadPersonalContacts(); break;
    default: renderStub(view);
  }

  window.scrollTo({ top: 0, behavior: 'smooth' });
}

$$('.nav-item').forEach(n => {
  n.addEventListener('click', (e) => {
    e.preventDefault();
    navigate(n.dataset.view);
  });
});

/* =============== THEME =============== */
$('#themeBtn').addEventListener('click', () => {
  const isLight = document.body.classList.toggle('theme-light');
  document.body.classList.toggle('theme-dark', !isLight);
  $('#themeIcon').setAttribute('data-feather', isLight ? 'sun' : 'moon');
  feather.replace();
  setTimeout(initCharts, 50);
});

$('#collapseBtn').addEventListener('click', () => {
  $('#sidebar').classList.toggle('collapsed');
});

/* =============== TOAST =============== */
function toast(title, sub = '', type = 'success') {
  const wrap = $('#toastWrap');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  const icon = type === 'success' ? 'check-circle' : type === 'warning' ? 'alert-triangle' : 'info';
  el.innerHTML = `<i data-feather="${icon}"></i><div class="toast-body"><div class="toast-title">${title}</div>${sub ? `<div class="toast-sub">${sub}</div>` : ''}</div>`;
  wrap.appendChild(el);
  feather.replace();
  setTimeout(() => { el.style.opacity = '0'; el.style.transform = 'translateX(20px)'; el.style.transition = '.3s'; }, 3800);
  setTimeout(() => el.remove(), 4200);
}

/* =============== BADGES =============== */
function updateBadge(id, delta) {
  const el = $(`#${id}`);
  if (!el) return;
  let val = parseInt(el.textContent) || 0;
  val = Math.max(0, val + delta);
  el.textContent = val;
  el.style.display = val > 0 ? 'flex' : 'none';
}

/* =============== NOTIFICATIONS =============== */
let notifications = [];
let notifSoundEnabled = true;

// Генерируем звук через Web Audio API — никаких файлов не нужно
function playNotifSound() {
  if (!notifSoundEnabled) return;
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(660, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.25, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + 0.35);
  } catch(e) {}
}

function addNotification(data) {
  notifications.unshift(data);
  renderNotifications();
}

function renderNotifications() {
  $('#notifList').innerHTML = notifications.slice(0, 10).map(n => `
    <li>
      <div class="np-ico" style="background:${n.color || '#0a66c2'}"><i data-feather="${n.icon || 'bell'}"></i></div>
      <div class="np-body"><div class="np-title">${n.title}</div><div class="np-sub">${n.body}</div></div>
    </li>
  `).join('');
  feather.replace();
}

$('#notifBtn').addEventListener('click', (e) => {
  e.stopPropagation();
  $('#notifPopup').classList.toggle('open');
});

document.addEventListener('click', (e) => {
  if (!e.target.closest('#notifPopup') && !e.target.closest('#notifBtn')) {
    $('#notifPopup').classList.remove('open');
  }
});

// Тест уведомления — для отладки
function testNotification() {
  const data = {
    title: '🔔 Тест уведомления',
    body: 'Если видишь это — колокольчик работает!',
    icon: 'bell',
    color: '#14b8a6',
    type: 'task'
  };
  updateBadge('notifDot', +1);
  addNotification(data);
  playNotifSound();
  toast(data.title, data.body, 'success');
}

function toggleNotifSound() {
  notifSoundEnabled = !notifSoundEnabled;
  const btn = $('#soundToggle');
  if (btn) {
    btn.classList.toggle('on', notifSoundEnabled);
    btn.innerHTML = `<i data-feather="${notifSoundEnabled ? 'volume-2' : 'volume-x'}" style="width:13px;height:13px"></i> Звук`;
    feather.replace();
  }
  // Тестовый звук при включении
  if (notifSoundEnabled) playNotifSound();
}

// Сброс бейджа при открытии нотификаций
$('#notifBtn').addEventListener('click', () => {
  setTimeout(() => {
    if ($('#notifPopup').classList.contains('open')) {
      const dot = $('#notifDot');
      if (dot) { dot.textContent = '0'; dot.style.display = 'none'; }
    }
  }, 300);
});

/* =============== MODALS =============== */
$$('[data-close]').forEach(b => b.addEventListener('click', () => {
  $$('.modal').forEach(m => m.classList.remove('open'));
}));

$$('.modal').forEach(m => m.addEventListener('click', (e) => {
  if (e.target === m) m.classList.remove('open');
}));

/* =============== DASHBOARD =============== */
async function loadDashboard() {
  try {
    const [stats, activities] = await Promise.all([
      api.getDashboardStats(),
      api.getDashboardActivities()
    ]);

    renderDashboard(stats);
    renderActivity(activities.data);
    initCharts(stats);
    loadCurrencyRates(); // Загружаем курсы валют
  } catch (err) {
    console.error('Dashboard error:', err);
    toast('Ошибка загрузки дашборда', err.message, 'warning');
  }
}

function renderDashboard(data) {
  const container = $('#viewsContainer');
  const kpi = { ...data.kpi, byStatus: data.stats || {} };

  container.innerHTML = `
    <section class="view active" data-view="dashboard">
      <div class="page-head">
        <div>
          <h1>Добро пожаловать, ${currentUser.name.split(' ')[0]}! 👋</h1>
          <p class="muted">Вот что происходит в Qareket Engineering сегодня.</p>
        </div>
        <div class="page-head-actions">
          <div class="date-pill"><i data-feather="calendar"></i> ${new Date().toLocaleDateString('ru-RU')}</div>
          <div class="filter-pill">Сегодня <i data-feather="chevron-down"></i></div>
        </div>
      </div>

      <div class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-top"><div class="kpi-icon teal"><i data-feather="inbox"></i></div><span class="kpi-label">Новые заявки</span></div>
          <div class="kpi-value">${kpi.new}</div>
          <div class="kpi-foot"><span class="up">+${Math.floor(kpi.new * 0.3)} с вчера</span><canvas class="spark" id="sp1"></canvas></div>
        </div>
        <div class="kpi-card">
          <div class="kpi-top"><div class="kpi-icon green"><i data-feather="users"></i></div><span class="kpi-label">В работе</span></div>
          <div class="kpi-value">${kpi.inProgress}</div>
          <div class="kpi-foot"><span class="up">+${Math.floor(kpi.inProgress * 0.2)} с вчера</span><canvas class="spark" id="sp2"></canvas></div>
        </div>
        <div class="kpi-card">
          <div class="kpi-top"><div class="kpi-icon orange"><i data-feather="file-text"></i></div><span class="kpi-label">КП в процессе</span></div>
          <div class="kpi-value">${kpi.pendingProposal}</div>
          <div class="kpi-foot"><span class="up">+${Math.floor(kpi.pendingProposal * 0.1)} с вчера</span><canvas class="spark" id="sp3"></canvas></div>
        </div>
        <div class="kpi-card">
          <div class="kpi-top"><div class="kpi-icon purple"><i data-feather="trending-up"></i></div><span class="kpi-label">Выручка (май)</span></div>
          <div class="kpi-value">${(kpi.revenue || 0).toLocaleString('ru-RU')} ₸</div>
          <div class="kpi-foot"><span class="up">+18% к апрелю</span><canvas class="spark" id="sp4"></canvas></div>
        </div>
      </div>

      <!-- Курсы валют -->
      <div class="currency-strip" id="currencyStrip">
        <div class="currency-loading"><i data-feather="loader"></i> Загрузка курсов...</div>
      </div>

      <div class="grid-2-1">
        <div class="panel">
          <div class="panel-head"><div class="panel-title">Последние заявки</div><button class="btn btn-ghost" onclick="navigate('leads')">Все заявки</button></div>
          <div class="table-wrap">
            <table class="data-table"><thead><tr><th>№</th><th>Тема</th><th>Клиент</th><th>Статус</th><th>Ответственный</th><th>Дата</th></tr></thead>
            <tbody>${(data.latest || []).map(l => `
              <tr>
                <td><a class="lead-id">#${l.leadId}</a></td>
                <td>${l.title}</td>
                <td>${l.clientName || (l.client?.name || '—')}</td>
                <td><span class="status" data-status="${l.status}">${l.status}</span></td>
                <td>${l.assignee ? `<span class="cell-user"><img src="${l.assignee.avatar || ''}"/>${l.assignee.name}</span>` : '<span class="muted">—</span>'}</td>
                <td><div class="cell-date">${new Date(l.createdAt).toLocaleString('ru-RU').slice(0, 16)}</div></td>
              </tr>
            `).join('')}</tbody></table>
          </div>
        </div>
        <div class="panel">
          <div class="panel-head"><div class="panel-title">Активность</div></div>
          <ul class="activity" id="activityFeed"></ul>
        </div>
      </div>

      <!-- Воронка + задачи -->
      <div class="grid-2-1" style="margin-top:0">
        <div class="panel">
          <div class="panel-head">
            <div class="panel-title">Воронка заявок</div>
            <button class="btn btn-ghost" onclick="navigate('leads')">Все заявки</button>
          </div>
          <div id="funnelWrap" style="display:flex;flex-direction:column;gap:8px;padding:4px 0">
            ${['Новая','В работе','Ожидает КП','Завершена','Отклонена'].map(s => {
              const cnt = kpi.byStatus?.[s] || 0;
              const total = kpi.total || 1;
              const pct = Math.round(cnt / total * 100);
              const colors = { 'Новая':'#60a5fa','В работе':'#14b8a6','Ожидает КП':'#f59e0b','Завершена':'#22c55e','Отклонена':'#ef4444' };
              const c = colors[s] || '#8a98b3';
              return cnt > 0 ? `<div>
                <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:3px">
                  <span>${s}</span><span style="font-weight:600">${cnt} (${pct}%)</span>
                </div>
                <div style="height:8px;background:var(--line);border-radius:4px">
                  <div style="height:8px;background:${c};border-radius:4px;width:${pct}%;transition:width .4s"></div>
                </div>
              </div>` : '';
            }).join('')}
          </div>
        </div>
        <div class="panel">
          <div class="panel-head"><div class="panel-title">Ближайшие задачи</div><button class="btn btn-ghost" onclick="navigate('tasks')">Все задачи</button></div>
          <ul class="task-list" id="taskListDash"></ul>
        </div>
      </div>
    </section>
  `;

  feather.replace();
}

function renderActivity(activities) {
  const feed = $('#activityFeed');
  if (!feed) return;

  feed.innerHTML = (activities || []).map(a => `
    <li>
      <div class="act-ico" style="background:${a.color || '#8a98b3'}"><i data-feather="${a.icon || 'activity'}"></i></div>
      <div class="act-body">
        <div class="act-title">${a.description}</div>
        <div class="act-sub">${a.userName || 'Система'} · ${new Date(a.createdAt).toLocaleString('ru-RU').slice(0, 16)}</div>
      </div>
      <div class="act-time">${new Date(a.createdAt).toLocaleTimeString('ru-RU', {hour:'2-digit', minute:'2-digit'})}</div>
    </li>
  `).join('');
  feather.replace();
}

/* =============== CHARTS =============== */
function initCharts(data) {
  Object.values(charts).forEach(c => c?.destroy?.());
  charts = {};
  const tc = getThemeColors();
  // Sparklines убраны — дашборд упрощён


}

function getThemeColors() {
  const dark = !document.body.classList.contains('theme-light');
  return {
    text: dark ? '#8a98b3' : '#5b6781',
    grid: dark ? '#1f2a44' : '#e6eaf2',
  };
}

/* =============== LEADS =============== */
async function loadLeads() {
  try {
    const res = await api.getLeads('?limit=50');
    renderLeadsView(res.data, res.stats);
  } catch (err) {
    toast('Ошибка загрузки заявок', err.message, 'warning');
  }
}

function renderLeadsView(leads, stats) {
  const container = $('#viewsContainer');

  container.innerHTML = `
    <section class="view active" data-view="leads">
      <div class="page-head">
        <div><h1>Заявки</h1><p class="muted">Все входящие запросы клиентов. Назначайте и меняйте ответственных.</p></div>
        <div class="page-head-actions">
          <button class="btn btn-ghost" id="fetchImapBtn"><i data-feather="download-cloud"></i> Проверить почту</button>
          <button class="btn btn-primary" id="newLeadBtn"><i data-feather="plus"></i> Новая заявка</button>
        </div>
      </div>
      <div class="filters-bar">
        <div class="filter-tabs" id="leadTabs">
          <button class="ft active" data-status="all">Все <b>${stats?.total || leads.length}</b></button>
          <button class="ft" data-status="Новая">Новые <b>${stats?.['Новая'] || 0}</b></button>
          <button class="ft" data-status="В работе">В работе <b>${stats?.['В работе'] || 0}</b></button>
          <button class="ft" data-status="Ожидает КП">Ожидают КП <b>${stats?.['Ожидает КП'] || 0}</b></button>
          <button class="ft" data-status="Завершена">Завершены <b>${stats?.['Завершена'] || 0}</b></button>
        </div>
        <input class="search-inline" placeholder="Поиск по заявкам..." id="leadSearch"/>
      </div>
      <div class="panel">
        <div class="table-wrap">
          <table class="data-table big" id="leadsTable">
            <thead><tr><th>№</th><th>Тема</th><th>Клиент</th><th>Источник</th><th>Статус</th><th>Ответственный</th><th>Сумма</th><th>Дата</th><th>Действия</th></tr></thead>
            <tbody>${leads.map(l => renderLeadRow(l)).join('')}</tbody>
          </table>
        </div>
      </div>
    </section>
  `;

  $('#newLeadBtn').addEventListener('click', () => $('#leadModal').classList.add('open'));

  $('#fetchImapBtn').addEventListener('click', async () => {
    try {
      const res = await api.fetchImap();
      toast(res.message, '', 'success');
      loadLeads();
    } catch (err) {
      toast('Ошибка', err.message, 'warning');
    }
  });

  $$('#leadTabs .ft').forEach(b => {
    b.addEventListener('click', () => filterLeads(b.dataset.status));
  });

  $('#leadSearch').addEventListener('input', (e) => {
    const q = e.target.value.toLowerCase();
    $$('#leadsTable tbody tr').forEach(row => {
      row.style.display = row.textContent.toLowerCase().includes(q) ? '' : 'none';
    });
  });

  feather.replace();
}

function renderLeadRow(l) {
  const assignee = l.assignee;
  const canManage = currentUser && ['admin','coordinator'].includes(currentUser.role);
  const sc = {'Новая':'#60a5fa','В работе':'#f59e0b','Ожидает КП':'#a78bfa','Завершена':'#22c55e','Отклонена':'#ef4444'}[l.status] || '#8a98b3';
  const ava = u => u.avatar || `https://ui-avatars.com/api/?name=${encodeURIComponent(u.name)}&background=14b8a6&color=fff&size=32`;

  return `<tr data-lead-id="${l._id}" class="lead-row" onclick="openLeadDetail('${l._id}')">
    <td onclick="event.stopPropagation()"><a class="lead-id" onclick="openLeadDetail('${l._id}');event.preventDefault()">#${l.leadId}</a></td>
    <td><b>${l.title}</b>${l.emailRef ? ' <span title="Есть письмо" style="color:var(--primary);font-size:11px;margin-left:4px">✉</span>' : ''}</td>
    <td>${l.clientName || (l.client?.name || '—')}</td>
    <td><span class="muted" style="font-size:12px">${l.source}</span></td>
    <td><span class="status-badge" style="background:${sc}22;color:${sc};font-size:11px;padding:2px 8px;border-radius:6px;font-weight:600">${l.status}</span></td>
    <td id="assignee-cell-${l._id}">
      ${assignee ? `<span class="cell-user"><img src="${ava(assignee)}" style="width:22px;height:22px;border-radius:50%;object-fit:cover;margin-right:5px"/>${assignee.name}</span>` : '<span class="muted">—</span>'}
    </td>
    <td>${l.sum ? l.sum.toLocaleString('ru-RU') + ' ₸' : '—'}</td>
    <td><div class="cell-date">${new Date(l.createdAt).toLocaleString('ru-RU').slice(0,16)}</div></td>
    <td onclick="event.stopPropagation()">
      ${canManage ? `<button class="row-action" title="Ответственный" onclick="openAssignModal('${l._id}','${l.leadId}')"><i data-feather="user-check" style="width:12px;height:12px"></i></button>` : ''}
      <button class="row-action" title="Создать КП" onclick="createProposalFromLead('${l._id}')"><i data-feather="file-text" style="width:12px;height:12px"></i></button>
      <button class="row-action" title="Архивировать" onclick="archiveLead('${l._id}','${l.leadId}');event.stopPropagation()"><i data-feather="archive" style="width:12px;height:12px"></i></button>
      <button class="row-action" title="Удалить" style="color:#ef4444" onclick="deleteLeadPrompt('${l._id}','${l.leadId}');event.stopPropagation()"><i data-feather="trash-2" style="width:12px;height:12px"></i></button>
    </td>
  </tr>`;
}


async function filterLeads(status) {
  $$('#leadTabs .ft').forEach(x => x.classList.remove('active'));
  $(`[data-status="${status}"]`).classList.add('active');

  try {
    const params = status === 'all' ? '' : `?status=${encodeURIComponent(status)}`;
    const res = await api.getLeads(params);
    $('#leadsTable tbody').innerHTML = res.data.map(l => renderLeadRow(l)).join('') || '<tr><td colspan="9" class="empty">Заявок не найдено</td></tr>';
    feather.replace();
  } catch (err) {
    toast('Ошибка фильтрации', err.message, 'warning');
  }
}

/* =============== LEAD ACTIONS =============== */
async function archiveLead(leadId, leadNum) {
  if (!confirm(`Архивировать заявку #${leadNum}?`)) return;
  try {
    await api.archiveLead(leadId);
    toast('Заявка архивирована', '#' + leadNum, 'success');
    loadLeads();
  } catch (err) { toast('Ошибка', err.message, 'warning'); }
}

async function deleteLeadPrompt(leadId, leadNum) {
  if (!confirm(`Удалить заявку #${leadNum}? Это действие необратимо.`)) return;
  try {
    await api.deleteLead(leadId);
    toast('Заявка удалена', '#' + leadNum, 'success');
    loadLeads();
  } catch (err) { toast('Ошибка', err.message, 'warning'); }
}

/* =============== LEAD DETAIL MODAL =============== */
async function openLeadDetail(leadId) {
  // Создаём слайд-панель справа
  document.getElementById('leadDetailPanel')?.remove();
  const panel = document.createElement('div');
  panel.id = 'leadDetailPanel';
  panel.className = 'side-panel';
  panel.innerHTML = '<div class="side-panel-inner"><div class="sp-loading"><i data-feather="loader"></i> Загрузка...</div></div>';
  document.body.appendChild(panel);
  feather.replace();
  // Анимация открытия
  requestAnimationFrame(() => panel.classList.add('open'));

  // Клик снаружи закрывает
  panel.addEventListener('click', e => { if (e.target === panel) closeLeadPanel(); });

  try {
    const res = await api.getLead(leadId);
    const l = res.data;
    const canManage = currentUser && ['admin','coordinator'].includes(currentUser.role);
    const sc = {'Новая':'#60a5fa','В работе':'#f59e0b','Ожидает КП':'#a78bfa','Завершена':'#22c55e','Отклонена':'#ef4444'}[l.status] || '#8a98b3';

    // Получаем письмо если есть
    let emailHtml = '';
    if (l.emailRef) {
      try {
        const emailRes = await api.getEmail(typeof l.emailRef === 'object' ? l.emailRef._id : l.emailRef);
        const em = emailRes.data;
        const bodyText = (em.bodyText || em.body || '').replace(/<[^>]+>/g, '').substring(0, 800);
        emailHtml = `
          <div class="sp-section">
            <div class="sp-section-title"><i data-feather="mail"></i> Исходное письмо</div>
            <div class="sp-email-card">
              <div class="sp-email-meta">
                <b>${em.fromName || em.from}</b>
                <span class="muted">${new Date(em.date).toLocaleString('ru-RU')}</span>
              </div>
              <div class="sp-email-subject">${em.subject}</div>
              <div class="sp-email-body">${bodyText}${bodyText.length >= 800 ? '…' : ''}</div>
              <div style="display:flex;gap:8px;margin-top:10px">
                <button class="btn btn-primary" style="font-size:12px" onclick="openReplyModal('${em._id}')"><i data-feather="corner-up-left"></i> Ответить</button>
                <button class="btn" style="font-size:12px" onclick="openEmail('${em._id}');navigate('mail')"><i data-feather="external-link"></i> Открыть в Почте</button>
              </div>
            </div>
          </div>`;
      } catch (e) {}
    }

    // Привязанная переписка (linkedEmails)
    let linkedEmailsHtml = '';
    if (l.linkedEmails && l.linkedEmails.length > 0) {
      const linked = [];
      for (const eRef of l.linkedEmails) {
        try {
          const eId = typeof eRef === 'object' ? eRef._id : eRef;
          const er = await api.getEmail(eId);
          linked.push(er.data);
        } catch(e) {}
      }
      if (linked.length > 0) {
        linkedEmailsHtml = `
          <div class="sp-section">
            <div class="sp-section-title" style="display:flex;align-items:center;justify-content:space-between">
              <span><i data-feather="link"></i> Переписка (${linked.length})</span>
              <button class="btn btn-ghost" style="font-size:11px" onclick="openLinkEmailsModal('${l._id}')"><i data-feather="plus"></i> Добавить</button>
            </div>
            <div class="linked-emails-list">
              ${linked.map(em => {
                const preview = (em.bodyText || em.body || '').replace(/<[^>]+>/g,'').slice(0,100);
                const dt = new Date(em.date).toLocaleDateString('ru-RU',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'});
                return `<div class="linked-email-card">
                  <div class="linked-email-card-head">
                    <div class="linked-email-from"><i data-feather="user" style="width:11px;height:11px"></i> ${em.fromName||em.from||'?'}</div>
                    <div class="linked-email-date">${dt}</div>
                    <button class="icon-btn" style="color:#ef4444;margin-left:6px" title="Отвязать" onclick="unlinkEmail('${l._id}','${em._id}')"><i data-feather="x" style="width:12px;height:12px"></i></button>
                  </div>
                  <div class="linked-email-subject">${em.subject||'(Без темы)'}</div>
                  <div class="linked-email-preview">${preview}${preview.length>=100?'…':''}</div>
                  <div style="display:flex;gap:6px;margin-top:8px">
                    <button class="btn btn-ghost" style="font-size:11px" onclick="openReplyModal('${em._id}')"><i data-feather="corner-up-left"></i> Ответить</button>
                    <button class="btn btn-ghost" style="font-size:11px" onclick="openEmail('${em._id}');navigate('mail')"><i data-feather="external-link"></i> Открыть</button>
                  </div>
                </div>`;
              }).join('')}
            </div>
          </div>`;
      }
    }

    // Timeline/комментарии
    const timelineHtml = (l.timeline || []).slice().reverse().map(t => {
      const isComment = t.action === 'comment';
      const user = t.user;
      const ava = user?.avatar || (user?.name ? `https://ui-avatars.com/api/?name=${encodeURIComponent(user.name)}&background=14b8a6&color=fff&size=32` : '');
      return `<div class="sp-timeline-item ${isComment ? 'comment' : ''}">
        ${ava ? `<img class="sp-tl-ava" src="${ava}"/>` : '<div class="sp-tl-dot"></div>'}
        <div class="sp-tl-body">
          ${user ? `<span class="sp-tl-author">${user.name}</span> ` : ''}
          <span class="sp-tl-text">${t.note || t.action}</span>
          <span class="sp-tl-time">${new Date(t.timestamp).toLocaleString('ru-RU')}</span>
        </div>
      </div>`;
    }).join('');

    panel.querySelector('.side-panel-inner').innerHTML = `
      <div class="sp-header">
        <div>
          <div style="font-size:12px;color:var(--muted);margin-bottom:4px">#${l.leadId} · ${l.source}</div>
          <h2 style="margin:0;font-size:18px">${l.title}</h2>
        </div>
        <button class="icon-btn" onclick="closeLeadPanel()"><i data-feather="x"></i></button>
      </div>

      <div class="sp-badges">
        <span class="status-badge" style="background:${sc}22;color:${sc}">${l.status}</span>
        ${l.sum ? `<span class="status-badge" style="background:rgba(34,197,94,.1);color:#22c55e">${l.sum.toLocaleString('ru-RU')} ₸</span>` : ''}
        ${l.deadline ? `<span class="status-badge" style="background:rgba(239,68,68,.1);color:#ef4444">⏰ ${new Date(l.deadline).toLocaleDateString('ru-RU')}</span>` : ''}
      </div>

      <div class="sp-actions">
        ${canManage ? `<button class="btn btn-primary" onclick="openAssignModal('${l._id}','${l.leadId}')"><i data-feather="user-check"></i> Ответственный</button>` : ''}
        <button class="btn" onclick="createProposalFromLead('${l._id}')"><i data-feather="file-text"></i> Создать КП</button>
        <button class="btn" onclick="openAttachEmailModal('${l._id}')"><i data-feather="mail"></i> Прикрепить письмо</button>
        <button class="btn" style="background:rgba(129,140,248,.12);color:#818cf8;border-color:#818cf8" onclick="openLinkEmailsModal('${l._id}')"><i data-feather="link"></i> Переписка</button>
        <button class="btn btn-ghost" onclick="archiveLead('${l._id}','${l.leadId}')"><i data-feather="archive"></i></button>
        <button class="btn btn-ghost" style="color:#ef4444" onclick="deleteLeadPrompt('${l._id}','${l.leadId}')"><i data-feather="trash-2"></i></button>
      </div>

      <div class="sp-body">
        <div class="sp-section">
          <div class="sp-section-title"><i data-feather="info"></i> Основное</div>
          <div class="sp-grid2">
            <div><div class="sp-label">Клиент</div><div>${l.clientName || l.client?.name || '—'}</div></div>
            <div><div class="sp-label">Ответственный</div><div>${l.assignee ? `<img src="${l.assignee.avatar || `https://ui-avatars.com/api/?name=${encodeURIComponent(l.assignee.name)}&background=14b8a6&color=fff&size=32`}" style="width:20px;height:20px;border-radius:50%;vertical-align:middle;margin-right:4px"/>${l.assignee.name}` : '<span class="muted">Не назначен</span>'}</div></div>
            <div><div class="sp-label">Приоритет</div><div>${l.priority}</div></div>
            <div><div class="sp-label">Создана</div><div>${new Date(l.createdAt).toLocaleString('ru-RU')}</div></div>
          </div>
          ${l.description ? `<div style="margin-top:10px;font-size:14px;line-height:1.6;color:var(--text)">${l.description}</div>` : ''}
        </div>

        ${emailHtml}

        ${linkedEmailsHtml}

        <div class="sp-section">
          <div class="sp-section-title"><i data-feather="message-circle"></i> Комментарии и история</div>
          <div class="sp-comment-form">
            <textarea id="leadCommentInput" class="sp-comment-ta" rows="2" placeholder="Добавьте комментарий..."></textarea>
            <button class="btn btn-primary" style="font-size:13px" onclick="addLeadComment('${l._id}')"><i data-feather="send"></i> Отправить</button>
          </div>
          <div class="sp-timeline" id="leadTimeline">${timelineHtml || '<div class="muted" style="padding:12px">Нет событий</div>'}</div>
        </div>
      </div>
    `;
    feather.replace();
  } catch (err) {
    panel.querySelector('.side-panel-inner').innerHTML = `<div class="sp-loading" style="color:#ef4444"><i data-feather="alert-circle"></i> ${err.message}</div>`;
    feather.replace();
  }
}

function closeLeadPanel() {
  const p = document.getElementById('leadDetailPanel');
  if (!p) return;
  p.classList.remove('open');
  setTimeout(() => p.remove(), 300);
}

async function addLeadComment(leadId) {
  const ta = document.getElementById('leadCommentInput');
  const text = ta?.value.trim();
  if (!text) return;
  try {
    const res = await api.addLeadComment(leadId, text);
    ta.value = '';
    // Перерендерить timeline
    const tl = document.getElementById('leadTimeline');
    if (tl) {
      const items = (res.data.timeline || []).slice().reverse().map(t => {
        const isComment = t.action === 'comment';
        const user = t.user;
        const ava = user?.avatar || (user?.name ? `https://ui-avatars.com/api/?name=${encodeURIComponent(user.name)}&background=14b8a6&color=fff&size=32` : '');
        return `<div class="sp-timeline-item ${isComment ? 'comment' : ''}">
          ${ava ? `<img class="sp-tl-ava" src="${ava}"/>` : '<div class="sp-tl-dot"></div>'}
          <div class="sp-tl-body">
            ${user ? `<span class="sp-tl-author">${user.name}</span> ` : ''}
            <span class="sp-tl-text">${t.note || t.action}</span>
            <span class="sp-tl-time">${new Date(t.timestamp).toLocaleString('ru-RU')}</span>
          </div>
        </div>`;
      }).join('');
      tl.innerHTML = items;
      feather.replace();
    }
    toast('Комментарий добавлен', '', 'success');
  } catch (err) { toast('Ошибка', err.message, 'warning'); }
}

async function openAttachEmailModal(leadId) {
  let emails = [];
  try {
    const res = await api.getEmails();
    emails = res.data || [];
  } catch (e) {}

  const modal = document.createElement('div');
  modal.className = 'modal open';
  modal.id = 'attachEmailModal';
  modal.innerHTML = `
    <div class="modal-card">
      <div class="modal-head">
        <h3><i data-feather="mail"></i> Прикрепить письмо к заявке</h3>
        <button class="icon-btn" onclick="document.getElementById('attachEmailModal').remove()"><i data-feather="x"></i></button>
      </div>
      <div class="modal-body">
        <input class="search-inline" id="attachEmailSearch" placeholder="Поиск по письмам..." style="margin-bottom:10px"/>
        <div class="attach-email-list" id="attachEmailList">
          ${emails.map(e => `
            <div class="attach-email-item" data-email-id="${e._id}" onclick="selectAttachEmail(this)">
              <div style="font-weight:600;font-size:13px">${e.fromName || e.from}</div>
              <div style="font-size:13px">${e.subject}</div>
              <div style="font-size:11px;color:var(--muted)">${new Date(e.date).toLocaleString('ru-RU')}</div>
            </div>
          `).join('')}
        </div>
      </div>
      <div class="modal-foot">
        <button class="btn btn-ghost" onclick="document.getElementById('attachEmailModal').remove()">Отмена</button>
        <button class="btn btn-primary" id="confirmAttachEmail"><i data-feather="link"></i> Прикрепить</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
  feather.replace();

  document.getElementById('attachEmailSearch').addEventListener('input', e => {
    const q = e.target.value.toLowerCase();
    document.querySelectorAll('.attach-email-item').forEach(item => {
      item.style.display = item.textContent.toLowerCase().includes(q) ? '' : 'none';
    });
  });

  document.getElementById('confirmAttachEmail').addEventListener('click', async () => {
    const sel = document.querySelector('.attach-email-item.selected');
    if (!sel) { toast('Выберите письмо', '', 'warning'); return; }
    try {
      await api.attachEmailToLead(leadId, sel.dataset.emailId);
      document.getElementById('attachEmailModal').remove();
      toast('Письмо прикреплено', '', 'success');
      openLeadDetail(leadId);
    } catch (err) { toast('Ошибка', err.message, 'warning'); }
  });
}

function selectAttachEmail(el) {
  document.querySelectorAll('.attach-email-item').forEach(x => x.classList.remove('selected'));
  el.classList.add('selected');
}

/* =============== ASSIGN / REASSIGN MODAL =============== */
let assignTargetId = null;
let currentAssigneeId = null;

// Назначить (первый раз)
async function openAssignModal(leadId, leadNum) {
  assignTargetId = leadId;
  currentAssigneeId = null;
  $('#assignLeadId').textContent = '#' + leadNum;
  $('#assignModalTitle').textContent = 'Назначить ответственного';
  renderUserPicker(null);
  $('#assignModal').classList.add('open');
}

// Сменить (уже есть ответственный)
async function openReassignModal(leadId, leadNum, currentId) {
  assignTargetId = leadId;
  currentAssigneeId = currentId;
  $('#assignLeadId').textContent = '#' + leadNum;
  $('#assignModalTitle').textContent = 'Сменить ответственного';
  renderUserPicker(currentId);
  $('#assignModal').classList.add('open');
}

function renderUserPicker(excludeId) {
  const users = allUsers.filter(u => u._id !== excludeId && u.isActive);

  $('#usersPick').innerHTML = users.map(u => `
    <li data-user="${u._id}">
      <img src="${u.avatar || `https://ui-avatars.com/api/?name=${encodeURIComponent(u.name)}&background=14b8a6&color=fff`}"/>
      <div><b>${u.name}</b><span>${getRoleName(u.role)}</span></div>
    </li>
  `).join('');

  $$('#usersPick li').forEach(li => {
    li.addEventListener('click', () => {
      $$('#usersPick li').forEach(x => x.classList.remove('selected'));
      li.classList.add('selected');
    });
  });
}

$('#assignConfirm').addEventListener('click', async () => {
  const selected = $('#usersPick li.selected');
  if (!selected) { toast('Выберите сотрудника', '', 'warning'); return; }

  try {
    const res = await api.assignLead(assignTargetId, selected.dataset.user);
    $('#assignModal').classList.remove('open');
    toast(
      currentAssigneeId ? 'Ответственный изменён' : 'Ответственный назначен',
      res.data.assignee?.name || '',
      'success'
    );
    loadLeads();
  } catch (err) {
    toast('Ошибка', err.message, 'warning');
  }
});

/* =============== NEW LEAD =============== */
$('#createLeadConfirm').addEventListener('click', async () => {
  const title = $('#newLeadTitle').value.trim();
  const client = $('#newLeadClient').value.trim();
  if (!title || !client) { toast('Заполните тему и клиента', '', 'warning'); return; }

  try {
    await api.createLead({
      title,
      client,
      source: $('#newLeadSrc').value,
      description: $('#newLeadDesc').value
    });
    $('#leadModal').classList.remove('open');
    toast('Заявка создана', '', 'success');
    loadLeads();
  } catch (err) {
    toast('Ошибка создания', err.message, 'warning');
  }
});

/* =============== CLIENTS =============== */
async function loadClients() {
  try {
    const res = await api.getClients('?limit=50');
    renderClientsView(res.data, res.stats);
  } catch (err) {
    toast('Ошибка загрузки клиентов', err.message, 'warning');
  }
}

function renderClientsView(clients, stats) {
  const container = $('#viewsContainer');

  container.innerHTML = `
    <section class="view active" data-view="clients">
      <div class="page-head">
        <div>
          <h1>Клиенты</h1>
          <p class="muted">Всего: ${stats?.total || clients.length} · Активных: ${stats?.byStatus?.active || 0} · VIP: ${stats?.byStatus?.vip || 0}</p>
        </div>
        <div class="page-head-actions">
          <input class="search-inline" placeholder="Поиск клиента..." id="clientSearch" style="min-width:200px"/>
          <button class="btn btn-primary" id="newClientBtn"><i data-feather="plus"></i> Добавить клиента</button>
        </div>
      </div>

      <div class="filters-bar" style="margin-bottom:18px">
        <div class="filter-tabs">
          <button class="ft active" data-status="all">Все <b>${stats?.total || clients.length}</b></button>
          <button class="ft" data-status="active">Активные <b>${stats?.byStatus?.active || 0}</b></button>
          <button class="ft" data-status="vip">VIP <b>${stats?.byStatus?.vip || 0}</b></button>
          <button class="ft" data-status="potential">Потенциальные <b>${stats?.byStatus?.potential || 0}</b></button>
          <button class="ft" data-status="inactive">Неактивные <b>${stats?.byStatus?.inactive || 0}</b></button>
        </div>
      </div>

      <div class="cards-grid" id="clientsGrid">${clients.map(c => renderClientCard(c)).join('')}</div>
    </section>
  `;

  $('#newClientBtn').addEventListener('click', () => openClientModal());

  $('#clientSearch').addEventListener('input', (e) => {
    const q = e.target.value.toLowerCase();
    $$('.client-card').forEach(card => {
      card.style.display = card.textContent.toLowerCase().includes(q) ? '' : 'none';
    });
  });

  $$('[data-status]').forEach(b => {
    if (b.closest('.filter-tabs')) {
      b.addEventListener('click', () => filterClients(b.dataset.status));
    }
  });

  feather.replace();
}

function renderClientCard(c) {
  const initials = c.name.match(/"([^"]+)"/)?.[1]?.charAt(0) || c.name.charAt(0);
  const statusColors = { active: '#22c55e', vip: '#f59e0b', potential: '#60a5fa', inactive: '#8a98b3', blacklist: '#ef4444' };
  const statusLabels = { active: 'Активен', vip: 'VIP', potential: 'Потенциал', inactive: 'Неактивен', blacklist: 'Чёрный список' };

  return `
    <div class="client-card" data-client-id="${c._id}" style="cursor:pointer" onclick="openClientDetail('${c._id}')">
      <div class="cc-head">
        <div class="cc-logo" style="background:${c.color}">${initials}</div>
        <div style="flex:1">
          <div class="cc-name">${c.name}</div>
          <div style="display:flex;gap:8px;align-items:center;margin-top:4px">
            <span class="cc-bin">БИН: ${c.bin || '—'}</span>
            <span style="font-size:10px;padding:2px 8px;border-radius:10px;background:${statusColors[c.status] || '#8a98b3'}22;color:${statusColors[c.status] || '#8a98b3'}">${statusLabels[c.status] || c.status}</span>
          </div>
        </div>
      </div>
      <div class="muted" style="font-size:12px;margin-bottom:8px">${c.industry || '—'} ${c.city ? '· ' + c.city : ''}</div>

      ${c.contacts?.length > 0 ? `
        <div style="font-size:12px;color:var(--muted);margin-bottom:8px">
          <i data-feather="user" style="width:12px;height:12px"></i> ${c.contacts[0].name} ${c.contacts[0].position ? '(' + c.contacts[0].position + ')' : ''}
        </div>
      ` : ''}

      <div class="cc-stats">
        <div><b>${c.stats?.totalLeads || 0}</b>Заявок</div>
        <div><b>${c.stats?.totalProposals || 0}</b>КП</div>
        <div><b>${(c.stats?.totalRevenue || 0).toLocaleString('ru-RU')} ₸</b>Оборот</div>
      </div>
    </div>
  `;
}

async function filterClients(status) {
  $$('.filter-tabs .ft').forEach(x => x.classList.remove('active'));
  $(`.filter-tabs [data-status="${status}"]`).classList.add('active');

  try {
    const params = status === 'all' ? '?limit=50' : `?status=${status}&limit=50`;
    const res = await api.getClients(params);
    $('#clientsGrid').innerHTML = res.data.map(c => renderClientCard(c)).join('');
    feather.replace();
  } catch (err) {
    toast('Ошибка фильтрации', err.message, 'warning');
  }
}

/* =============== CLIENT DETAIL MODAL =============== */
async function openClientDetail(clientId) {
  try {
    const res = await api.getClient(clientId);
    const { client, leads, proposals, summary } = res.data;
    const canManage = currentUser && ['admin', 'coordinator'].includes(currentUser.role);
    const statusColors = { active: '#22c55e', vip: '#f59e0b', potential: '#60a5fa', inactive: '#8a98b3', blacklist: '#ef4444' };
    const statusLabels = { active: 'Активен', vip: 'VIP', potential: 'Потенциал', inactive: 'Неактивен', blacklist: 'Чёрный список' };

    document.getElementById('clientDetailModal')?.remove();
    const modal = document.createElement('div');
    modal.className = 'modal open';
    modal.id = 'clientDetailModal';
    modal.innerHTML = `
      <div class="modal-card xl">
        <div class="modal-head">
          <div>
            <h3 style="margin:0">${client.name}</h3>
            <div style="font-size:12px;color:var(--muted);margin-top:2px">${client.industry || ''} ${client.address?.city ? '· ' + client.address.city : ''}</div>
          </div>
          <div style="display:flex;gap:8px;align-items:center">
            ${canManage ? `
              <button class="btn btn-ghost" style="font-size:12px" onclick="openClientEditModal('${client._id}')"><i data-feather="edit-2"></i> Редактировать</button>
              <button class="btn btn-ghost" style="font-size:12px;color:#ef4444;border-color:#ef4444" onclick="deleteClientPrompt('${client._id}','${client.name.replace(/'/g,"\\'") }')"><i data-feather="trash-2"></i></button>
            ` : ''}
            <button class="icon-btn" onclick="document.getElementById('clientDetailModal').remove()"><i data-feather="x"></i></button>
          </div>
        </div>
        <div class="modal-body">
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:24px">
            <div>
              <h4 style="margin-bottom:12px;font-size:13px;text-transform:uppercase;letter-spacing:.05em;color:var(--muted)">Основная информация</h4>
              <div style="display:flex;flex-direction:column;gap:10px;font-size:14px">
                <div style="display:flex;justify-content:space-between"><span class="muted">БИН</span><b>${client.bin || '—'}</b></div>
                <div style="display:flex;justify-content:space-between"><span class="muted">Отрасль</span><b>${client.industry || '—'}</b></div>
                <div style="display:flex;justify-content:space-between"><span class="muted">Email</span><b>${client.email || '—'}</b></div>
                <div style="display:flex;justify-content:space-between"><span class="muted">Телефон</span><b>${client.phone || '—'}</b></div>
                <div style="display:flex;justify-content:space-between"><span class="muted">Город</span><b>${client.address?.city || '—'}</b></div>
                <div style="display:flex;justify-content:space-between"><span class="muted">Статус</span><span class="status-badge" style="background:${statusColors[client.status] || '#8a98b3'}22;color:${statusColors[client.status] || '#8a98b3'}">${statusLabels[client.status] || client.status}</span></div>
              </div>

              <h4 style="margin:20px 0 12px;font-size:13px;text-transform:uppercase;letter-spacing:.05em;color:var(--muted)">Контактные лица</h4>
              ${(client.contacts || []).map(contact => `
                <div style="background:var(--panel-2);border:1px solid var(--line);border-radius:8px;padding:12px;margin-bottom:8px">
                  <div style="font-weight:600">${contact.name}</div>
                  <div style="font-size:12px;color:var(--muted)">${contact.position || ''}</div>
                  <div style="font-size:12px;margin-top:4px;display:flex;gap:14px">
                    ${contact.email ? `<span>✉ ${contact.email}</span>` : ''}
                    ${contact.phone ? `<span>📞 ${contact.phone}</span>` : ''}
                  </div>
                </div>
              `).join('') || '<p class="muted" style="font-size:13px">Нет контактных лиц</p>'}
            </div>

            <div>
              <h4 style="margin-bottom:12px;font-size:13px;text-transform:uppercase;letter-spacing:.05em;color:var(--muted)">Статистика</h4>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:20px">
                <div style="background:var(--panel-2);border:1px solid var(--line);border-radius:10px;padding:14px;text-align:center">
                  <div style="font-size:24px;font-weight:800;color:var(--primary)">${summary.totalLeads}</div>
                  <div style="font-size:12px;color:var(--muted)">Заявок</div>
                </div>
                <div style="background:var(--panel-2);border:1px solid var(--line);border-radius:10px;padding:14px;text-align:center">
                  <div style="font-size:24px;font-weight:800;color:#22c55e">${summary.totalProposals}</div>
                  <div style="font-size:12px;color:var(--muted)">КП</div>
                </div>
              </div>

              <h4 style="margin-bottom:12px;font-size:13px;text-transform:uppercase;letter-spacing:.05em;color:var(--muted)">Последние заявки</h4>
              ${(leads || []).slice(0, 6).map(l => `
                <div style="padding:8px 0;border-bottom:1px solid var(--line);font-size:13px;cursor:pointer" onclick="document.getElementById('clientDetailModal').remove();openLeadDetail('${l._id}')">
                  <div style="font-weight:500">${l.title}</div>
                  <div style="font-size:11px;color:var(--muted)">#${l.leadId} · ${l.status} · ${new Date(l.createdAt).toLocaleDateString('ru-RU')}</div>
                </div>
              `).join('') || '<p class="muted" style="font-size:13px">Нет заявок</p>'}
            </div>
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(modal);
    feather.replace();
  } catch (err) {
    toast('Ошибка загрузки клиента', err.message, 'warning');
  }
}

async function openClientEditModal(clientId) {
  let client;
  try {
    const res = await api.getClient(clientId);
    client = res.data.client;
  } catch (err) { toast('Ошибка', err.message, 'warning'); return; }

  document.getElementById('clientEditModal')?.remove();
  const modal = document.createElement('div');
  modal.className = 'modal open';
  modal.id = 'clientEditModal';
  modal.innerHTML = `
    <div class="modal-card">
      <div class="modal-head">
        <h3>Редактировать клиента</h3>
        <button class="icon-btn" onclick="document.getElementById('clientEditModal').remove()"><i data-feather="x"></i></button>
      </div>
      <div class="modal-body">
        <div class="form">
          <label>Название компании *<input id="editClientName" value="${client.name}"/></label>
          <div class="row">
            <label>БИН<input id="editClientBin" value="${client.bin || ''}"/></label>
            <label>Отрасль<input id="editClientIndustry" value="${client.industry || ''}"/></label>
          </div>
          <div class="row">
            <label>Email<input id="editClientEmail" type="email" value="${client.email || ''}"/></label>
            <label>Телефон<input id="editClientPhone" value="${client.phone || ''}"/></label>
          </div>
          <div class="row">
            <label>Город<input id="editClientCity" value="${client.address?.city || ''}"/></label>
            <label>Статус
              <select id="editClientStatus">
                <option value="active" ${client.status === 'active' ? 'selected' : ''}>Активен</option>
                <option value="vip" ${client.status === 'vip' ? 'selected' : ''}>VIP</option>
                <option value="potential" ${client.status === 'potential' ? 'selected' : ''}>Потенциальный</option>
                <option value="inactive" ${client.status === 'inactive' ? 'selected' : ''}>Неактивен</option>
                <option value="blacklist" ${client.status === 'blacklist' ? 'selected' : ''}>Чёрный список</option>
              </select>
            </label>
          </div>
        </div>
      </div>
      <div class="modal-foot">
        <button class="btn btn-ghost" onclick="document.getElementById('clientEditModal').remove()">Отмена</button>
        <button class="btn btn-primary" id="saveClientEditBtn"><i data-feather="save"></i> Сохранить</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
  feather.replace();

  document.getElementById('saveClientEditBtn').addEventListener('click', async () => {
    const name = document.getElementById('editClientName').value.trim();
    if (!name) { toast('Введите название', '', 'warning'); return; }
    try {
      await api.updateClient(clientId, {
        name, bin: document.getElementById('editClientBin').value,
        industry: document.getElementById('editClientIndustry').value,
        email: document.getElementById('editClientEmail').value,
        phone: document.getElementById('editClientPhone').value,
        status: document.getElementById('editClientStatus').value,
        address: { city: document.getElementById('editClientCity').value }
      });
      document.getElementById('clientEditModal').remove();
      document.getElementById('clientDetailModal')?.remove();
      toast('Клиент обновлён', name, 'success');
      loadClients();
    } catch (err) { toast('Ошибка', err.message, 'warning'); }
  });
}

async function deleteClientPrompt(clientId, name) {
  if (!confirm(`Удалить клиента "${name}"? Все связанные заявки останутся.`)) return;
  try {
    await api.deleteClient(clientId);
    document.getElementById('clientDetailModal')?.remove();
    toast('Клиент удалён', name, 'success');
    loadClients();
  } catch (err) { toast('Ошибка', err.message, 'warning'); }
}


/* =============== NEW CLIENT MODAL =============== */
function openClientModal() {
  const modal = document.createElement('div');
  modal.className = 'modal open';
  modal.id = 'newClientModal';
  modal.innerHTML = `
    <div class="modal-card">
      <div class="modal-head">
        <h3>Новый клиент</h3>
        <button class="icon-btn" onclick="document.getElementById('newClientModal').remove()"><i data-feather="x"></i></button>
      </div>
      <div class="modal-body">
        <div class="form">
          <label>Название компании *<input id="clientName" placeholder="ТОО ..."/></label>
          <div class="row">
            <label>БИН<input id="clientBin" placeholder="940440012345"/></label>
            <label>Отрасль<input id="clientIndustry" placeholder="Строительство"/></label>
          </div>
          <div class="row">
            <label>Email<input id="clientEmail" type="email"/></label>
            <label>Телефон<input id="clientPhone" placeholder="+7 727 ..."/></label>
          </div>
          <label>Город<input id="clientCity" placeholder="Алматы"/></label>
          <label>Контактное лицо<input id="clientContactName" placeholder="Имя Фамилия"/></label>
          <div class="row">
            <label>Должность<input id="clientContactPosition" placeholder="Директор"/></label>
            <label>Телефон контакта<input id="clientContactPhone"/></label>
          </div>
        </div>
      </div>
      <div class="modal-foot">
        <button class="btn btn-ghost" onclick="document.getElementById('newClientModal').remove()">Отмена</button>
        <button class="btn btn-primary" id="saveClientBtn">Сохранить</button>
      </div>
    </div>
  `;

  document.body.appendChild(modal);
  feather.replace();

  $('#saveClientBtn').addEventListener('click', async () => {
    const name = $('#clientName').value.trim();
    if (!name) { toast('Введите название', '', 'warning'); return; }

    const data = {
      name,
      bin: $('#clientBin').value,
      industry: $('#clientIndustry').value,
      email: $('#clientEmail').value,
      phone: $('#clientPhone').value,
      address: { city: $('#clientCity').value },
      contacts: []
    };

    const contactName = $('#clientContactName').value.trim();
    if (contactName) {
      data.contacts.push({
        name: contactName,
        position: $('#clientContactPosition').value,
        phone: $('#clientContactPhone').value,
        isPrimary: true
      });
    }

    try {
        await api.createClient(data);
        document.getElementById('newClientModal').remove();
        toast('Клиент создан', name, 'success');
        loadClients();
      } catch (err) {
        // 409 — дубликат по БИН или названию
        if (err.message && err.message.includes('БИН')) {
          // Жёсткий дубликат по БИН — только предупреждение
          toast('⚠️ Дубликат по БИН', err.message, 'warning');
        } else if (err.message && err.message.includes('похожим названием')) {
          // Мягкое предупреждение — предлагаем добавить всё равно
          const confirmBox = document.getElementById('clientDuplicateWarn') || document.createElement('div');
          confirmBox.id = 'clientDuplicateWarn';
          confirmBox.className = 'bin-duplicate-alert';
          confirmBox.innerHTML = `⚠️ ${err.message} <button class="btn btn-ghost" style="font-size:12px;margin-left:auto" onclick="forceCreateClient()">Добавить всё равно</button>`;
          const form = document.querySelector('#newClientModal .form');
          if (form && !document.getElementById('clientDuplicateWarn')) form.prepend(confirmBox);
          else if (document.getElementById('clientDuplicateWarn')) document.getElementById('clientDuplicateWarn').replaceWith(confirmBox);
          // Сохраняем данные для повторной попытки
          window._pendingClientData = data;
        } else {
          toast('Ошибка создания клиента', err.message, 'warning');
        }
    }
  });
}

/* =============== PRODUCTS =============== */
async function loadProducts() {
  try {
    const res = await api.getProducts();
    renderProductsView(res.data, res.categories);
  } catch (err) {
    toast('Ошибка загрузки товаров', err.message, 'warning');
  }
}

function renderProductsView(products, categories) {
  $('#viewsContainer').innerHTML = `
    <section class="view active" data-view="products">
      <div class="page-head">
        <div><h1>Товары / Склад</h1><p class="muted">Синхронизация с WooCommerce.</p></div>
        <div class="page-head-actions">
          <button class="btn btn-ghost" id="syncWooBtn"><i data-feather="refresh-cw"></i> Синхронизировать</button>
          <button class="btn btn-primary" onclick="alert('В разработке')"><i data-feather="plus"></i> Добавить</button>
        </div>
      </div>
      <div class="filters-bar">
        <div class="filter-tabs">
          <button class="ft active">Все <b>${products.length}</b></button>
          ${Object.entries(categories || {}).map(([cat, count]) => `<button class="ft">${cat} <b>${count}</b></button>`).join('')}
        </div>
        <input class="search-inline" placeholder="Поиск товара..." id="prodSearch"/>
      </div>
      <div class="prod-grid">${products.map(p => `
        <div class="prod-card">
          <div class="prod-img" style="background:${p.color}">${p.emoji}</div>
          <div class="prod-info">
            <div class="prod-cat">${p.category}</div>
            <div class="prod-name">${p.name}</div>
            <div class="prod-foot">
              <div>
                <div class="prod-price">${p.price.toLocaleString('ru-RU')} ₸</div>
                <div class="prod-stock ${p.stock === 0 ? 'out' : p.stock < 10 ? 'low' : ''}">${p.stock === 0 ? 'Нет в наличии' : p.stock < 10 ? `Осталось: ${p.stock}` : `В наличии: ${p.stock}`}</div>
              </div>
              ${p.wooId ? '<span class="wp-tag">WP</span>' : ''}
            </div>
          </div>
        </div>
      `).join('')}</div>
    </section>
  `;

  $('#syncWooBtn').addEventListener('click', async () => {
    try {
      const res = await api.syncWooCommerce();
      toast(res.message, `Создано: ${res.created}, Обновлено: ${res.updated}`, 'success');
      loadProducts();
    } catch (err) {
      toast('Ошибка синхронизации', err.message, 'warning');
    }
  });

  feather.replace();
}

/* =============== TASKS =============== */
async function loadTasks() {
  try {
    const res = await api.getTasks();
    renderTasksView(res.data);
  } catch (err) {
    toast('Ошибка загрузки задач', err.message, 'warning');
  }
}

const KANBAN_COLUMNS = {
  'todo': 'К выполнению',
  'in-progress': 'В работе',
  'review': 'На проверке',
  'done': 'Завершены'
};

const PRIORITY_LABELS = { low: 'Низкий', medium: 'Средний', high: 'Высокий', urgent: 'Срочно' };
const PRIORITY_COLORS = { urgent: '#ef4444', high: '#f59e0b', medium: '#60a5fa', low: '#8a98b3' };

function renderKanbanCard(t) {
  const due = t.dueDate ? new Date(t.dueDate) : null;
  const isOverdue = due && due < new Date() && t.status !== 'done';
  // Собираем всех ответственных
  const assignees = t.assignees && t.assignees.length > 0 ? t.assignees : (t.assignee ? [t.assignee] : []);
  const ava = u => u.avatar || `https://ui-avatars.com/api/?name=${encodeURIComponent(u.name)}&background=14b8a6&color=fff&size=32`;

  return `
    <div class="kanban-card" draggable="true" data-task-id="${t._id}">
      <div class="kc-card-title">${t.title}</div>
      ${t.description ? `<div class="muted" style="font-size:11px;margin:3px 0 5px;line-height:1.4">${t.description.substring(0, 70)}${t.description.length > 70 ? '…' : ''}</div>` : ''}
      <div class="kc-card-meta">
        <span style="display:flex;align-items:center;gap:2px">
          ${assignees.length > 0
            ? assignees.slice(0, 3).map(u => `<img src="${ava(u)}" style="width:20px;height:20px;border-radius:50%;object-fit:cover;border:2px solid var(--panel-2);margin-left:-4px" title="${u.name}"/>`).join('')
            : '<span style="color:#ef4444;font-size:12px" title="Не назначен">⚠</span>'}
          ${assignees.length > 3 ? `<span style="font-size:10px;color:var(--muted);margin-left:2px">+${assignees.length - 3}</span>` : ''}
          ${due ? `<span style="font-size:10px;color:${isOverdue ? '#ef4444' : 'var(--muted)'};margin-left:6px">${due.toLocaleDateString('ru-RU')}</span>` : ''}
        </span>
        <span class="kc-priority" style="background:${PRIORITY_COLORS[t.priority]}22;color:${PRIORITY_COLORS[t.priority]};font-size:10px;padding:1px 6px;border-radius:4px">${PRIORITY_LABELS[t.priority] || t.priority}</span>
      </div>
    </div>
  `;
}

function renderTasksView(tasks) {
  const isAdmin = currentUser && ['admin', 'coordinator'].includes(currentUser.role);

  $('#viewsContainer').innerHTML = `
    <section class="view active" data-view="tasks">
      <div class="page-head">
        <div><h1>Задачи</h1><p class="muted">Канбан-доска. Перетаскивайте карточки между колонками.</p></div>
        <button class="btn btn-primary" id="newTaskBtn"><i data-feather="plus"></i> Новая задача</button>
      </div>
      <div class="kanban" id="kanbanBoard">
        ${Object.entries(KANBAN_COLUMNS).map(([key, label]) => `
          <div class="kanban-col" data-col-status="${key}">
            <div class="kc-head"><span>${label}</span><b id="kc-count-${key}">${tasks.filter(t => t.status === key).length}</b></div>
            <div class="kc-cards" data-status="${key}">
              ${tasks.filter(t => t.status === key).map(t => renderKanbanCard(t)).join('')}
            </div>
          </div>
        `).join('')}
      </div>
    </section>
  `;

  $('#newTaskBtn').addEventListener('click', () => openTaskModal());
  initKanbanDnD();
  // Клик по карточке — открыть детали
  $$('.kanban-card').forEach(card => {
    card.addEventListener('click', () => openTaskDetailModal(card.dataset.taskId));
  });
  feather.replace();
}

function initKanbanDnD() {
  const cards = document.querySelectorAll('.kanban-card');
  const dropZones = document.querySelectorAll('.kc-cards');
  let draggedId = null;

  cards.forEach(card => {
    card.addEventListener('dragstart', (e) => {
      card.classList.add('dragging');
      draggedId = card.dataset.taskId;
      e.dataTransfer.effectAllowed = 'move';
    });
    card.addEventListener('dragend', () => {
      card.classList.remove('dragging');
    });
  });

  dropZones.forEach(zone => {
    zone.addEventListener('dragover', (e) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      zone.classList.add('drag-over');
      const dragging = document.querySelector('.dragging');
      if (dragging && dragging.closest('.kc-cards') !== zone) {
        zone.appendChild(dragging);
      }
    });
    zone.addEventListener('dragleave', () => {
      zone.classList.remove('drag-over');
    });
    zone.addEventListener('drop', async (e) => {
      e.preventDefault();
      zone.classList.remove('drag-over');
      const newStatus = zone.dataset.status;
      if (!draggedId || !newStatus) return;

      // Обновляем счётчики
      Object.keys(KANBAN_COLUMNS).forEach(key => {
        const count = document.querySelectorAll(`[data-status="${key}"] .kanban-card`).length;
        const counter = document.getElementById(`kc-count-${key}`);
        if (counter) counter.textContent = count;
      });

      try {
        await api.updateTask(draggedId, { status: newStatus });
        toast('Статус обновлён', KANBAN_COLUMNS[newStatus], 'success');
      } catch (err) {
        toast('Ошибка обновления', err.message, 'warning');
        loadTasks(); // откатить если ошибка
      }
      draggedId = null;
    });
  });
}

/* =============== TASK MODAL (создание) =============== */
async function openTaskModal(prefill = {}) {
  const prefillAssigneeIds = new Set(
    prefill.assignees ? prefill.assignees.map(a => a._id || a) :
    (prefill.assignee ? [prefill.assignee._id || prefill.assignee] : [])
  );

  const modal = document.createElement('div');
  modal.className = 'modal open';
  modal.id = 'newTaskModal';
  modal.innerHTML = `
    <div class="modal-card">
      <div class="modal-head">
        <h3>Новая задача</h3>
        <button class="icon-btn" onclick="document.getElementById('newTaskModal').remove()"><i data-feather="x"></i></button>
      </div>
      <div class="modal-body">
        <div class="form">
          <label>Заголовок *<input id="taskTitle" placeholder="Что нужно сделать?" value="${prefill.title || ''}"/></label>
          <label>Описание<textarea id="taskDesc" rows="3" placeholder="Подробности...">${prefill.description || ''}</textarea></label>
          <div class="row">
            <label>Ответственные (можно несколько)
              <div id="taskAssigneePicker" style="display:flex;flex-direction:column;gap:4px;max-height:150px;overflow-y:auto;background:var(--panel-2);border:1px solid var(--line);border-radius:8px;padding:8px">
                ${allUsers.map(u => `<label style="display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer;padding:3px 4px;border-radius:5px" class="user-check-row"><input type="checkbox" value="${u._id}" ${prefillAssigneeIds.has(u._id) ? 'checked' : ''} style="width:14px;height:14px;cursor:pointer"/><img src="${u.avatar || `https://ui-avatars.com/api/?name=${encodeURIComponent(u.name)}&background=14b8a6&color=fff&size=32`}" style="width:22px;height:22px;border-radius:50%;object-fit:cover"/>${u.name}</label>`).join('')}
              </div>
            </label>
            <label>Дедлайн<input type="date" id="taskDue" value="${prefill.dueDate ? prefill.dueDate.slice(0,10) : ''}"/></label>
          </div>
          <div class="row">
            <label>Приоритет
              <select id="taskPriority">
                <option value="low">Низкий</option>
                <option value="medium" selected>Средний</option>
                <option value="high">Высокий</option>
                <option value="urgent">Срочно</option>
              </select>
            </label>
            <label>Колонка
              <select id="taskStatus">
                ${Object.entries(KANBAN_COLUMNS).map(([k,v]) => `<option value="${k}">${v}</option>`).join('')}
              </select>
            </label>
          </div>
        </div>
      </div>
      <div class="modal-foot">
        <button class="btn btn-ghost" onclick="document.getElementById('newTaskModal').remove()">Отмена</button>
        <button class="btn btn-primary" id="saveTaskBtn"><i data-feather="check"></i> Создать</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
  feather.replace();

  $('#saveTaskBtn').addEventListener('click', async () => {
    const title = $('#taskTitle').value.trim();
    if (!title) { toast('Введите заголовок', '', 'warning'); return; }

    const checkedAssignees = Array.from(
      document.querySelectorAll('#taskAssigneePicker input[type=checkbox]:checked')
    ).map(cb => cb.value);

    try {
      await api.createTask({
        title,
        description: $('#taskDesc').value,
        assignees: checkedAssignees,
        assignee: checkedAssignees[0] || null,
        dueDate: $('#taskDue').value || null,
        priority: $('#taskPriority').value,
        status: $('#taskStatus').value
      });
      document.getElementById('newTaskModal').remove();
      toast('Задача создана', title, 'success');
      loadTasks();
    } catch (err) {
      toast('Ошибка создания', err.message, 'warning');
    }
  });
}

/* =============== TASK DETAIL MODAL =============== */
async function openTaskDetailModal(taskId) {
  try {
    const res = await api.getTask(taskId);
    const task = res.data;

    document.getElementById('taskDetailModal')?.remove();
    const modal = document.createElement('div');
    modal.className = 'modal open';
    modal.id = 'taskDetailModal';
    const due = task.dueDate ? new Date(task.dueDate) : null;
    const isOverdue = due && due < new Date() && task.status !== 'done';
    const isAdmin = currentUser && ['admin', 'coordinator'].includes(currentUser.role);
    const ava = u => u.avatar || `https://ui-avatars.com/api/?name=${encodeURIComponent(u.name)}&background=14b8a6&color=fff&size=32`;

    // Ответственные (assignees или assignee)
    const assignees = task.assignees && task.assignees.length > 0 ? task.assignees : (task.assignee ? [task.assignee] : []);

    // Комментарии
    const commentsHtml = (task.comments || []).slice().reverse().map(c => {
      const author = c.author || {};
      return `<div class="task-comment">
        <img src="${ava(author)}" style="width:28px;height:28px;border-radius:50%;flex-shrink:0;object-fit:cover"/>
        <div class="tc-body">
          <div class="tc-header"><b>${author.name || 'Пользователь'}</b><span class="muted" style="font-size:11px">${new Date(c.createdAt).toLocaleString('ru-RU')}</span></div>
          <div class="tc-text">${c.text}</div>
        </div>
      </div>`;
    }).join('');

    modal.innerHTML = `
      <div class="modal-card" style="width:620px;max-width:96vw">
        <div class="modal-head">
          <h3 style="font-size:16px">${task.title}</h3>
          <button class="icon-btn" onclick="document.getElementById('taskDetailModal').remove()"><i data-feather="x"></i></button>
        </div>
        <div class="modal-body" style="padding:0">

          <!-- Мета -->
          <div style="padding:16px 20px;border-bottom:1px solid var(--line);display:flex;gap:8px;flex-wrap:wrap;align-items:center">
            <span class="status-badge" style="background:${PRIORITY_COLORS[task.priority]}22;color:${PRIORITY_COLORS[task.priority]}">${PRIORITY_LABELS[task.priority]}</span>
            <span class="status-badge" style="background:var(--panel-2)">${KANBAN_COLUMNS[task.status]}</span>
            ${due ? `<span class="status-badge" style="${isOverdue ? 'background:rgba(239,68,68,.1);color:#ef4444' : 'background:var(--panel-2)'}">${isOverdue ? '⚠ Просрочено' : '📅'} ${due.toLocaleDateString('ru-RU')}</span>` : ''}
            ${isAdmin ? `<button class="btn btn-ghost" style="font-size:12px;margin-left:auto" onclick="document.getElementById('taskDetailModal').remove();openTaskModal(${JSON.stringify({title:task.title,description:task.description,dueDate:task.dueDate,priority:task.priority,status:task.status})})"><i data-feather="edit-2"></i> Редактировать</button>` : ''}
          </div>

          <div style="padding:16px 20px;display:grid;grid-template-columns:1fr 1fr;gap:16px;border-bottom:1px solid var(--line)">
            <!-- Описание -->
            <div style="grid-column:1/-1">
              ${task.description ? `<div style="font-size:14px;line-height:1.7;color:var(--text)">${task.description}</div>` : '<div class="muted" style="font-size:13px">Нет описания</div>'}
            </div>

            <!-- Ответственные -->
            <div>
              <div class="sp-label" style="margin-bottom:8px">Ответственные</div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
                ${assignees.length > 0
                  ? assignees.map(u => `<span style="display:flex;align-items:center;gap:4px;background:var(--panel-2);border:1px solid var(--line);border-radius:20px;padding:3px 10px 3px 4px;font-size:12px"><img src="${ava(u)}" style="width:20px;height:20px;border-radius:50%;object-fit:cover"/>${u.name}</span>`).join('')
                  : '<span class="muted" style="font-size:13px">Не назначены</span>'}
                ${isAdmin ? `<button class="btn btn-ghost" style="font-size:11px;padding:3px 8px" onclick="openTaskAssigneeManager('${task._id}')">+ Добавить</button>` : ''}
              </div>
            </div>

            <!-- Дата создания -->
            <div>
              <div class="sp-label">Создана</div>
              <div style="font-size:13px">${new Date(task.createdAt).toLocaleString('ru-RU')}</div>
              ${task.lead ? `<div class="sp-label" style="margin-top:8px">Связанная заявка</div><div style="font-size:13px;color:var(--primary);cursor:pointer" onclick="openLeadDetail('${task.lead._id}')">#${task.lead.leadId} ${task.lead.title}</div>` : ''}
            </div>
          </div>

          <!-- Комментарии -->
          <div style="padding:16px 20px">
            <div style="font-weight:600;font-size:13px;margin-bottom:12px;display:flex;align-items:center;gap:6px"><i data-feather="message-circle"></i> Комментарии (${(task.comments||[]).length})</div>
            <div style="display:flex;gap:10px;margin-bottom:14px">
              <img src="${ava(currentUser)}" style="width:32px;height:32px;border-radius:50%;flex-shrink:0;object-fit:cover"/>
              <div style="flex:1;display:flex;gap:8px">
                <textarea id="taskCommentInput" class="sp-comment-ta" rows="2" placeholder="Напишите комментарий..." style="flex:1"></textarea>
                <button class="btn btn-primary" style="align-self:flex-end" onclick="submitTaskComment('${task._id}')"><i data-feather="send"></i></button>
              </div>
            </div>
            <div id="taskCommentsList" style="display:flex;flex-direction:column;gap:10px">
              ${commentsHtml || '<div class="muted" style="font-size:13px">Комментариев пока нет</div>'}
            </div>
          </div>

        </div>
        <div class="modal-foot" style="justify-content:space-between">
          <button class="btn btn-ghost" style="color:#ef4444;border-color:#ef4444" id="deleteTaskBtn2"><i data-feather="trash-2"></i> Удалить</button>
          <button class="btn btn-ghost" onclick="document.getElementById('taskDetailModal').remove()">Закрыть</button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);
    feather.replace();

    document.getElementById('deleteTaskBtn2').addEventListener('click', async () => {
      if (!confirm('Удалить задачу?')) return;
      try {
        await api.deleteTask(taskId);
        document.getElementById('taskDetailModal').remove();
        toast('Задача удалена', '', 'success');
        loadTasks();
      } catch (err) { toast('Ошибка', err.message, 'warning'); }
    });
  } catch (err) {
    toast('Ошибка загрузки задачи', err.message, 'warning');
  }
}

async function submitTaskComment(taskId) {
  const ta = document.getElementById('taskCommentInput');
  const text = ta?.value.trim();
  if (!text) return;
  try {
    const res = await api.addTaskComment(taskId, text);
    ta.value = '';
    const task = res.data;
    const ava = u => u.avatar || `https://ui-avatars.com/api/?name=${encodeURIComponent(u.name || '?')}&background=14b8a6&color=fff&size=32`;
    const list = document.getElementById('taskCommentsList');
    if (list) {
      const commentsHtml = (task.comments || []).slice().reverse().map(c => {
        const author = c.author || {};
        return `<div class="task-comment">
          <img src="${ava(author)}" style="width:28px;height:28px;border-radius:50%;flex-shrink:0;object-fit:cover"/>
          <div class="tc-body">
            <div class="tc-header"><b>${author.name || 'Пользователь'}</b><span class="muted" style="font-size:11px">${new Date(c.createdAt).toLocaleString('ru-RU')}</span></div>
            <div class="tc-text">${c.text}</div>
          </div>
        </div>`;
      }).join('');
      list.innerHTML = commentsHtml || '<div class="muted" style="font-size:13px">Комментариев пока нет</div>';
      feather.replace();
    }
    toast('Комментарий добавлен', '', 'success');
  } catch (err) { toast('Ошибка', err.message, 'warning'); }
}

async function openTaskAssigneeManager(taskId) {
  const res = await api.getTask(taskId);
  const task = res.data;
  const currentAssigneeIds = new Set((task.assignees || []).map(u => u._id?.toString() || u.toString()));
  if (task.assignee && !currentAssigneeIds.has(task.assignee._id?.toString() || task.assignee.toString())) {
    currentAssigneeIds.add(task.assignee._id?.toString() || task.assignee.toString());
  }

  const modal = document.createElement('div');
  modal.className = 'modal open';
  modal.id = 'taskAssignModal';
  modal.innerHTML = `
    <div class="modal-card" style="width:400px">
      <div class="modal-head">
        <h3>Ответственные за задачу</h3>
        <button class="icon-btn" onclick="document.getElementById('taskAssignModal').remove()"><i data-feather="x"></i></button>
      </div>
      <div class="modal-body">
        <p class="muted" style="margin-bottom:12px;font-size:13px">Выберите одного или нескольких ответственных:</p>
        <div style="display:flex;flex-direction:column;gap:6px">
          ${allUsers.map(u => `
            <label style="display:flex;align-items:center;gap:10px;padding:8px 10px;border-radius:8px;cursor:pointer;border:1px solid var(--line);transition:.15s" class="user-check-row">
              <input type="checkbox" value="${u._id}" ${currentAssigneeIds.has(u._id) ? 'checked' : ''} style="width:16px;height:16px;cursor:pointer"/>
              <img src="${u.avatar || `https://ui-avatars.com/api/?name=${encodeURIComponent(u.name)}&background=14b8a6&color=fff&size=32`}" style="width:28px;height:28px;border-radius:50%;object-fit:cover"/>
              <div><div style="font-weight:500;font-size:13px">${u.name}</div><div style="font-size:11px;color:var(--muted)">${getRoleName(u.role)}</div></div>
            </label>
          `).join('')}
        </div>
      </div>
      <div class="modal-foot">
        <button class="btn btn-ghost" onclick="document.getElementById('taskAssignModal').remove()">Отмена</button>
        <button class="btn btn-primary" id="saveTaskAssignees"><i data-feather="check"></i> Сохранить</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
  feather.replace();

  document.getElementById('saveTaskAssignees').addEventListener('click', async () => {
    const checked = Array.from(modal.querySelectorAll('input[type=checkbox]:checked')).map(cb => cb.value);
    if (checked.length === 0) { toast('Выберите хотя бы одного', '', 'warning'); return; }
    try {
      await api.updateTask(taskId, { assignees: checked, assignee: checked[0] });
      document.getElementById('taskAssignModal').remove();
      document.getElementById('taskDetailModal')?.remove();
      toast('Ответственные обновлены', '', 'success');
      openTaskDetailModal(taskId);
    } catch (err) { toast('Ошибка', err.message, 'warning'); }
  });
}


/* =============== MAIL =============== */
let mailEmails = [];
let mailSelectedId = null;

async function loadMail() {
  try {
    // Сначала проверяем есть ли привязанные ящики у этого пользователя
    const cfgRes = await api.getImapConfigs();
    const configs = cfgRes.data || [];

    if (configs.length === 0) {
      renderMailNoConfig();
      return;
    }

    const res = await api.getEmails();
    mailEmails = res.data || [];
    renderMailView(mailEmails);
  } catch (err) {
    toast('Ошибка загрузки почты', err.message, 'warning');
  }
}

function renderMailNoConfig() {
  $('#viewsContainer').innerHTML = `
    <section class="view active" data-view="mail">
      <div class="page-head"><h1>Почта</h1></div>
      <div class="panel" style="display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:360px;gap:20px;text-align:center">
        <div style="width:72px;height:72px;border-radius:50%;background:var(--panel-2);display:flex;align-items:center;justify-content:center">
          <i data-feather="mail-off" style="width:32px;height:32px;color:var(--muted)"></i>
        </div>
        <div>
          <h3 style="margin-bottom:8px">Почтовый ящик не привязан</h3>
          <p style="color:var(--muted);font-size:14px;max-width:360px">
            Для работы с почтой подключите IMAP ящик.<br>
            Каждый пользователь может добавить свой ящик.
          </p>
        </div>
        <button class="btn btn-primary" onclick="openImapSettings()">
          <i data-feather="settings"></i> Настроить почтовый ящик
        </button>
      </div>
    </section>
  `;
  feather.replace();
}

function renderMailList(emails) {
  if (!emails || emails.length === 0) {
    return '<div style="padding:40px;text-align:center;color:var(--muted)"><p>Нет писем</p></div>';
  }
  return emails.map(m => {
    const date = new Date(m.date);
    const now = new Date();
    const isToday = date.toDateString() === now.toDateString();
    const timeStr = isToday
      ? date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
      : date.toLocaleDateString('ru-RU', { day: '2-digit', month: 'short' });
    const preview = (m.bodyText || m.body || '').replace(/<[^>]+>/g, '').substring(0, 80);
    const isUnread = !m.isRead;
    const hasAttach = m.attachments && m.attachments.length > 0;
    return `<div class="mail-item-row ${isUnread ? 'unread' : ''} ${mailSelectedId === m._id ? 'active' : ''}" data-mail-id="${m._id}">
  <div class="mir-avatar">${(m.fromName || m.from || '?')[0].toUpperCase()}</div>
  <div class="mir-body">
    <div class="mir-top">
      <span class="mir-from">${m.fromName || m.from}</span>
      <span class="mir-time">${timeStr}</span>
    </div>
    <div class="mir-subject">${m.subject || '(Без темы)'}</div>
    <div class="mir-preview">${preview}</div>
    <div class="mir-tags">
      ${m.isAutoLead ? '<span class="mir-badge lead">⚡ Заявка</span>' : ''}
      ${hasAttach ? `<span class="mir-badge attach">📎 ${m.attachments.length}</span>` : ''}
    </div>
  </div>
</div>`;
  }).join('');
}

function bindMailItemClicks() {
  document.querySelectorAll('.mail-item-row').forEach(row => {
    row.addEventListener('click', () => openEmail(row.dataset.mailId));
  });
}

function renderMailView(emails) {
  $('#viewsContainer').innerHTML = `
    <section class="view active mail-section" data-view="mail">
      <div class="mail-shell">
        <div class="mail-sidebar">
          <div class="mail-sidebar-top">
            <button class="btn btn-primary w100" onclick="openComposeModal()"><i data-feather="edit-3"></i> Написать</button>
          </div>
          <ul class="mail-folders">
            <li class="mf-item active" data-folder="inbox" onclick="mailSwitchFolder('inbox', this)">
              <i data-feather="inbox"></i><span>Входящие</span>
              <b class="mf-count" id="mf-unread">${emails.filter(m => !m.isRead).length || ''}</b>
            </li>
            <li class="mf-item" data-folder="leads" onclick="mailSwitchFolder('leads', this)">
              <i data-feather="zap"></i><span>Из заявок</span>
              <b class="mf-count">${emails.filter(m => m.isAutoLead).length || ''}</b>
            </li>
          </ul>
          <div style="flex:1"></div>
          <button class="mail-settings-link" onclick="openImapSettings()"><i data-feather="settings"></i> Настройки IMAP</button>
        </div>
        <div class="mail-list-col">
          <div class="mail-list-head">
            <span id="mailFolderTitle">Входящие</span>
            <button class="icon-btn" id="fetchMailBtn" title="Обновить"><i data-feather="refresh-cw"></i></button>
          </div>
          <div class="mail-search-row">
            <i data-feather="search"></i>
            <input id="mailSearchInput" class="mail-search" placeholder="Поиск..."/>
          </div>
          <div class="mail-list-items" id="mailListItems">${renderMailList(emails)}</div>
        </div>
        <div class="mail-content-col" id="mailContentCol">
          <div class="mail-empty-state">
            <i data-feather="mail"></i>
            <div>Выберите письмо</div>
          </div>
        </div>
      </div>
    </section>
  `;

  $('#fetchMailBtn').addEventListener('click', async () => {
    const btn = $('#fetchMailBtn');
    btn.disabled = true;
    try {
      const res = await api.fetchImap();
      toast(res.message, '', 'success');
      await loadMail();
    } catch (err) {
      toast('Ошибка', err.message, 'warning');
    }
    btn.disabled = false;
  });

  $('#mailSearchInput').addEventListener('input', e => {
    const q = e.target.value.toLowerCase();
    const filtered = mailEmails.filter(m =>
      (m.subject || '').toLowerCase().includes(q) ||
      (m.fromName || m.from || '').toLowerCase().includes(q) ||
      (m.bodyText || '').toLowerCase().includes(q)
    );
    $('#mailListItems').innerHTML = renderMailList(filtered);
    bindMailItemClicks();
  });

  feather.replace();
  bindMailItemClicks();
}

function mailSwitchFolder(folder, el) {
  document.querySelectorAll('.mf-item').forEach(x => x.classList.remove('active'));
  el.classList.add('active');
  const titles = { inbox: 'Входящие', leads: 'Из заявок' };
  $('#mailFolderTitle').textContent = titles[folder] || folder;
  let filtered = mailEmails;
  if (folder === 'leads') filtered = mailEmails.filter(m => m.isAutoLead);
  $('#mailListItems').innerHTML = renderMailList(filtered);
  bindMailItemClicks();
}

function getFileIcon(filename) {
  if (!filename) return 'file';
  const ext = (filename.split('.').pop() || '').toLowerCase();
  if (['jpg','jpeg','png','gif','webp'].includes(ext)) return 'image';
  if (['pdf'].includes(ext)) return 'file-text';
  if (['doc','docx'].includes(ext)) return 'file-text';
  if (['xls','xlsx','csv'].includes(ext)) return 'grid';
  if (['zip','rar','7z'].includes(ext)) return 'archive';
  return 'paperclip';
}

function formatFileSize(bytes) {
  if (!bytes) return '';
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / 1048576).toFixed(1) + ' MB';
}

async function openEmail(emailId) {
  mailSelectedId = emailId;
  document.querySelectorAll('.mail-item-row').forEach(r => r.classList.toggle('active', r.dataset.mailId === emailId));
  document.querySelectorAll('.mail-item-row.active').forEach(r => { if (r.dataset.mailId !== emailId) r.classList.remove('active'); });

  const col = $('#mailContentCol');
  col.innerHTML = '<div class="mail-empty-state"><i data-feather="loader"></i></div>';
  feather.replace();

  try {
    const res = await api.getEmail(emailId);
    const email = res.data;

    // Mark read in cache
    const cached = mailEmails.find(m => m._id === emailId);
    if (cached) { cached.isRead = true; }
    const row = document.querySelector('.mail-item-row[data-mail-id="' + emailId + '"]');
    if (row) row.classList.remove('unread');

    const attachHtml = (email.attachments && email.attachments.length > 0) ? `
      <div class="mv-attachments">
        <div class="mv-att-label"><i data-feather="paperclip"></i> Вложения (${email.attachments.length})</div>
        <div class="mv-att-list">
          ${email.attachments.map(a => `
            <a class="mv-att-chip" href="${a.path || '#'}" target="_blank" download="${a.filename}">
              <i data-feather="${getFileIcon(a.filename)}"></i>
              <span>${a.filename}</span>
              <small>${formatFileSize(a.size)}</small>
            </a>
          `).join('')}
        </div>
      </div>` : '';

    col.innerHTML = `
      <div class="mv-wrapper">
        ${email.isAutoLead ? `<div class="lead-banner"><i data-feather="zap"></i> Автоматически создана заявка <b>#${email.leadId}</b></div>` : ''}
        <div class="mv-header">
          <div class="mv-subject">${email.subject || '(Без темы)'}</div>
          <div class="mv-actions-row">
            <button class="btn btn-primary" onclick="openReplyModal('${email._id}')"><i data-feather="corner-up-left"></i> Ответить</button>
            <button class="btn" onclick="openForwardModal('${email._id}')"><i data-feather="corner-up-right"></i> Переслать</button>
            ${!email.isAutoLead ? `<button class="btn" onclick="createLeadFromEmail('${email._id}')"><i data-feather="zap"></i> В заявку</button>` : ''}
            <button class="btn btn-ghost icon-btn" onclick="mailSoftDelete('${email._id}')" title="Удалить"><i data-feather="trash-2"></i></button>
          </div>
        </div>
        <div class="mv-meta-row">
          <div class="mv-sender-ava">${(email.fromName || email.from || '?')[0].toUpperCase()}</div>
          <div class="mv-sender-details">
            <div class="mv-sender-name">${email.fromName || email.from}</div>
            <div class="mv-sender-addr">&lt;${email.from}&gt; &rarr; ${Array.isArray(email.to) ? email.to.join(', ') : (email.to || '')}</div>
          </div>
          <div class="mv-date-str">${new Date(email.date).toLocaleString('ru-RU')}</div>
        </div>
        ${attachHtml}
        <div class="mv-body-wrap">
          <div class="mv-body">${sanitizeEmailBody(email.body, email.bodyText)}</div>
        </div>
      </div>
    `;
    feather.replace();
  } catch (err) {
    col.innerHTML = '<div class="mail-empty-state"><i data-feather="alert-circle"></i><div>Ошибка загрузки</div></div>';
    toast('Ошибка загрузки письма', err.message, 'warning');
    feather.replace();
  }
}

function mailSoftDelete(emailId) {
  mailEmails = mailEmails.filter(m => m._id !== emailId);
  $('#mailListItems').innerHTML = renderMailList(mailEmails);
  bindMailItemClicks();
  const col = $('#mailContentCol');
  if (col) col.innerHTML = '<div class="mail-empty-state"><i data-feather="trash-2"></i><div>Письмо удалено</div></div>';
  feather.replace();
}

async function openForwardModal(emailId) {
  let email;
  try {
    const res = await api.getEmail(emailId);
    email = res.data;
  } catch (err) { toast('Ошибка', err.message, 'warning'); return; }
  const cleanBody = (email.bodyText || email.body || '').replace(/<[^>]+>/g, '');
  openComposeModal({
    subject: 'Fwd: ' + email.subject,
    body: '\n\n--- Пересланное письмо ---\nОт: ' + (email.fromName || email.from) + '\nДата: ' + new Date(email.date).toLocaleString('ru-RU') + '\nТема: ' + email.subject + '\n\n' + cleanBody
  });
}

async function createLeadFromEmail(emailId) {
  try {
    const res = await api.createLeadFromEmail(emailId);
    toast('Заявка создана из письма', 'ID: ' + res.data.leadId, 'success');
    loadMail();
  } catch (err) {
    toast('Ошибка', err.message, 'warning');
  }
}


/* =============== IMAP SETTINGS =============== */

// Пресеты популярных хостингов
const MAIL_PRESETS = {
  'beget': { label: 'Beget', imapHost: 'mail.beget.com', imapPort: 993, smtpHost: 'mail.beget.com', smtpPort: 465, tls: true },
  'gmail': { label: 'Gmail', imapHost: 'imap.gmail.com', imapPort: 993, smtpHost: 'smtp.gmail.com', smtpPort: 587, tls: true, hint: 'Нужен App Password (2FA)' },
  'yandex': { label: 'Яндекс', imapHost: 'imap.yandex.ru', imapPort: 993, smtpHost: 'smtp.yandex.ru', smtpPort: 465, tls: true },
  'mailru': { label: 'Mail.ru', imapHost: 'imap.mail.ru', imapPort: 993, smtpHost: 'smtp.mail.ru', smtpPort: 465, tls: true },
  'rambler': { label: 'Rambler', imapHost: 'imap.rambler.ru', imapPort: 993, smtpHost: 'smtp.rambler.ru', smtpPort: 465, tls: true },
  'outlook': { label: 'Outlook/Hotmail', imapHost: 'outlook.office365.com', imapPort: 993, smtpHost: 'smtp.office365.com', smtpPort: 587, tls: false },
  'custom': { label: '⚙ Свой сервер', imapHost: '', imapPort: 993, smtpHost: '', smtpPort: 587, tls: true }
};

function applyMailPreset(key) {
  const p = MAIL_PRESETS[key];
  if (!p) return;
  $('#imapHost').value = p.imapHost;
  $('#imapPort').value = p.imapPort;
  $('#smtpHost').value = p.smtpHost;
  $('#smtpPort').value = p.smtpPort;
  $('#imapTls').checked = p.tls;
  const hintEl = $('#imapPresetHint');
  if (hintEl) hintEl.textContent = p.hint || '';
}

async function openImapSettings() {
  try {
    const res = await api.getImapConfigs();
    const configs = res.data || [];

    const modal = document.createElement('div');
    modal.className = 'modal open';
    modal.id = 'imapSettingsModal';
    modal.innerHTML = `
      <div class="modal-card xl">
        <div class="modal-head">
          <h3><i data-feather="mail"></i> Почтовые ящики (IMAP/SMTP)</h3>
          <button class="icon-btn" onclick="document.getElementById('imapSettingsModal').remove()"><i data-feather="x"></i></button>
        </div>
        <div class="modal-body">
          <div style="margin-bottom:20px">
            <h4 style="margin-bottom:12px">Подключённые ящики (${configs.length})</h4>
            ${configs.length === 0 ? '<p class="muted">Нет подключённых ящиков. Добавьте первый ниже.</p>' : ''}
            ${configs.map(cfg => `
              <div style="background:var(--panel-2);border:1px solid var(--line);border-radius:10px;padding:14px;margin-bottom:10px">
                <div style="display:flex;justify-content:space-between;align-items:flex-start">
                  <div>
                    <div style="font-weight:600;margin-bottom:3px">${cfg.name}</div>
                    <div style="font-size:12px;color:var(--muted)">${cfg.email}</div>
                    <div style="font-size:11px;color:var(--muted)">IMAP: ${cfg.host}:${cfg.port} · SMTP: ${cfg.smtpHost || '—'}:${cfg.smtpPort || '—'}</div>
                    <div style="font-size:11px;margin-top:4px;display:flex;gap:10px;align-items:center">
                      <span style="color:${cfg.status === 'connected' ? '#22c55e' : '#ef4444'}">● ${cfg.status === 'connected' ? 'Подключено' : 'Ошибка'}</span>
                      ${cfg.lastSync ? '<span class="muted">Синхр: ' + new Date(cfg.lastSync).toLocaleString('ru-RU') + '</span>' : ''}
                      ${cfg.lastError ? `<span style="color:#ef4444;font-size:10px">${cfg.lastError}</span>` : ''}
                    </div>
                    <div style="font-size:11px;margin-top:3px;color:var(--muted)">
                      ${cfg.autoCreateLeads ? '⚡ Автосоздание заявок включено' : '⚡ Автосоздание заявок выключено'}
                      &nbsp;·&nbsp; ${cfg.isShared ? '🌐 Общий ящик' : '🔒 Личный ящик'}
                    </div>
                  </div>
                  <div style="display:flex;gap:6px;flex-shrink:0">
                    <button class="btn btn-ghost" style="font-size:12px" title="Редактировать" onclick="openEditImapModal('${cfg._id}')"><i data-feather="edit-2"></i></button>
                    <button class="btn btn-ghost" style="font-size:12px" onclick="testImapConnection('${cfg._id}')"><i data-feather="wifi"></i></button>
                    <button class="btn btn-ghost" style="font-size:12px" onclick="syncImapNow('${cfg._id}')"><i data-feather="refresh-cw"></i></button>
                    <button class="btn btn-ghost" style="font-size:12px;color:#ef4444;border-color:#ef4444" onclick="deleteImapConfig('${cfg._id}', '${cfg.email}')"><i data-feather="trash-2"></i></button>
                  </div>
                </div>
              </div>
            `).join('')}
          </div>

          <h4 style="margin-bottom:12px">Добавить новый ящик</h4>

          <div style="margin-bottom:14px">
            <div style="font-size:12px;color:var(--muted);margin-bottom:8px">Быстрые настройки хостинга:</div>
            <div style="display:flex;flex-wrap:wrap;gap:6px">
              ${Object.entries(MAIL_PRESETS).map(([key, p]) => `
                <button class="btn btn-ghost" style="font-size:12px;padding:4px 10px" onclick="applyMailPreset('${key}')">${p.label}</button>
              `).join('')}
            </div>
            <div id="imapPresetHint" style="font-size:11px;color:#f59e0b;margin-top:6px"></div>
          </div>

          <div class="form">
            <div class="row">
              <label>Название ящика<input id="imapName" placeholder="Например: Основной отдел продаж"/></label>
              <label>Email адрес *<input id="imapEmail" type="email" placeholder="sales@qareket.kz"/></label>
            </div>
            <div class="row">
              <label>IMAP сервер *<input id="imapHost" placeholder="imap.mail.ru"/></label>
              <label>IMAP порт<input id="imapPort" type="number" value="993"/></label>
            </div>
            <div class="row">
              <label>Логин (обычно = email) *<input id="imapUsername" placeholder="sales@qareket.kz"/></label>
              <label>Пароль / App Password *<input id="imapPassword" type="password" placeholder="Пароль от почты"/></label>
            </div>
            <div class="row">
              <label>SMTP сервер<input id="smtpHost" placeholder="smtp.mail.ru"/></label>
              <label>SMTP порт<input id="smtpPort" type="number" value="465"/></label>
            </div>
            <div class="row">
              <label>SMTP логин (если отличается)<input id="smtpUser" placeholder="Оставьте пустым если совпадает с IMAP"/></label>
              <label>SMTP пароль (если отличается)<input id="smtpPass" type="password"/></label>
            </div>
            <label>Подпись в письмах<textarea id="smtpSignature" rows="3" placeholder="С уважением, Qareket Engineering&#10;+7 (7XX) XXX-XX-XX"></textarea></label>
            <div style="display:flex;gap:20px;flex-wrap:wrap">
              <label class="checkbox"><input type="checkbox" id="imapAutoLead" checked/> Авто-создавать заявки из входящих</label>
              <label class="checkbox"><input type="checkbox" id="imapTls" checked/> SSL/TLS</label>
              ${currentUser && ['admin','coordinator'].includes(currentUser.role) ? `<label class="checkbox"><input type="checkbox" id="imapIsShared"/> 🌐 Общий ящик (виден всем сотрудникам)</label>` : '<span style="font-size:11px;color:var(--muted)">🔒 Ящик будет виден только вам</span>'}
            </div>
          </div>
        </div>
        <div class="modal-foot">
          <button class="btn btn-ghost" onclick="document.getElementById('imapSettingsModal').remove()">Закрыть</button>
          <button class="btn btn-primary" id="addImapBtn"><i data-feather="plus"></i> Добавить ящик</button>
        </div>
      </div>
    `;

    document.body.appendChild(modal);
    feather.replace();

    // Авто-заполнить логин при вводе email
    $('#imapEmail').addEventListener('blur', () => {
      if (!$('#imapUsername').value) {
        $('#imapUsername').value = $('#imapEmail').value;
      }
    });

    $('#addImapBtn').addEventListener('click', async () => {
      const data = {
        name: $('#imapName').value || $('#imapEmail').value,
        email: $('#imapEmail').value.trim(),
        host: $('#imapHost').value.trim(),
        port: parseInt($('#imapPort').value) || 993,
        username: $('#imapUsername').value.trim() || $('#imapEmail').value.trim(),
        password: $('#imapPassword').value,
        autoCreateLeads: $('#imapAutoLead').checked,
        tls: $('#imapTls').checked,
        isShared: document.getElementById('imapIsShared')?.checked || false,
        smtpHost: $('#smtpHost').value.trim(),
        smtpPort: parseInt($('#smtpPort').value) || 465,
        smtpUser: $('#smtpUser').value.trim(),
        smtpPass: $('#smtpPass').value,
        signature: $('#smtpSignature').value
      };

      if (!data.email || !data.host || !data.username || !data.password) {
        toast('Заполните обязательные поля', 'Email, IMAP сервер, логин и пароль', 'warning');
        return;
      }

      const btn = $('#addImapBtn');
      btn.disabled = true;
      btn.innerHTML = '<i data-feather="loader"></i> Подключаю...';
      feather.replace();

      try {
        const res = await api.createImapConfig(data);
        toast('Ящик добавлен!', res.testResult || 'Соединение установлено', 'success');
        document.getElementById('imapSettingsModal').remove();
        openImapSettings();
      } catch (err) {
        toast('Ошибка добавления', err.message, 'warning');
        btn.disabled = false;
        btn.innerHTML = '<i data-feather="plus"></i> Добавить ящик';
        feather.replace();
      }
    });
  } catch (err) {
    toast('Ошибка загрузки настроек', err.message, 'warning');
  }
}

async function testImapConnection(configId) {
  try {
    toast('Проверяю соединение...', '', 'info');
    const res = await api.testImapConnection(configId);
    toast(res.message, '', res.connected ? 'success' : 'warning');
    // Обновляем список
    const modal = document.getElementById('imapSettingsModal');
    if (modal) { modal.remove(); openImapSettings(); }
  } catch (err) {
    toast('Ошибка теста', err.message, 'warning');
  }
}

async function syncImapNow(configId) {
  try {
    toast('Синхронизирую...', '', 'info');
    const res = await api.syncImapConfig(configId);
    toast(res.message, '', 'success');
    loadMail();
  } catch (err) {
    toast('Ошибка синхронизации', err.message, 'warning');
  }
}

async function deleteImapConfig(configId, email) {
  if (!confirm(`Удалить ящик ${email}? Письма останутся в базе.`)) return;
  try {
    await api.deleteImapConfig(configId);
    toast('Ящик удалён', email, 'success');
    const modal = document.getElementById('imapSettingsModal');
    if (modal) { modal.remove(); openImapSettings(); }
  } catch (err) {
    toast('Ошибка удаления', err.message, 'warning');
  }
}

async function openEditImapModal(configId) {
  let cfg;
  try {
    const res = await api.getImapConfigs();
    cfg = (res.data || []).find(c => c._id === configId);
    if (!cfg) { toast('Ящик не найден', '', 'warning'); return; }
  } catch (err) { toast('Ошибка', err.message, 'warning'); return; }

  document.getElementById('editImapModal')?.remove();
  const modal = document.createElement('div');
  modal.className = 'modal open';
  modal.id = 'editImapModal';
  modal.innerHTML = `
    <div class="modal-card xl">
      <div class="modal-head">
        <h3><i data-feather="edit-2"></i> Редактировать ящик</h3>
        <button class="icon-btn" onclick="document.getElementById('editImapModal').remove()"><i data-feather="x"></i></button>
      </div>
      <div class="modal-body">
        <div class="form">
          <div class="row">
            <label>Название<input id="editImapName" value="${cfg.name || ''}"/></label>
            <label>Email *<input id="editImapEmail" type="email" value="${cfg.email || ''}"/></label>
          </div>
          <div class="row">
            <label>IMAP сервер *<input id="editImapHost" value="${cfg.host || ''}"/></label>
            <label>IMAP порт<input id="editImapPort" type="number" value="${cfg.port || 993}"/></label>
          </div>
          <div class="row">
            <label>Логин *<input id="editImapUsername" value="${cfg.username || ''}"/></label>
            <label>Пароль (оставьте пустым — не менять)<input id="editImapPassword" type="password" placeholder="••••••••"/></label>
          </div>
          <div class="row">
            <label>SMTP сервер<input id="editSmtpHost" value="${cfg.smtpHost || ''}"/></label>
            <label>SMTP порт<input id="editSmtpPort" type="number" value="${cfg.smtpPort || 465}"/></label>
          </div>
          <div class="row">
            <label>SMTP логин<input id="editSmtpUser" value="${cfg.smtpUser || ''}"/></label>
            <label>SMTP пароль<input id="editSmtpPass" type="password" placeholder="••••••••"/></label>
          </div>
          <label>Подпись<textarea id="editSmtpSignature" rows="3">${cfg.signature || ''}</textarea></label>
          <div style="display:flex;gap:20px;flex-wrap:wrap">
            <label class="checkbox"><input type="checkbox" id="editImapAutoLead" ${cfg.autoCreateLeads ? 'checked' : ''}/> Авто-создавать заявки</label>
            <label class="checkbox"><input type="checkbox" id="editImapTls" ${cfg.tls !== false ? 'checked' : ''}/> SSL/TLS</label>
            ${currentUser && ['admin','coordinator'].includes(currentUser.role) ? '<label class="checkbox"><input type="checkbox" id="editImapIsShared" ' + (cfg.isShared ? 'checked' : '') + '/> 🌐 Общий ящик</label>' : ''}
          </div>
        </div>
      </div>
      <div class="modal-foot">
        <button class="btn btn-ghost" onclick="document.getElementById('editImapModal').remove()">Отмена</button>
        <button class="btn btn-primary" id="saveEditImapBtn"><i data-feather="save"></i> Сохранить</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
  feather.replace();

  document.getElementById('saveEditImapBtn').addEventListener('click', async () => {
    const data = {
      name: document.getElementById('editImapName').value || document.getElementById('editImapEmail').value,
      email: document.getElementById('editImapEmail').value.trim(),
      host: document.getElementById('editImapHost').value.trim(),
      port: parseInt(document.getElementById('editImapPort').value) || 993,
      username: document.getElementById('editImapUsername').value.trim(),
      autoCreateLeads: document.getElementById('editImapAutoLead').checked,
      tls: document.getElementById('editImapTls').checked,
      isShared: document.getElementById('editImapIsShared')?.checked || false,
      smtpHost: document.getElementById('editSmtpHost').value.trim(),
      smtpPort: parseInt(document.getElementById('editSmtpPort').value) || 465,
      smtpUser: document.getElementById('editSmtpUser').value.trim(),
      signature: document.getElementById('editSmtpSignature').value
    };
    const pass = document.getElementById('editImapPassword').value;
    if (pass) data.password = pass;
    const smtpPass = document.getElementById('editSmtpPass').value;
    if (smtpPass) data.smtpPass = smtpPass;

    if (!data.email || !data.host || !data.username) {
      toast('Заполните обязательные поля', '', 'warning'); return;
    }
    const btn = document.getElementById('saveEditImapBtn');
    btn.disabled = true; btn.innerHTML = '<i data-feather="loader"></i> Сохраняю...'; feather.replace();
    try {
      await api.updateImapConfig(configId, data);
      toast('Ящик обновлён', data.email, 'success');
      document.getElementById('editImapModal').remove();
      const mainModal = document.getElementById('imapSettingsModal');
      if (mainModal) { mainModal.remove(); }
      openImapSettings();
    } catch (err) {
      toast('Ошибка сохранения', err.message, 'warning');
      btn.disabled = false; btn.innerHTML = '<i data-feather="save"></i> Сохранить'; feather.replace();
    }
  });
}


async function openComposeModal(prefill = {}) {
  let configs = [];
  try {
    const res = await api.getImapConfigs();
    configs = res.data || [];
  } catch (e) {}

  if (configs.length === 0) {
    toast('Нет подключённых ящиков', 'Добавьте ящик в настройках IMAP', 'warning');
    return;
  }

  document.getElementById('composeModal')?.remove();
  const modal = document.createElement('div');
  modal.className = 'modal open';
  modal.id = 'composeModal';

  // Подпись из первого ящика
  const sig = configs[0]?.signature || '';

  modal.innerHTML = `
    <div class="modal-card compose-card">
      <div class="modal-head">
        <h3><i data-feather="edit-3"></i> Новое письмо</h3>
        <button class="icon-btn" onclick="document.getElementById('composeModal').remove()"><i data-feather="x"></i></button>
      </div>
      <div class="modal-body" style="padding:0">
        <div class="compose-fields">
          <div class="compose-field-row">
            <span class="compose-label">От:</span>
            <select id="composeFrom" class="compose-select" onchange="composeUpdateSignature(this)">
              ${configs.map(c => `<option value="${c._id}" data-sig="${(c.signature||'').replace(/"/g,'&quot;')}" data-email="${c.email}">${c.name} &lt;${c.email}&gt;</option>`).join('')}
            </select>
          </div>
          <div class="compose-field-row">
            <span class="compose-label">Кому:</span>
            <input id="composeTo" class="compose-input" type="email" placeholder="адрес@пример.com" value="${prefill.to || ''}"/>
          </div>
          <div class="compose-field-row">
            <span class="compose-label">Тема:</span>
            <input id="composeSubject" class="compose-input" placeholder="Тема письма" value="${prefill.subject || ''}"/>
          </div>
          <div class="compose-field-row attach-row" id="composeAttachRow" style="display:none">
            <span class="compose-label">Файлы:</span>
            <div id="composeAttachList" class="compose-attach-list"></div>
          </div>
        </div>
        <div class="compose-toolbar">
          <!-- Rich text форматирование -->
          <select class="compose-tool compose-font-size" onchange="document.execCommand('fontSize',false,this.value);this.blur()" title="Размер">
            <option value="1">8pt</option><option value="2">10pt</option>
            <option value="3" selected>12pt</option><option value="4">14pt</option>
            <option value="5">18pt</option><option value="6">24pt</option>
          </select>
          <button class="compose-tool" onclick="document.execCommand('bold')" title="Жирный"><b>Ж</b></button>
          <button class="compose-tool" onclick="document.execCommand('italic')" title="Курсив"><i>К</i></button>
          <button class="compose-tool" onclick="document.execCommand('underline')" title="Подчёркнутый"><u>Ч</u></button>
          <button class="compose-tool" onclick="document.execCommand('strikeThrough')" title="Зачёркнутый"><s>З</s></button>
          <div class="compose-tool-sep"></div>
          <button class="compose-tool" onclick="document.execCommand('insertUnorderedList')" title="Список">• список</button>
          <button class="compose-tool" onclick="document.execCommand('insertOrderedList')" title="Нумерованный">1. список</button>
          <div class="compose-tool-sep"></div>
          <button class="compose-tool" onclick="document.execCommand('justifyLeft')"   title="Влево">⬅</button>
          <button class="compose-tool" onclick="document.execCommand('justifyCenter')" title="Центр">↔</button>
          <button class="compose-tool" onclick="document.execCommand('justifyRight')"  title="Вправо">➡</button>
          <div class="compose-tool-sep"></div>
          <input type="color" class="compose-tool compose-color-pick" onchange="document.execCommand('foreColor',false,this.value)" title="Цвет текста" style="width:28px;height:28px;padding:2px;border-radius:4px;border:1px solid var(--line);cursor:pointer"/>
          <div class="compose-tool-sep"></div>
          <button class="compose-tool" title="Прикрепить файл" onclick="document.getElementById('composeFileInput').click()">
            <i data-feather="paperclip"></i>
          </button>
          <input type="file" id="composeFileInput" multiple style="display:none"/>
          <button class="compose-tool sig-toggle" id="sigToggleBtn" title="Подпись" onclick="toggleSignature()">
            <i data-feather="pen-tool"></i>
          </button>
        </div>
        <div class="compose-body-wrap">
          <div id="composeBody" class="compose-richtext" contenteditable="true" data-placeholder="Текст письма...">${prefill.body || ''}${sig ? '<br><br>--<br>' + sig.replace(/\n/g,'<br>') : ''}</div>
        </div>
      </div>
      <div class="modal-foot">
        <div style="font-size:12px;color:var(--muted)" id="composeAttachCount"></div>
        <div style="display:flex;gap:8px">
          <button class="btn btn-ghost" onclick="document.getElementById('composeModal').remove()">Отмена</button>
          <button class="btn btn-primary" id="sendComposeBtn"><i data-feather="send"></i> Отправить</button>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
  feather.replace();

  // Обработка файлов
  const attachedFiles = [];
  const fileInput = document.getElementById('composeFileInput');
  fileInput.addEventListener('change', () => {
    Array.from(fileInput.files).forEach(f => {
      if (!attachedFiles.find(x => x.name === f.name)) attachedFiles.push(f);
    });
    renderComposeAttachments(attachedFiles);
    fileInput.value = '';
  });

  // Отправка
  document.getElementById('sendComposeBtn').addEventListener('click', async () => {
    const to = document.getElementById('composeTo').value.trim();
    const subject = document.getElementById('composeSubject').value.trim();
    const body = document.getElementById('composeBody').value.trim();
    if (!to || !subject || !body) { toast('Заполните все поля', '', 'warning'); return; }

    const btn = document.getElementById('sendComposeBtn');
    btn.disabled = true; btn.innerHTML = '<i data-feather="loader"></i> Отправляю...'; feather.replace();

    try {
      if (attachedFiles.length > 0) {
        const formData = new FormData();
        formData.append('configId', document.getElementById('composeFrom').value);
        formData.append('to', to);
        formData.append('subject', subject);
        formData.append('body', body);
        attachedFiles.forEach(f => formData.append('attachments', f));
        await api.sendEmailWithAttachments(formData);
      } else {
        await api.sendEmail({ configId: document.getElementById('composeFrom').value, to, subject, body });
      }
      toast('Письмо отправлено!', to, 'success');
      document.getElementById('composeModal').remove();
    } catch (err) {
      toast('Ошибка SMTP', err.message, 'warning');
      btn.disabled = false; btn.innerHTML = '<i data-feather="send"></i> Отправить'; feather.replace();
    }
  });
}

function renderComposeAttachments(files) {
  const row = document.getElementById('composeAttachRow');
  const list = document.getElementById('composeAttachList');
  const count = document.getElementById('composeAttachCount');
  if (!row || !list) return;
  row.style.display = files.length > 0 ? 'flex' : 'none';
  list.innerHTML = files.map((f, i) => `
    <span class="attach-chip">
      <i data-feather="${getFileIcon ? getFileIcon(f.name) : 'file'}"></i>
      ${f.name} <small>(${(f.size/1024).toFixed(1)} KB)</small>
      <button onclick="composeRemoveAttach(${i})" style="background:none;border:none;cursor:pointer;color:var(--muted);padding:0 2px">✕</button>
    </span>
  `).join('');
  if (count) count.textContent = files.length > 0 ? `📎 ${files.length} вложений` : '';
  feather.replace();
  // Store ref globally for remove
  window._composeFiles = files;
}

function composeRemoveAttach(idx) {
  if (window._composeFiles) {
    window._composeFiles.splice(idx, 1);
    renderComposeAttachments(window._composeFiles);
  }
}

function composeUpdateSignature(select) {
  const sig = select.options[select.selectedIndex]?.dataset.sig || '';
  const ta = document.getElementById('composeBody');
  if (!ta) return;
  // Заменяем блок подписи (после последнего \n\n--)
  const val = ta.value;
  const sigMarker = '\n\n--\n';
  const sigIdx = val.lastIndexOf(sigMarker);
  if (sigIdx !== -1) {
    ta.value = val.substring(0, sigIdx) + (sig ? sigMarker + sig : '');
  } else if (sig) {
    ta.value = val + sigMarker + sig;
  }
}

function toggleSignature() {
  const ta = document.getElementById('composeBody');
  if (!ta) return;
  const val = ta.value;
  const sigMarker = '\n\n--\n';
  const sigIdx = val.lastIndexOf(sigMarker);
  const btn = document.getElementById('sigToggleBtn');
  if (sigIdx !== -1) {
    ta.value = val.substring(0, sigIdx);
    if (btn) btn.style.opacity = '0.5';
  } else {
    const sel = document.getElementById('composeFrom');
    const sig = sel?.options[sel.selectedIndex]?.dataset.sig || '';
    if (sig) { ta.value = val + sigMarker + sig; if (btn) btn.style.opacity = '1'; }
    else toast('Подпись не настроена', 'Добавьте подпись в настройках ящика', 'info');
  }
}

/* =============== REPORTS =============== */
async function loadReports() {
  $('#viewsContainer').innerHTML = `
    <section class="view active" data-view="reports">
      <div class="page-head">
        <div><h1>Отчёты</h1><p class="muted">Аналитика по сотрудникам, заявкам и КП</p></div>
        <div class="page-head-actions" style="flex-wrap:wrap;gap:8px">
          <input type="date" id="reportFrom" class="inp-small"/>
          <input type="date" id="reportTo"   class="inp-small"/>
          <button class="btn btn-primary" id="applyReportFilter"><i data-feather="filter"></i> <span class="btn-label">Применить</span></button>
        </div>
      </div>
      <div class="report-tabs">
        <button class="report-tab active" onclick="switchReportTab('staff',this)">👥 Сотрудники</button>
        <button class="report-tab" onclick="switchReportTab('proposals',this)">📋 КП</button>
        <button class="report-tab" onclick="switchReportTab('leads',this)">📊 Заявки</button>
      </div>
      <div id="reportContent"><div class="report-loading"><i data-feather="loader"></i> Загрузка...</div></div>
    </section>
  `;
  feather.replace();

  const now = new Date();
  const y = now.getFullYear(), m = String(now.getMonth()+1).padStart(2,'0');
  const lastDay = new Date(y, now.getMonth()+1, 0).getDate();
  document.getElementById('reportFrom').value = `${y}-${m}-01`;
  document.getElementById('reportTo').value   = `${y}-${m}-${String(lastDay).padStart(2,'0')}`;

  document.getElementById('applyReportFilter').addEventListener('click', () => {
    const active = document.querySelector('.report-tab.active');
    const tab = active?.dataset?.tab || 'staff';
    renderReportTab(tab);
  });

  renderReportTab('staff');
}

let currentReportTab = 'staff';
function switchReportTab(tab, btn) {
  currentReportTab = tab;
  document.querySelectorAll('.report-tab').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  btn.dataset.tab = tab;
  renderReportTab(tab);
}

async function renderReportTab(tab) {
  const el = document.getElementById('reportContent');
  if (!el) return;
  el.innerHTML = '<div class="report-loading"><i data-feather="loader"></i> Загрузка данных...</div>';
  feather.replace();

  const from = document.getElementById('reportFrom')?.value || '';
  const to   = document.getElementById('reportTo')?.value || '';
  const params = `?${from?'from='+from:''}${from&&to?'&':''}${to?'to='+to:''}`;

  if (tab === 'staff')     await renderStaffReport(params, el);
  if (tab === 'proposals') await renderProposalsReport(params, el);
  if (tab === 'leads')     await renderLeadsReport(params, el);
}


async function renderStaffReport(params, el) {

  try {
    const [usersRes, leadsRes, summaryRes] = await Promise.all([
      api.getReportsUsers(params),
      api.getReportsLeads(params),
      api.getReportsSummary()
    ]);

    const users = usersRes.data || [];
    const { byStatus = [], bySource = [], recentDynamic = [] } = leadsRes.data || {};
    const summary = summaryRes.data || {};

    const getRoleColor = r => ({ admin: '#ef4444', coordinator: '#a78bfa', manager: '#60a5fa', engineer: '#22c55e', accountant: '#f59e0b' }[r] || '#8a98b3');

    el.innerHTML = `
      <!-- KPI Summary -->
      <div class="kpi-grid" style="margin-bottom:24px">
        <div class="kpi-card">
          <span class="kpi-label">Заявок в этом месяце</span>
          <div class="kpi-value">${summary.thisMonth?.count || 0}</div>
          <div class="kpi-change ${(summary.thisMonth?.count||0) >= (summary.lastMonth?.count||0) ? 'pos' : 'neg'}">
            ${summary.lastMonth?.count ? Math.round(((summary.thisMonth?.count||0)/(summary.lastMonth?.count||1)-1)*100) + '% к прошлому' : ''}
          </div>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Завершено в этом месяце</span>
          <div class="kpi-value">${summary.thisMonth?.won || 0}</div>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Просроченных задач</span>
          <div class="kpi-value" style="color:${(summary.overdueTasks||0) > 0 ? '#ef4444' : '#22c55e'}">${summary.overdueTasks || 0}</div>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Выручка (этот месяц)</span>
          <div class="kpi-value" style="font-size:18px">${((summary.thisMonth?.revenue || 0) / 1000000).toFixed(1)} млн ₸</div>
        </div>
      </div>

      <!-- По сотрудникам -->
      <div class="panel" style="margin-bottom:20px">
        <div style="font-weight:700;font-size:15px;margin-bottom:16px;display:flex;align-items:center;gap:8px"><i data-feather="users"></i> Эффективность по сотрудникам</div>
        <div class="table-wrap">
          <table class="table">
            <thead><tr>
              <th>Сотрудник</th><th>Роль</th><th>Заявок всего</th><th>В работе</th><th>Завершено</th><th>Конверсия</th><th>Задач</th><th>Выполнено задач</th><th>Выручка</th>
            </tr></thead>
            <tbody>
              ${users.length === 0 ? '<tr><td colspan="9" style="text-align:center;color:var(--muted);padding:20px">Нет данных</td></tr>' :
                users.map(s => `
                  <tr>
                    <td>
                      <div style="display:flex;align-items:center;gap:8px">
                        <img src="${s.user.avatar || `https://ui-avatars.com/api/?name=${encodeURIComponent(s.user.name)}&background=14b8a6&color=fff&size=32`}" style="width:30px;height:30px;border-radius:50%;object-fit:cover"/>
                        <div>
                          <div style="font-weight:600;font-size:13px">${s.user.name}</div>
                          ${s.user.department ? `<div style="font-size:11px;color:var(--muted)">${s.user.department}</div>` : ''}
                        </div>
                      </div>
                    </td>
                    <td><span class="status-badge" style="background:${getRoleColor(s.user.role)}22;color:${getRoleColor(s.user.role)}">${getRoleName(s.user.role)}</span></td>
                    <td style="text-align:center;font-weight:600">${s.leads.total}</td>
                    <td style="text-align:center">${s.leads.inWork}</td>
                    <td style="text-align:center;color:#22c55e;font-weight:600">${s.leads.won}</td>
                    <td style="text-align:center">
                      <div style="display:flex;align-items:center;gap:6px">
                        <div style="flex:1;height:6px;background:var(--line);border-radius:3px;min-width:40px">
                          <div style="height:6px;background:${s.conversionRate > 50 ? '#22c55e' : s.conversionRate > 25 ? '#f59e0b' : '#ef4444'};border-radius:3px;width:${s.conversionRate}%"></div>
                        </div>
                        <span style="font-size:12px;font-weight:600;min-width:30px">${s.conversionRate}%</span>
                      </div>
                    </td>
                    <td style="text-align:center">${s.tasks.total}</td>
                    <td style="text-align:center">
                      ${s.tasks.total > 0 ? `
                        <div style="display:flex;align-items:center;gap:6px">
                          <div style="flex:1;height:6px;background:var(--line);border-radius:3px;min-width:40px">
                            <div style="height:6px;background:#22c55e;border-radius:3px;width:${s.taskCompletionRate}%"></div>
                          </div>
                          <span style="font-size:12px">${s.taskCompletionRate}%</span>
                        </div>` : '<span class="muted">—</span>'}
                    </td>
                    <td style="text-align:right;font-weight:600;color:${s.revenue > 0 ? '#22c55e' : 'var(--muted)'}">${s.revenue > 0 ? (s.revenue/1000000).toFixed(2) + ' млн ₸' : '—'}</td>
                  </tr>
                `).join('')}
            </tbody>
          </table>
        </div>
      </div>

      <!-- По статусам и источникам -->
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-bottom:20px">
        <div class="panel">
          <div style="font-weight:700;font-size:14px;margin-bottom:14px;display:flex;align-items:center;gap:8px"><i data-feather="pie-chart"></i> Воронка заявок</div>
          ${byStatus.map(s => {
            const total = byStatus.reduce((a, b) => a + b.count, 0) || 1;
            const pct = Math.round((s.count / total) * 100);
            const colors = {'Новая':'#60a5fa','В работе':'#f59e0b','Ожидает КП':'#a78bfa','Завершена':'#22c55e','Отклонена':'#ef4444'};
            const c = colors[s._id] || '#8a98b3';
            return `<div style="display:flex;align-items:center;gap:10px;margin-bottom:8px">
              <div style="width:10px;height:10px;border-radius:50%;background:${c};flex-shrink:0"></div>
              <div style="flex:1;font-size:13px">${s._id}</div>
              <div style="flex:2;height:8px;background:var(--line);border-radius:4px">
                <div style="height:8px;background:${c};border-radius:4px;width:${pct}%"></div>
              </div>
              <div style="min-width:55px;text-align:right;font-size:12px;font-weight:600">${s.count} (${pct}%)</div>
            </div>`;
          }).join('') || '<p class="muted" style="font-size:13px">Нет данных</p>'}
        </div>
        <div class="panel">
          <div style="font-weight:700;font-size:14px;margin-bottom:14px;display:flex;align-items:center;gap:8px"><i data-feather="zap"></i> Источники заявок</div>
          ${bySource.map((s, i) => {
            const total = bySource.reduce((a, b) => a + b.count, 0) || 1;
            const pct = Math.round((s.count / total) * 100);
            const colors = ['#14b8a6','#60a5fa','#f59e0b','#a78bfa','#22c55e','#ef4444','#f97316'];
            const c = colors[i % colors.length];
            return `<div style="display:flex;align-items:center;gap:10px;margin-bottom:8px">
              <div style="width:10px;height:10px;border-radius:50%;background:${c};flex-shrink:0"></div>
              <div style="flex:1;font-size:13px">${s._id || 'Не указан'}</div>
              <div style="flex:2;height:8px;background:var(--line);border-radius:4px">
                <div style="height:8px;background:${c};border-radius:4px;width:${pct}%"></div>
              </div>
              <div style="min-width:55px;text-align:right;font-size:12px;font-weight:600">${s.count} (${pct}%)</div>
            </div>`;
          }).join('') || '<p class="muted" style="font-size:13px">Нет данных</p>'}
        </div>
      </div>

      <!-- Топ менеджеры -->
      ${(summary.topManagers||[]).length > 0 ? `
      <div class="panel">
        <div style="font-weight:700;font-size:14px;margin-bottom:14px;display:flex;align-items:center;gap:8px"><i data-feather="award"></i> Топ менеджеры за всё время</div>
        <div style="display:flex;gap:12px;flex-wrap:wrap">
          ${(summary.topManagers||[]).map((m, i) => `
            <div style="background:var(--panel-2);border:1px solid var(--line);border-radius:12px;padding:16px;display:flex;align-items:center;gap:12px;min-width:200px">
              <div style="font-size:20px;font-weight:800;color:${['#f59e0b','#94a3b8','#cd7f32'][i]||'var(--muted)'}">#{i+1}</div>
              <img src="${m.avatar || `https://ui-avatars.com/api/?name=${encodeURIComponent(m.name)}&background=14b8a6&color=fff&size=32`}" style="width:36px;height:36px;border-radius:50%;object-fit:cover"/>
              <div>
                <div style="font-weight:600;font-size:13px">${m.name}</div>
                <div style="font-size:12px;color:var(--muted)">${m.count} заявок · ${m.won} завершено</div>
              </div>
            </div>
          `).join('')}
        </div>
      </div>` : ''}
    `;
    feather.replace();
  } catch (err) {
    el.innerHTML = `<div style="padding:40px;text-align:center;color:#ef4444"><i data-feather="alert-circle"></i><p>${err.message}</p></div>`;
    feather.replace();
    toast('Ошибка загрузки отчётов', err.message, 'warning');
  }
}


/* =============== SETTINGS =============== */
async function loadSettings() {
  const isAdmin = currentUser && currentUser.role === 'admin';

  // Если admin — грузим всех юзеров, иначе активных
  let usersForSettings = allUsers;
  if (isAdmin) {
    try {
      const res = await api.getAllUsers();
      usersForSettings = res.data || allUsers;
    } catch (e) {}
  }

  $('#viewsContainer').innerHTML = `
    <section class="view active" data-view="settings">
      <div class="page-head"><div><h1>Настройки</h1><p class="muted">Интеграции, пользователи, почта.</p></div></div>
      <div class="settings-grid">
        <div class="panel settings-card">
          <h3><i data-feather="mail"></i> IMAP / SMTP</h3>
          <p class="muted">Подключение почтовых ящиков. Поддерживаются: Beget, Gmail, Яндекс, Mail.ru, Outlook, любой IMAP-сервер.</p>
          <div style="margin-top:10px;display:flex;gap:8px">
            <button class="btn btn-primary" onclick="openImapSettings()"><i data-feather="settings"></i> Управление ящиками</button>
            <button class="btn btn-ghost" onclick="openComposeModal()"><i data-feather="edit-3"></i> Написать письмо</button>
          </div>
        </div>

        <div class="panel settings-card">
          <h3><i data-feather="shopping-cart"></i> WooCommerce</h3>
          <p class="muted">Синхронизация товаров с сайтом.</p>
          <div class="form" style="margin-top:10px">
            <label>URL сайта<input value="https://qareket.kz"/></label>
            <button class="btn btn-primary" onclick="toast('Синхронизация', 'В разработке', 'info')"><i data-feather="refresh-cw"></i> Синхронизировать</button>
          </div>
        </div>

        <div class="panel settings-card" style="grid-column:1 / -1">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px">
            <h3 style="margin:0"><i data-feather="users"></i> Пользователи (${usersForSettings.length})</h3>
            ${isAdmin ? `<button class="btn btn-primary" id="addUserBtn"><i data-feather="user-plus"></i> Добавить пользователя</button>` : ''}
          </div>
          <div class="table-wrap">
            <table class="table">
              <thead><tr><th>Пользователь</th><th>Email</th><th>Роль</th><th>Отдел</th><th>Статус</th>${isAdmin ? '<th>Действия</th>' : ''}</tr></thead>
              <tbody>
                ${usersForSettings.map(u => `
                  <tr>
                    <td>
                      <div style="display:flex;align-items:center;gap:8px">
                        <img src="${u.avatar || `https://ui-avatars.com/api/?name=${encodeURIComponent(u.name)}&background=14b8a6&color=fff&size=32`}" style="width:32px;height:32px;border-radius:50%;object-fit:cover"/>
                        <div><div style="font-weight:500">${u.name}</div>${u.phone ? `<div style="font-size:11px;color:var(--muted)">${u.phone}</div>` : ''}</div>
                      </div>
                    </td>
                    <td style="font-size:13px">${u.email || '—'}</td>
                    <td><span class="badge">${getRoleName(u.role)}</span></td>
                    <td style="font-size:13px;color:var(--muted)">${u.department || '—'}</td>
                    <td><span class="status-pill ${u.isActive ? 'ok' : ''}">${u.isActive ? 'Активен' : 'Деактивирован'}</span></td>
                    ${isAdmin ? `<td style="display:flex;gap:4px">
                      <button class="row-action" title="Редактировать" onclick="openEditUserModal('${u._id}')"><i data-feather="edit-2" style="width:12px;height:12px"></i></button>
                      ${u._id !== currentUser._id ? `
                        <button class="row-action" title="${u.isActive ? 'Деактивировать' : 'Активировать'}" onclick="toggleUserActive('${u._id}', '${u.name.replace(/'/g,"\'")}', ${u.isActive})" style="color:${u.isActive ? '#f59e0b' : '#22c55e'}"><i data-feather="${u.isActive ? 'user-x' : 'user-check'}" style="width:12px;height:12px"></i></button>
                        <button class="row-action" title="Удалить навсегда" onclick="deleteUserPermanently('${u._id}', '${u.name.replace(/'/g,"\'")}')" style="color:#ef4444"><i data-feather="trash-2" style="width:12px;height:12px"></i></button>
                      ` : ''}
                    </td>` : ''}
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  `;

  feather.replace();

  if (isAdmin) {
    $('#addUserBtn')?.addEventListener('click', () => openCreateUserModal());
  }
}

/* =============== USER MODALS =============== */
function openCreateUserModal() {
  const modal = document.createElement('div');
  modal.className = 'modal open';
  modal.id = 'createUserModal';
  modal.innerHTML = `
    <div class="modal-card">
      <div class="modal-head">
        <h3><i data-feather="user-plus"></i> Новый пользователь</h3>
        <button class="icon-btn" onclick="document.getElementById('createUserModal').remove()"><i data-feather="x"></i></button>
      </div>
      <div class="modal-body">
        <div class="form">
          <div class="row">
            <label>Имя *<input id="newUserName" placeholder="Иван Иванов"/></label>
            <label>Email *<input id="newUserEmail" type="email" placeholder="ivan@qareket.kz"/></label>
          </div>
          <div class="row">
            <label>Пароль *<input id="newUserPass" type="password" placeholder="Минимум 6 символов"/></label>
            <label>Роль
              <select id="newUserRole">
                <option value="manager">Менеджер</option>
                <option value="coordinator">Координатор</option>
                <option value="engineer">Инженер</option>
                <option value="accountant">Бухгалтер</option>
                <option value="admin">Администратор</option>
              </select>
            </label>
          </div>
          <div class="row">
            <label>Телефон<input id="newUserPhone" placeholder="+7 (7XX) XXX-XX-XX"/></label>
            <label>Отдел<input id="newUserDept" placeholder="Продажи, Инженерный..."/></label>
          </div>
        </div>
      </div>
      <div class="modal-foot">
        <button class="btn btn-ghost" onclick="document.getElementById('createUserModal').remove()">Отмена</button>
        <button class="btn btn-primary" id="saveNewUserBtn"><i data-feather="check"></i> Создать</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
  feather.replace();

  $('#saveNewUserBtn').addEventListener('click', async () => {
    const name = $('#newUserName').value.trim();
    const email = $('#newUserEmail').value.trim();
    const password = $('#newUserPass').value;

    if (!name || !email || !password) { toast('Заполните обязательные поля', '', 'warning'); return; }
    if (password.length < 6) { toast('Пароль минимум 6 символов', '', 'warning'); return; }

    try {
      await api.createUser({
        name, email, password,
        role: $('#newUserRole').value,
        phone: $('#newUserPhone').value,
        department: $('#newUserDept').value
      });
      document.getElementById('createUserModal').remove();
      toast('Пользователь создан', `${name} (${email})`, 'success');

      // Обновляем кэш пользователей
      const res = await api.getUsers();
      allUsers = res.data || [];

      loadSettings();
    } catch (err) {
      toast('Ошибка создания', err.message, 'warning');
    }
  });
}

async function openEditUserModal(userId) {
  let user;
  try {
    const res = await api.request(`/users/${userId}`);
    user = res.data;
  } catch (err) {
    toast('Ошибка', err.message, 'warning');
    return;
  }

  const modal = document.createElement('div');
  modal.className = 'modal open';
  modal.id = 'editUserModal';
  modal.innerHTML = `
    <div class="modal-card">
      <div class="modal-head">
        <h3><i data-feather="edit-2"></i> Редактировать: ${user.name}</h3>
        <button class="icon-btn" onclick="document.getElementById('editUserModal').remove()"><i data-feather="x"></i></button>
      </div>
      <div class="modal-body">
        <div class="form">
          <div class="row">
            <label>Имя *<input id="editUserName" value="${user.name}"/></label>
            <label>Email<input value="${user.email}" readonly style="opacity:.6"/></label>
          </div>
          <div class="row">
            <label>Новый пароль (оставьте пустым для сохранения)<input id="editUserPass" type="password" placeholder="Новый пароль..."/></label>
            <label>Роль
              <select id="editUserRole">
                <option value="manager" ${user.role === 'manager' ? 'selected' : ''}>Менеджер</option>
                <option value="coordinator" ${user.role === 'coordinator' ? 'selected' : ''}>Координатор</option>
                <option value="engineer" ${user.role === 'engineer' ? 'selected' : ''}>Инженер</option>
                <option value="accountant" ${user.role === 'accountant' ? 'selected' : ''}>Бухгалтер</option>
                <option value="admin" ${user.role === 'admin' ? 'selected' : ''}>Администратор</option>
              </select>
            </label>
          </div>
          <div class="row">
            <label>Телефон<input id="editUserPhone" value="${user.phone || ''}"/></label>
            <label>Отдел<input id="editUserDept" value="${user.department || ''}"/></label>
          </div>
        </div>
      </div>
      <div class="modal-foot">
        <button class="btn btn-ghost" onclick="document.getElementById('editUserModal').remove()">Отмена</button>
        <button class="btn btn-primary" id="saveEditUserBtn"><i data-feather="save"></i> Сохранить</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
  feather.replace();

  $('#saveEditUserBtn').addEventListener('click', async () => {
    const updates = {
      name: $('#editUserName').value.trim(),
      role: $('#editUserRole').value,
      phone: $('#editUserPhone').value.trim(),
      department: $('#editUserDept').value.trim()
    };
    const newPass = $('#editUserPass').value;
    if (newPass) {
      if (newPass.length < 6) { toast('Пароль минимум 6 символов', '', 'warning'); return; }
      updates.password = newPass;
    }

    try {
      await api.updateUser(userId, updates);
      document.getElementById('editUserModal').remove();
      toast('Пользователь обновлён', updates.name, 'success');

      const res = await api.getUsers();
      allUsers = res.data || [];
      loadSettings();
    } catch (err) {
      toast('Ошибка сохранения', err.message, 'warning');
    }
  });
}

async function toggleUserActive(userId, name, isActive) {
  const action = isActive ? 'деактивировать' : 'активировать';
  if (!confirm(`${isActive ? 'Деактивировать' : 'Активировать'} пользователя "${name}"?`)) return;
  try {
    await api.activateUser(userId, !isActive);
    toast(`Пользователь ${isActive ? 'деактивирован' : 'активирован'}`, name, 'success');
    const res = await api.getAllUsers().catch(() => api.getUsers());
    allUsers = (res.data || []).filter(u => u.isActive);
    loadSettings();
  } catch (err) { toast('Ошибка', err.message, 'warning'); }
}

async function deleteUserPermanently(userId, name) {
  if (!confirm(`УДАЛИТЬ пользователя "${name}" навсегда? Это необратимо!`)) return;
  if (!confirm(`Вы уверены? Все заявки и задачи этого пользователя останутся, но он потеряет доступ навсегда.`)) return;
  try {
    await api.deleteUserPermanently(userId);
    toast('Пользователь удалён', name, 'success');
    const res = await api.getAllUsers().catch(() => api.getUsers());
    allUsers = (res.data || []).filter(u => u.isActive);
    loadSettings();
  } catch (err) { toast('Ошибка', err.message, 'warning'); }
}

/* =============== STUB =============== */
/* =============== CALENDAR =============== */
// LocalStorage для событий (до бэкенда)
const CAL_KEY = 'qar_calendar_events';
let calEvents = JSON.parse(localStorage.getItem(CAL_KEY) || '[]');
let calDate = new Date(); // текущий отображаемый месяц
let calSelectedDate = null;
let calReminderTimers = {};

function saveCalEvents() {
  localStorage.setItem(CAL_KEY, JSON.stringify(calEvents));
}

function calEventsForDate(dateStr) {
  return calEvents.filter(e => e.date === dateStr);
}

const CAL_MONTHS_RU = ['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];
const CAL_DOW_RU = ['Пн','Вт','Ср','Чт','Пт','Сб','Вс'];
const CAL_TYPE_LABELS = { reminder: 'Напоминание', meeting: 'Встреча', task: 'Задача', event: 'Событие' };
const CAL_TYPE_COLORS = { reminder: '#f59e0b', meeting: '#818cf8', task: '#22c55e', event: '#14b8a6' };

function dateStr(d) {
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}

function scheduleReminders() {
  // Очищаем старые таймеры
  Object.values(calReminderTimers).forEach(t => clearTimeout(t));
  calReminderTimers = {};

  const now = new Date();
  calEvents.forEach(ev => {
    if (!ev.reminderAt) return;
    const remTime = new Date(ev.reminderAt).getTime();
    const diff = remTime - now.getTime();
    if (diff > 0 && diff < 7 * 24 * 60 * 60 * 1000) {
      calReminderTimers[ev.id] = setTimeout(() => {
        toast(`🔔 Напоминание: ${ev.title}`, ev.note || '', 'warning');
        playNotifSound();
        addNotification({ title: `🔔 ${ev.title}`, body: ev.note || CAL_TYPE_LABELS[ev.type] || '', icon: 'calendar', color: CAL_TYPE_COLORS[ev.type] || '#f59e0b' });
      }, diff);
    }
  });
}

function loadCalendar() {
  renderCalendarView();
  scheduleReminders();
}

function renderCalendarView() {
  const today = new Date();
  const year = calDate.getFullYear();
  const month = calDate.getMonth();

  // Первый день месяца (пн=0)
  const firstDay = new Date(year, month, 1);
  let startDow = firstDay.getDay() - 1; if (startDow < 0) startDow = 6;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const daysInPrevMonth = new Date(year, month, 0).getDate();

  // Формируем ячейки
  let cells = [];
  for (let i = startDow - 1; i >= 0; i--) {
    cells.push({ d: daysInPrevMonth - i, month: month - 1, year, other: true });
  }
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({ d, month, year, other: false });
  }
  const remaining = 42 - cells.length;
  for (let d = 1; d <= remaining; d++) {
    cells.push({ d, month: month + 1, year, other: true });
  }

  const todayStr = dateStr(today);
  const selStr = calSelectedDate || todayStr;

  const gridHTML = cells.map(cell => {
    const cellDate = new Date(cell.year, cell.month, cell.d);
    const ds = dateStr(cellDate);
    const evs = calEventsForDate(ds);
    const isToday = ds === todayStr;
    const isSel = ds === selStr;
    const evDots = evs.slice(0, 3).map(e =>
      `<span class="cal-event-dot ${e.type || ''}" title="${e.title}">${e.title}</span>`
    ).join('');
    return `<div class="cal-day${cell.other ? ' other-month' : ''}${isToday ? ' today' : ''}${isSel ? ' selected' : ''}"
      onclick="calSelectDate('${ds}')" data-date="${ds}">
      <div class="cal-day-num">${cell.d}</div>
      ${evDots}
      ${evs.length > 3 ? `<span style="font-size:10px;color:var(--muted)">+${evs.length-3} ещё</span>` : ''}
    </div>`;
  }).join('');

  const selEvents = calEventsForDate(selStr);
  const selDateObj = new Date(selStr + 'T00:00:00');
  const selLabel = selDateObj.toLocaleDateString('ru-RU', { weekday:'long', day:'numeric', month:'long' });

  const detailHTML = `
    <div class="cal-detail-panel">
      <h4 style="text-transform:capitalize">${selLabel}</h4>
      ${selEvents.length === 0 ? '<p class="muted" style="font-size:13px">Нет событий. Нажмите «Добавить».</p>' : ''}
      ${selEvents.map(ev => `
        <div class="cal-event-item" onclick="openCalEventModal('${ev.id}')">
          <div class="cal-event-color" style="background:${CAL_TYPE_COLORS[ev.type] || '#14b8a6'}"></div>
          <div>
            <div class="cal-event-title">${ev.title}</div>
            <div class="cal-event-time">
              ${ev.time ? `⏰ ${ev.time}` : ''}
              ${ev.reminderAt ? ` · 🔔 ${new Date(ev.reminderAt).toLocaleString('ru-RU',{hour:'2-digit',minute:'2-digit'})}` : ''}
            </div>
            ${ev.note ? `<div style="font-size:11px;color:var(--muted);margin-top:3px">${ev.note}</div>` : ''}
          </div>
          <button class="icon-btn" style="margin-left:auto;color:#ef4444" title="Удалить" onclick="event.stopPropagation();deleteCalEvent('${ev.id}')"><i data-feather="trash-2" style="width:13px;height:13px"></i></button>
        </div>
      `).join('')}
      <button class="btn btn-primary cal-add-btn" style="margin-top:12px" onclick="openCalEventModal(null, '${selStr}')">
        <i data-feather="plus"></i> Добавить событие
      </button>
    </div>
  `;

  $('#viewsContainer').innerHTML = `
    <section class="view active" data-view="calendar">
      <div class="page-head">
        <div><h1>Календарь</h1><p class="muted">Планируй встречи, задачи и напоминания</p></div>
      </div>
      <div class="cal-layout">
        <div class="cal-main">
          <div class="panel">
            <div class="cal-header" style="margin-bottom:16px">
              <button class="btn btn-ghost" onclick="calPrevMonth()"><i data-feather="chevron-left"></i></button>
              <h2>${CAL_MONTHS_RU[month]} ${year}</h2>
              <button class="btn btn-ghost" onclick="calNextMonth()"><i data-feather="chevron-right"></i></button>
              <button class="btn btn-ghost" onclick="calGoToday()">Сегодня</button>
            </div>
            <div class="cal-grid">
              ${CAL_DOW_RU.map(d => `<div class="cal-dow">${d}</div>`).join('')}
              ${gridHTML}
            </div>
          </div>
        </div>
        <div class="cal-sidebar">
          ${detailHTML}
        </div>
      </div>
    </section>
  `;
  feather.replace();
}

function calSelectDate(ds) {
  calSelectedDate = ds;
  renderCalendarView();
}

function calPrevMonth() {
  calDate = new Date(calDate.getFullYear(), calDate.getMonth() - 1, 1);
  renderCalendarView();
}

function calNextMonth() {
  calDate = new Date(calDate.getFullYear(), calDate.getMonth() + 1, 1);
  renderCalendarView();
}

function calGoToday() {
  calDate = new Date();
  calSelectedDate = dateStr(new Date());
  renderCalendarView();
}

function openCalEventModal(eventId, defaultDate) {
  const existing = eventId ? calEvents.find(e => e.id === eventId) : null;
  const targetDate = existing ? existing.date : (defaultDate || dateStr(new Date()));

  const modal = document.createElement('div');
  modal.className = 'modal open';
  modal.id = 'calEventModal';

  const titleVal = existing ? existing.title : '';
  const noteVal = existing ? (existing.note || '') : '';
  const timeVal = existing ? (existing.time || '') : '';
  const typeVal = existing ? (existing.type || 'reminder') : 'reminder';
  const remVal = existing && existing.reminderAt
    ? new Date(existing.reminderAt).toISOString().slice(0,16)
    : `${targetDate}T09:00`;

  modal.innerHTML = `
    <div class="modal-card">
      <div class="modal-head">
        <h3><i data-feather="calendar"></i> ${existing ? 'Редактировать' : 'Новое'} событие</h3>
        <button class="icon-btn" onclick="document.getElementById('calEventModal').remove()"><i data-feather="x"></i></button>
      </div>
      <div class="modal-body">
        <div class="form">
          <label>Название *<input id="calEvTitle" value="${titleVal}" placeholder="Встреча с Саней..."/></label>
          <div class="row">
            <label>Тип
              <select id="calEvType">
                <option value="reminder" ${typeVal==='reminder'?'selected':''}>🔔 Напоминание</option>
                <option value="meeting" ${typeVal==='meeting'?'selected':''}>🤝 Встреча</option>
                <option value="task" ${typeVal==='task'?'selected':''}>✅ Задача</option>
                <option value="event" ${typeVal==='event'?'selected':''}>📅 Событие</option>
              </select>
            </label>
            <label>Время<input id="calEvTime" type="time" value="${timeVal}"/></label>
          </div>
          <label>Заметка<textarea id="calEvNote" rows="2" placeholder="Детали...">${noteVal}</textarea></label>
          <label>Напоминание
            <input id="calEvReminder" type="datetime-local" value="${remVal}"/>
          </label>
          <p class="muted" style="font-size:11px">Звуковое уведомление придёт в указанное время (вкладка должна быть открыта)</p>
        </div>
      </div>
      <div class="modal-foot">
        <button class="btn btn-ghost" onclick="document.getElementById('calEventModal').remove()">Отмена</button>
        <button class="btn btn-primary" onclick="saveCalEvent('${eventId || ''}', '${targetDate}')">
          <i data-feather="check"></i> ${existing ? 'Сохранить' : 'Добавить'}
        </button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
  feather.replace();
}

function saveCalEvent(eventId, targetDate) {
  const title = document.getElementById('calEvTitle')?.value?.trim();
  if (!title) { toast('Введите название', '', 'warning'); return; }

  const ev = {
    id: eventId || ('ev_' + Date.now()),
    date: targetDate,
    title,
    type: document.getElementById('calEvType')?.value || 'reminder',
    time: document.getElementById('calEvTime')?.value || '',
    note: document.getElementById('calEvNote')?.value?.trim() || '',
    reminderAt: document.getElementById('calEvReminder')?.value
      ? new Date(document.getElementById('calEvReminder').value).toISOString()
      : null
  };

  if (eventId) {
    const idx = calEvents.findIndex(e => e.id === eventId);
    if (idx !== -1) calEvents[idx] = ev;
  } else {
    calEvents.push(ev);
  }

  saveCalEvents();
  scheduleReminders();
  document.getElementById('calEventModal')?.remove();
  calSelectedDate = targetDate;
  renderCalendarView();
  toast(eventId ? 'Событие обновлено' : 'Событие добавлено', title, 'success');
}

function deleteCalEvent(eventId) {
  if (!confirm('Удалить событие?')) return;
  calEvents = calEvents.filter(e => e.id !== eventId);
  saveCalEvents();
  if (calReminderTimers[eventId]) { clearTimeout(calReminderTimers[eventId]); delete calReminderTimers[eventId]; }
  renderCalendarView();
  toast('Событие удалено', '', 'success');
}

function renderStub(view) {
  const titles = {
    projects: 'Проекты', reports: 'Отчёты'
  };
  $('#viewsContainer').innerHTML = `
    <section class="view active" data-view="${view}">
      <div class="page-head"><h1>${titles[view] || view}</h1></div>
      <div class="panel"><div class="empty"><i data-feather="tool"></i><p>Раздел в разработке.</p></div></div>
    </section>
  `;
  feather.replace();
}

/* =============== INIT =============== */
document.addEventListener('DOMContentLoaded', () => {
  initAuth();
});


/* =============== PROPOSALS =============== */
// =============== PROPOSALS ===============

const PROPOSAL_STATUS_COLORS = {
  'Черновик':  '#64748b',
  'Отправлено':'#3b82f6',
  'Просмотрено':'#a855f7',
  'Принято':   '#22c55e',
  'Отклонено': '#ef4444',
  'Просрочено':'#f59e0b'
};

async function loadProposals() {
  try {
    const res = await api.getProposals();
    const proposals = res.data || [];

    $('#viewsContainer').innerHTML = `
      <section class="view active" data-view="proposals">
        <div class="page-head">
          <div><h1>Коммерческие предложения</h1><p class="muted">Создавайте КП, отправляйте клиентам, скачивайте PDF</p></div>
          <button class="btn btn-primary" onclick="openCreateProposalModal()"><i data-feather="plus"></i> Новое КП</button>
        </div>

        ${proposals.length === 0 ? `
          <div class="panel" style="display:flex;flex-direction:column;align-items:center;padding:60px;gap:16px;text-align:center">
            <i data-feather="file-text" style="width:48px;height:48px;color:var(--muted)"></i>
            <h3>Нет коммерческих предложений</h3>
            <p class="muted">Создайте первое КП</p>
            <button class="btn btn-primary" onclick="openCreateProposalModal()"><i data-feather="plus"></i> Создать КП</button>
          </div>
        ` : `
        <div class="panel" style="overflow:auto">
          <table class="table" style="min-width:780px">
            <thead>
              <tr>
                <th>№ КП</th>
                <th>Название</th>
                <th>Клиент</th>
                <th>Менеджер</th>
                <th>Сумма</th>
                <th>Статус</th>
                <th>Дата</th>
                <th style="width:160px"></th>
              </tr>
            </thead>
            <tbody>
              ${proposals.map(p => {
                const sc = PROPOSAL_STATUS_COLORS[p.status] || '#64748b';
                const managerName = p.manager?.name || '—';
                return `<tr style="cursor:pointer" onclick="openProposalDetail('${p._id}')">
                  <td><span class="lead-id">${p.proposalId}</span></td>
                  <td><b>${p.title}</b></td>
                  <td>${p.client?.name || p.clientName || '—'}</td>
                  <td>${managerName}</td>
                  <td><b>${(p.total||0).toLocaleString('ru-RU')} ${p.currency||'₸'}</b></td>
                  <td><span class="status-badge" style="background:${sc}22;color:${sc}">${p.status}</span></td>
                  <td>${new Date(p.createdAt).toLocaleDateString('ru-RU')}</td>
                  <td onclick="event.stopPropagation()" style="display:flex;gap:6px">
                    <button class="btn btn-ghost" style="font-size:12px" title="Скачать HTML/PDF" onclick="downloadProposalPDF('${p._id}','${p.proposalId}')"><i data-feather="file-text"></i></button>
                    <button class="btn btn-ghost" style="font-size:12px;color:#22c55e;border-color:#22c55e" title="Скачать Excel" onclick="downloadProposalExcel('${p._id}','${p.proposalId}')"><i data-feather="file"></i></button>
                    <button class="btn btn-ghost" style="font-size:12px" title="Отправить письмом" onclick="openSendProposalModal('${p._id}')"><i data-feather="send"></i></button>
                    ${currentUser?.role === 'admin' ? `<button class="btn btn-ghost" style="font-size:12px;color:#ef4444;border-color:#ef4444" onclick="deleteProposal('${p._id}','${p.proposalId}')"><i data-feather="trash-2"></i></button>` : ''}
                  </td>
                </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>`}
      </section>
    `;
    feather.replace();
  } catch (err) { toast('Ошибка загрузки КП', err.message, 'warning'); }
}

// ── Просмотр КП ─────────────────────────────────────────────────────────
async function openProposalDetail(id) {
  try {
    const res = await api.getProposal(id);
    const p = res.data;
    const sc = PROPOSAL_STATUS_COLORS[p.status] || '#64748b';

    const modal = document.createElement('div');
    modal.className = 'modal open';
    modal.id = 'proposalDetailModal';
    modal.innerHTML = `
      <div class="modal-card xl">
        <div class="modal-head">
          <h3><i data-feather="file-text"></i> ${p.proposalId} — ${p.title}</h3>
          <div style="display:flex;gap:8px;align-items:center">
            <span class="status-badge" style="background:${sc}22;color:${sc}">${p.status}</span>
            <button class="icon-btn" onclick="document.getElementById('proposalDetailModal').remove()"><i data-feather="x"></i></button>
          </div>
        </div>
        <div class="modal-body" style="padding:20px">
          <div class="row" style="margin-bottom:16px">
            <div><b>Клиент:</b> ${p.client?.name || p.clientName || '—'}</div>
            <div><b>Менеджер:</b> ${p.manager?.name || '—'}</div>
            <div><b>Дата:</b> ${new Date(p.createdAt).toLocaleDateString('ru-RU')}</div>
            <div><b>Валюта:</b> ${p.currency}</div>
          </div>
          <table class="table" style="font-size:12px">
            <thead><tr>
              <th>№</th><th>Описание</th><th>Парт</th><th>Производитель</th><th>Срок</th><th>Кол-во</th><th>Ед</th><th>Цена ед.</th><th>Сумма</th>
            </tr></thead>
            <tbody>
              ${(p.items||[]).map((item,i) => `
                <tr>
                  <td>${i+1}</td>
                  <td><b>${item.name}</b>${item.description ? '<br/><small style="color:var(--muted)">'+item.description+'</small>' : ''}</td>
                  <td style="font-family:monospace;font-size:11px">${item.partCode||'—'}</td>
                  <td>${item.manufacturer||'—'}</td>
                  <td>${item.deliveryTime||'in stock'}</td>
                  <td style="text-align:center">${item.quantity}</td>
                  <td>${item.unit||'pcs'}</td>
                  <td style="text-align:right">${(item.unitPrice||0).toLocaleString('ru-RU',{minimumFractionDigits:2})}</td>
                  <td style="text-align:right;font-weight:600">${(item.total||0).toLocaleString('ru-RU',{minimumFractionDigits:2})}</td>
                </tr>`).join('')}
            </tbody>
          </table>
          <div style="display:flex;justify-content:flex-end;margin-top:12px">
            <table style="min-width:260px;border-collapse:collapse">
              ${p.discount > 0 ? `<tr><td style="padding:4px 8px;color:var(--muted)">Скидка</td><td style="padding:4px 8px;text-align:right">-${(p.discount||0).toLocaleString('ru-RU',{minimumFractionDigits:2})}</td></tr>` : ''}
              ${p.tax > 0 ? `<tr><td style="padding:4px 8px;color:var(--muted)">НДС</td><td style="padding:4px 8px;text-align:right">${(p.tax||0).toLocaleString('ru-RU',{minimumFractionDigits:2})}</td></tr>` : ''}
              <tr style="background:var(--primary);color:#fff;font-weight:700">
                <td style="padding:8px 10px;border-radius:6px 0 0 6px">Grand Total (${p.currency})</td>
                <td style="padding:8px 10px;text-align:right;border-radius:0 6px 6px 0">${(p.total||0).toLocaleString('ru-RU',{minimumFractionDigits:2})}</td>
              </tr>
            </table>
          </div>
          ${p.notes ? `<div style="margin-top:12px;padding:10px;background:var(--panel-2);border-radius:8px;font-size:13px"><b>Примечание:</b> ${p.notes}</div>` : ''}
        </div>
        <div class="modal-foot">
          <button class="btn btn-ghost" onclick="document.getElementById('proposalDetailModal').remove()">Закрыть</button>
          <button class="btn btn-ghost" onclick="downloadProposalPDF('${p._id}','${p.proposalId}')"><i data-feather="file-text"></i> PDF</button>
          <button class="btn btn-ghost" style="color:#22c55e;border-color:#22c55e" onclick="downloadProposalExcel('${p._id}','${p.proposalId}')"><i data-feather="file"></i> Excel</button>
          <button class="btn btn-primary" onclick="document.getElementById('proposalDetailModal').remove();openSendProposalModal('${p._id}')"><i data-feather="send"></i> Отправить</button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);
    feather.replace();
  } catch(e) { toast('Ошибка', e.message, 'warning'); }
}

// ── Создание КП ──────────────────────────────────────────────────────────
let proposalItems = [];
let wcSearchTimer = null;

async function openCreateProposalModal(prefillLeadId) {
  proposalItems = [];
  document.getElementById('createProposalModal')?.remove();

  let clients = [], leads = [], imapConfigs = [];
  try {
    const [cr, lr, cfgr] = await Promise.all([api.getClients(), api.getLeads('?limit=100'), api.getImapConfigs()]);
    clients = cr.data || [];
    leads   = lr.data || [];
    imapConfigs = cfgr.data || [];
  } catch(e) {}

  const modal = document.createElement('div');
  modal.className = 'modal open';
  modal.id = 'createProposalModal';
  modal.innerHTML = `
    <div class="modal-card" style="max-width:900px;width:96vw">
      <div class="modal-head">
        <h3><i data-feather="file-text"></i> Новое коммерческое предложение</h3>
        <button class="icon-btn" onclick="document.getElementById('createProposalModal').remove()"><i data-feather="x"></i></button>
      </div>
      <div class="modal-body">
        <div class="form">
          <!-- Основные данные -->
          <div class="row">
            <label>Название КП *
              <input id="cpTitle" placeholder="Напр.: КП на кабельные вводы Hawke"/>
            </label>
            <label>Клиент *
              <select id="cpClient">
                <option value="">— Выберите клиента —</option>
                ${clients.map(c => `<option value="${c._id}">${c.name}</option>`).join('')}
              </select>
            </label>
          </div>
          <div class="row">
            <label>Привязать к заявке
              <select id="cpLead">
                <option value="">— Без заявки —</option>
                ${leads.map(l => `<option value="${l._id}" ${l._id===prefillLeadId?'selected':''}>#${l.leadId} ${l.title}</option>`).join('')}
              </select>
            </label>
            <label>Валюта
              <select id="cpCurrency">
                <option value="KZT" selected>KZT — Тенге</option>
                <option value="USD">USD — Доллар</option>
                <option value="EUR">EUR — Евро</option>
                <option value="RUB">RUB — Рубль</option>
              </select>
            </label>
            <label>Действительно до
              <input type="date" id="cpValidUntil" value="${new Date(Date.now()+3*86400000).toISOString().slice(0,10)}"/>
            </label>
          </div>

          <!-- Позиции товаров -->
          <div style="margin-top:8px">
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px">
              <b style="font-size:14px">Позиции товаров</b>
              <button class="btn btn-ghost" style="font-size:12px" onclick="addProposalItem()"><i data-feather="plus"></i> Добавить позицию</button>
            </div>

            <!-- Поиск WooCommerce -->
            <div class="wc-search-wrap">
              <i data-feather="search"></i>
              <input id="wcSearchInput" placeholder="Поиск товара на сайте qareket-engineering.com..." oninput="searchWcProducts(this.value)"/>
              <span id="wcSearchStatus" style="font-size:11px;color:var(--muted)"></span>
            </div>
            <div class="wc-search-results" id="wcSearchResults"></div>

            <!-- Таблица позиций -->
            <div id="proposalItemsTable" style="margin-top:12px">
              <div class="cp-items-empty" id="cpItemsEmpty">
                <p class="muted" style="text-align:center;font-size:13px;padding:20px">Добавьте позиции через поиск или кнопку «Добавить позицию»</p>
              </div>
            </div>
          </div>

          <!-- Итоги -->
          <div style="display:flex;justify-content:flex-end;margin-top:12px">
            <div style="min-width:280px;display:flex;flex-direction:column;gap:6px">
              <div style="display:flex;gap:10px;align-items:center">
                <label style="font-size:13px;flex:1">Скидка
                  <input id="cpDiscount" type="number" min="0" value="0" oninput="recalcProposalTotals()" style="margin-top:4px"/>
                </label>
                <label style="font-size:13px;flex:1">НДС (%)
                  <input id="cpTaxPct" type="number" min="0" max="100" value="0" placeholder="0" oninput="recalcProposalTotals()" style="margin-top:4px"/>
                </label>
              </div>
              <div class="cp-totals-row"><span>Подытог:</span><span id="cpSubtotal">0</span></div>
              <div class="cp-totals-row" id="cpDiscountRow" style="display:none"><span>Скидка:</span><span id="cpDiscountVal">0</span></div>
              <div class="cp-totals-row" id="cpTaxRow" style="display:none"><span>НДС:</span><span id="cpTaxVal">0</span></div>
              <div class="cp-totals-row grand"><span>ИТОГО:</span><span id="cpGrandTotal">0</span></div>
            </div>
          </div>

          <!-- Примечание -->
          <label>Примечание / условия
            <textarea id="cpNotes" rows="2" placeholder="Условия поставки, примечания..."></textarea>
          </label>
        </div>
      </div>
      <div class="modal-foot">
        <button class="btn btn-ghost" onclick="document.getElementById('createProposalModal').remove()">Отмена</button>
        <button class="btn btn-ghost" onclick="previewProposalHTML()" id="cpPreviewBtn"><i data-feather="eye"></i> Предпросмотр</button>
        <button class="btn btn-primary" onclick="submitCreateProposal()" id="cpSubmitBtn"><i data-feather="check"></i> Создать КП</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
  feather.replace();

  // Автозаполнение клиента из заявки
  if (prefillLeadId) {
    const lead = leads.find(l => l._id === prefillLeadId);
    if (lead?.client) {
      const sel = document.getElementById('cpClient');
      if (sel) sel.value = lead.client._id || lead.client;
    }
    if (lead?.title) {
      const t = document.getElementById('cpTitle');
      if (t) t.value = `КП для ${lead.title}`;
    }
  }

  renderProposalItemsTable();
}

// WooCommerce живой поиск
function searchWcProducts(q) {
  clearTimeout(wcSearchTimer);
  const results = document.getElementById('wcSearchResults');
  const status  = document.getElementById('wcSearchStatus');

  if (!q || q.trim().length < 2) {
    if (results) results.innerHTML = '';
    if (status)  status.textContent = '';
    return;
  }

  if (status) status.textContent = '🔍 Поиск...';
  wcSearchTimer = setTimeout(async () => {
    try {
      const res = await api.searchWcProducts(q.trim());
      const products = res.data || [];
      if (!document.getElementById('wcSearchResults')) return;

      if (products.length === 0) {
        document.getElementById('wcSearchResults').innerHTML =
          '<div class="wc-noresult">Товар не найден на сайте — заполните позицию вручную</div>';
        if (status) status.textContent = '';
        return;
      }

      document.getElementById('wcSearchResults').innerHTML = products.map(p => `
        <div class="wc-result-item" onclick="addWcProductToProposal(${JSON.stringify(p).replace(/"/g,'&quot;')})">
          ${p.image ? `<img src="${p.image}" class="wc-thumb"/>` : '<div class="wc-thumb-empty"><i data-feather="image"></i></div>'}
          <div class="wc-result-info">
            <div class="wc-result-name">${p.name}</div>
            <div class="wc-result-meta">
              ${p.sku ? `<span>SKU: ${p.sku}</span>` : ''}
              <span style="color:${p.inStock ? '#22c55e' : '#ef4444'}">${p.inStock ? 'В наличии' : 'Под заказ'}</span>
              ${p.category ? `<span>${p.category}</span>` : ''}
            </div>
          </div>
          <div class="wc-result-price">${p.price ? p.price.toLocaleString('ru-RU') + ' ₸' : '—'}</div>
          <button class="btn btn-primary" style="font-size:11px;white-space:nowrap"><i data-feather="plus"></i> Добавить</button>
        </div>`).join('');
      if (status) status.textContent = `${products.length} товаров`;
      feather.replace();
    } catch(e) {
      if (status) status.textContent = 'Ошибка поиска';
    }
  }, 350);
}

function addWcProductToProposal(p) {
  const item = {
    id:           Date.now(),
    name:         p.name,
    description:  p.description || '',
    partCode:     p.sku || '',
    manufacturer: 'Hawke',
    deliveryTime: p.inStock ? 'in stock' : 'под заказ',
    unit:         'pcs',
    imageUrl:     p.image || '',
    url:          p.url || '',
    quantity:     1,
    unitPrice:    p.price || 0,
    total:        p.price || 0
  };
  proposalItems.push(item);
  renderProposalItemsTable();
  recalcProposalTotals();

  // Очищаем поиск
  const inp = document.getElementById('wcSearchInput');
  if (inp) inp.value = '';
  const results = document.getElementById('wcSearchResults');
  if (results) results.innerHTML = '';
  toast('Товар добавлен', p.name.slice(0,40), 'success');
}

function addProposalItem() {
  proposalItems.push({
    id: Date.now(), name: '', description: '', partCode: '',
    manufacturer: '', deliveryTime: 'in stock', unit: 'pcs',
    imageUrl: '', url: '', quantity: 1, unitPrice: 0, total: 0
  });
  renderProposalItemsTable();
}

function removeProposalItem(id) {
  proposalItems = proposalItems.filter(i => i.id !== id);
  renderProposalItemsTable();
  recalcProposalTotals();
}

function renderProposalItemsTable() {
  const el = document.getElementById('proposalItemsTable');
  const empty = document.getElementById('cpItemsEmpty');
  if (!el) return;

  if (proposalItems.length === 0) {
    el.innerHTML = '<div class="cp-items-empty"><p class="muted" style="text-align:center;font-size:13px;padding:20px">Добавьте позиции через поиск или кнопку «Добавить позицию»</p></div>';
    return;
  }

  el.innerHTML = `
    <table class="table cp-items-table">
      <thead><tr>
        <th style="width:28px">№</th>
        <th>Описание</th>
        <th style="width:90px">Парт/SKU</th>
        <th style="width:80px">Производитель</th>
        <th style="width:70px">Срок</th>
        <th style="width:60px">Кол-во</th>
        <th style="width:55px">Ед.</th>
        <th style="width:100px">Цена ед.</th>
        <th style="width:100px">Итого</th>
        <th style="width:30px"></th>
      </tr></thead>
      <tbody>
        ${proposalItems.map((item, idx) => `
          <tr data-item-id="${item.id}">
            <td class="tc">${idx+1}</td>
            <td>
              <input class="cp-inline" value="${escapeAttr(item.name)}" placeholder="Название *"
                onchange="updateProposalItem(${item.id},'name',this.value)"/>
              <input class="cp-inline cp-desc" value="${escapeAttr(item.description)}" placeholder="Описание..."
                onchange="updateProposalItem(${item.id},'description',this.value)"/>
            </td>
            <td><input class="cp-inline" style="font-family:monospace;font-size:11px" value="${escapeAttr(item.partCode)}"
              onchange="updateProposalItem(${item.id},'partCode',this.value)"/></td>
            <td><input class="cp-inline" value="${escapeAttr(item.manufacturer)}"
              onchange="updateProposalItem(${item.id},'manufacturer',this.value)"/></td>
            <td><input class="cp-inline" value="${escapeAttr(item.deliveryTime)}"
              onchange="updateProposalItem(${item.id},'deliveryTime',this.value)"/></td>
            <td><input class="cp-inline tc" type="number" min="0.001" step="0.001" value="${item.quantity}"
              onchange="updateProposalItem(${item.id},'quantity',this.value)"/></td>
            <td><input class="cp-inline tc" value="${escapeAttr(item.unit)}"
              onchange="updateProposalItem(${item.id},'unit',this.value)"/></td>
            <td><input class="cp-inline tr" type="number" min="0" step="0.01" value="${item.unitPrice}"
              onchange="updateProposalItem(${item.id},'unitPrice',this.value)"/></td>
            <td class="tr" style="font-weight:600;padding-right:8px" id="cpItemTotal_${item.id}">${(item.total||0).toLocaleString('ru-RU',{minimumFractionDigits:2})}</td>
            <td><button class="icon-btn" style="color:#ef4444" onclick="removeProposalItem(${item.id})"><i data-feather="trash-2" style="width:13px;height:13px"></i></button></td>
          </tr>`).join('')}
      </tbody>
    </table>`;
  feather.replace();
}

function updateProposalItem(id, field, value) {
  const item = proposalItems.find(i => i.id === id);
  if (!item) return;
  if (['quantity','unitPrice'].includes(field)) {
    item[field] = parseFloat(value) || 0;
    item.total  = item.quantity * item.unitPrice;
    const totalEl = document.getElementById(`cpItemTotal_${id}`);
    if (totalEl) totalEl.textContent = item.total.toLocaleString('ru-RU',{minimumFractionDigits:2});
  } else {
    item[field] = value;
  }
  recalcProposalTotals();
}

function recalcProposalTotals() {
  const currency = document.getElementById('cpCurrency')?.value || 'KZT';
  const fmt = n => n.toLocaleString('ru-RU',{minimumFractionDigits:2}) + ' ' + currency;

  const subtotal = proposalItems.reduce((s, i) => s + (i.total||0), 0);
  const discount = parseFloat(document.getElementById('cpDiscount')?.value) || 0;
  const taxPct   = parseFloat(document.getElementById('cpTaxPct')?.value) || 0;
  const taxAmt   = (subtotal - discount) * (taxPct / 100);
  const grand    = subtotal - discount + taxAmt;

  const set = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
  set('cpSubtotal',  fmt(subtotal));
  set('cpDiscountVal', '-' + fmt(discount));
  set('cpTaxVal',    fmt(taxAmt));
  set('cpGrandTotal', fmt(grand));

  const discRow = document.getElementById('cpDiscountRow');
  const taxRow  = document.getElementById('cpTaxRow');
  if (discRow) discRow.style.display = discount > 0 ? '' : 'none';
  if (taxRow)  taxRow.style.display  = taxAmt > 0 ? '' : 'none';
}

async function submitCreateProposal() {
  const title    = document.getElementById('cpTitle')?.value?.trim();
  const clientId = document.getElementById('cpClient')?.value;
  const leadId   = document.getElementById('cpLead')?.value || null;
  const currency = document.getElementById('cpCurrency')?.value || 'KZT';
  const validUntil = document.getElementById('cpValidUntil')?.value;
  const notes    = document.getElementById('cpNotes')?.value?.trim() || '';
  const discount = parseFloat(document.getElementById('cpDiscount')?.value) || 0;
  const taxPct   = parseFloat(document.getElementById('cpTaxPct')?.value) || 0;

  if (!title)    { toast('Введите название КП', '', 'warning'); return; }
  if (!clientId) { toast('Выберите клиента', '', 'warning'); return; }
  if (!proposalItems.length) { toast('Добавьте хотя бы один товар', '', 'warning'); return; }
  if (proposalItems.some(i => !i.name.trim())) { toast('Укажите название для всех позиций', '', 'warning'); return; }

  const subtotal = proposalItems.reduce((s, i) => s + (i.total||0), 0);
  const taxAmt   = (subtotal - discount) * (taxPct / 100);
  const total    = subtotal - discount + taxAmt;

  const btn = document.getElementById('cpSubmitBtn');
  if (btn) { btn.disabled = true; btn.innerHTML = '<i data-feather="loader"></i> Создаём...'; feather.replace(); }

  try {
    const res = await api.createProposal({
      title, client: clientId, lead: leadId, currency,
      validUntil: validUntil || null, notes,
      discount, tax: taxAmt, subtotal, total,
      items: proposalItems.map(item => ({
        name: item.name, description: item.description,
        partCode: item.partCode, manufacturer: item.manufacturer,
        deliveryTime: item.deliveryTime, unit: item.unit,
        imageUrl: item.imageUrl, url: item.url,
        quantity: item.quantity, unitPrice: item.unitPrice, total: item.total
      }))
    });

    toast('КП создано', res.data.proposalId, 'success');
    document.getElementById('createProposalModal')?.remove();
    loadProposals();
  } catch(e) {
    toast('Ошибка создания КП', e.message, 'warning');
    if (btn) { btn.disabled = false; btn.innerHTML = '<i data-feather="check"></i> Создать КП'; feather.replace(); }
  }
}

function createProposalFromLead(leadId) {
  openCreateProposalModal(leadId);
}

// ── Скачивание PDF / HTML ─────────────────────────────────────────────
async function downloadProposalPDF(id, proposalId) {
  const btn = event?.currentTarget;
  if (btn) { btn.disabled = true; }
  toast('Генерируем КП...', 'Открывается в новой вкладке', 'info');

  try {
    const res = await api.generateProposalPDF(id);
    const url = res.pdfUrl || res.htmlUrl;
    if (url) {
      // Открываем HTML в новой вкладке — там кнопка "Печать / Сохранить PDF"
      window.open(url, '_blank');
      toast('КП открыто', 'Нажмите «Печать / Сохранить PDF» в открывшейся вкладке', 'success');
    }
  } catch(e) {
    toast('Ошибка генерации КП', e.message, 'warning');
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function downloadProposalExcel(id, proposalId) {
  const btn = event?.currentTarget;
  if (btn) { btn.disabled = true; }
  toast('Генерируем Excel...', 'Секунду', 'info');

  try {
    const res = await api.generateProposalExcel(id);
    if (res.xlsxUrl) {
      const a = document.createElement('a');
      a.href = res.xlsxUrl;
      a.download = `${proposalId}.xlsx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      toast('Excel готов', `${proposalId}.xlsx`, 'success');
    }
  } catch(e) {
    toast('Ошибка генерации Excel', e.message, 'warning');
  } finally {
    if (btn) btn.disabled = false;
  }
}

// ── Отправка КП письмом ───────────────────────────────────────────────
async function openSendProposalModal(proposalId) {
  let proposal, imapConfigs;
  try {
    const [pr, cfgr] = await Promise.all([api.getProposal(proposalId), api.getImapConfigs()]);
    proposal = pr.data;
    imapConfigs = cfgr.data || [];
  } catch(e) { toast('Ошибка', e.message, 'warning'); return; }

  if (!imapConfigs.length) {
    toast('Нет почтовых ящиков', 'Настройте IMAP ящик в разделе Настройки → Почта', 'warning');
    return;
  }

  const clientEmail = proposal.client?.email || '';
  const clientName  = proposal.client?.name || proposal.clientName || '';
  const defaultSubj = `Коммерческое предложение ${proposal.proposalId} — Qareket Engineering`;
  const defaultBody = `<p>Уважаемые коллеги,</p>
<p>Направляем вам коммерческое предложение <b>${proposal.proposalId}</b> на сумму <b>${(proposal.total||0).toLocaleString('ru-RU')} ${proposal.currency}</b>.</p>
<p>КП действительно в течение 3-х дней.</p>
<p>По всем вопросам обращайтесь к менеджеру.</p>
<br/>
<p>С уважением,<br/><b>${currentUser?.name || ''}</b><br/>Qareket Engineering<br/>тел.: +7 (7112) 25-08-55</p>`;

  const modal = document.createElement('div');
  modal.className = 'modal open';
  modal.id = 'sendProposalModal';
  modal.innerHTML = `
    <div class="modal-card" style="max-width:620px">
      <div class="modal-head">
        <h3><i data-feather="send"></i> Отправить КП ${proposal.proposalId}</h3>
        <button class="icon-btn" onclick="document.getElementById('sendProposalModal').remove()"><i data-feather="x"></i></button>
      </div>
      <div class="modal-body">
        <div class="form">
          <label>От кого (ящик) *
            <select id="spFromConfig">
              ${imapConfigs.map(c => `<option value="${c._id}">${c.name || c.email} &lt;${c.email}&gt;</option>`).join('')}
            </select>
          </label>
          <label>Кому (email) *
            <input id="spTo" value="${escapeAttr(clientEmail)}" placeholder="email@клиента.kz"/>
          </label>
          <label>Тема письма
            <input id="spSubject" value="${escapeAttr(defaultSubj)}"/>
          </label>
          <label>Текст письма
            <textarea id="spBody" rows="8" style="font-family:inherit;font-size:13px">${defaultBody}</textarea>
          </label>
          <div style="padding:10px;background:var(--panel-2);border-radius:8px;font-size:13px;display:flex;align-items:center;gap:10px">
            <i data-feather="paperclip" style="width:15px;height:15px;color:var(--primary)"></i>
            <span><b>${proposal.proposalId}.pdf</b> — будет сгенерирован и прикреплён автоматически</span>
          </div>
        </div>
      </div>
      <div class="modal-foot">
        <button class="btn btn-ghost" onclick="document.getElementById('sendProposalModal').remove()">Отмена</button>
        <button class="btn btn-primary" id="spSendBtn" onclick="submitSendProposal('${proposalId}')">
          <i data-feather="send"></i> Отправить
        </button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
  feather.replace();
}

async function submitSendProposal(proposalId) {
  const fromConfigId = document.getElementById('spFromConfig')?.value;
  const to      = document.getElementById('spTo')?.value?.trim();
  const subject = document.getElementById('spSubject')?.value?.trim();
  const body    = document.getElementById('spBody')?.value?.trim();

  if (!to) { toast('Укажите получателя', '', 'warning'); return; }
  if (!fromConfigId) { toast('Выберите ящик отправки', '', 'warning'); return; }

  const btn = document.getElementById('spSendBtn');
  if (btn) { btn.disabled = true; btn.innerHTML = '<i data-feather="loader"></i> Отправляем...'; feather.replace(); }

  try {
    await api.sendProposalEmail(proposalId, { fromConfigId, to, subject, body });
    toast('КП отправлено!', `На адрес ${to}`, 'success');
    document.getElementById('sendProposalModal')?.remove();
    loadProposals();
  } catch(e) {
    toast('Ошибка отправки', e.message, 'warning');
    if (btn) { btn.disabled = false; btn.innerHTML = '<i data-feather="send"></i> Отправить'; feather.replace(); }
  }
}

async function openReplyModal(emailId) {
  let email, configs;
  try {
    const [emailRes, cfgRes] = await Promise.all([api.getEmail(emailId), api.getImapConfigs()]);
    email = emailRes.data;
    configs = cfgRes.data || [];
  } catch (err) { toast('Ошибка', err.message, 'warning'); return; }

  if (configs.length === 0) {
    toast('Нет SMTP ящиков', 'Добавьте ящик в настройках IMAP/SMTP', 'warning');
    return;
  }

  document.getElementById('replyModal')?.remove();
  const modal = document.createElement('div');
  modal.className = 'modal open';
  modal.id = 'replyModal';

  const sig = configs[0]?.signature || '';
  const cleanQuote = (email.bodyText || email.body || '').replace(/<[^>]+>/g, '');
  const quotedText = cleanQuote
    ? '\n\n— ' + new Date(email.date).toLocaleString('ru-RU') + ', ' + (email.fromName || email.from) + ' написал(а):\n' +
      cleanQuote.split('\n').map(l => '> ' + l).join('\n')
    : '';

  modal.innerHTML = `
    <div class="modal-card compose-card">
      <div class="modal-head">
        <h3><i data-feather="corner-up-left"></i> Ответить: ${email.subject}</h3>
        <button class="icon-btn" onclick="document.getElementById('replyModal').remove()"><i data-feather="x"></i></button>
      </div>
      <div class="modal-body" style="padding:0">
        <div class="compose-fields">
          <div class="compose-field-row">
            <span class="compose-label">От:</span>
            <select id="replyFrom" class="compose-select">
              ${configs.map(c => `<option value="${c._id}">${c.name} &lt;${c.email}&gt;</option>`).join('')}
            </select>
          </div>
          <div class="compose-field-row">
            <span class="compose-label">Кому:</span>
            <input id="replyTo" class="compose-input" value="${email.from}" readonly style="opacity:.7"/>
          </div>
          <div class="compose-field-row">
            <span class="compose-label">Тема:</span>
            <input id="replySubject" class="compose-input" value="Re: ${email.subject}"/>
          </div>
          <div class="compose-field-row attach-row" id="replyAttachRow" style="display:none">
            <span class="compose-label">Файлы:</span>
            <div id="replyAttachList" class="compose-attach-list"></div>
          </div>
        </div>
        <div class="compose-toolbar">
          <button class="compose-tool" onclick="document.getElementById('replyFileInput').click()">
            <i data-feather="paperclip"></i> Прикрепить
          </button>
          <input type="file" id="replyFileInput" multiple style="display:none"/>
        </div>
        <div class="compose-body-wrap">
          <textarea id="replyBody" class="compose-textarea">${sig ? sig + '\n' : ''}${quotedText}</textarea>
        </div>
      </div>
      <div class="modal-foot">
        <div style="font-size:12px;color:var(--muted)" id="replyAttachCount"></div>
        <div style="display:flex;gap:8px">
          <button class="btn btn-ghost" onclick="document.getElementById('replyModal').remove()">Отмена</button>
          <button class="btn btn-primary" id="sendReplyBtn"><i data-feather="send"></i> Отправить</button>
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(modal);
  feather.replace();

  const replyFiles = [];
  document.getElementById('replyFileInput').addEventListener('change', function() {
    Array.from(this.files).forEach(f => { if (!replyFiles.find(x => x.name === f.name)) replyFiles.push(f); });
    const row = document.getElementById('replyAttachRow');
    const list = document.getElementById('replyAttachList');
    const cnt = document.getElementById('replyAttachCount');
    row.style.display = replyFiles.length > 0 ? 'flex' : 'none';
    list.innerHTML = replyFiles.map((f,i) => `<span class="attach-chip">${f.name} <small>(${(f.size/1024).toFixed(1)}KB)</small><button onclick="replyFiles.splice(${i},1);this.closest('.attach-chip').remove()" style="background:none;border:none;cursor:pointer;color:var(--muted);padding:0 2px">✕</button></span>`).join('');
    if (cnt) cnt.textContent = replyFiles.length > 0 ? '📎 ' + replyFiles.length + ' вложений' : '';
    this.value = '';
    feather.replace();
  });

  document.getElementById('sendReplyBtn').addEventListener('click', async () => {
    const body = document.getElementById('replyBody').value.trim();
    if (!body) { toast('Напишите сообщение', '', 'warning'); return; }

    const btn = document.getElementById('sendReplyBtn');
    btn.disabled = true; btn.innerHTML = '<i data-feather="loader"></i> Отправляю...'; feather.replace();

    try {
      if (replyFiles.length > 0) {
        const fd = new FormData();
        fd.append('configId', document.getElementById('replyFrom').value);
        fd.append('to', document.getElementById('replyTo').value);
        fd.append('subject', document.getElementById('replySubject').value);
        fd.append('body', body);
        replyFiles.forEach(f => fd.append('attachments', f));
        await api.sendEmailWithAttachments(fd);
      } else {
        await api.sendEmail({
          configId: document.getElementById('replyFrom').value,
          to: document.getElementById('replyTo').value,
          subject: document.getElementById('replySubject').value,
          body
        });
      }
      toast('Письмо отправлено!', email.from, 'success');
      document.getElementById('replyModal').remove();
    } catch (err) {
      toast('Ошибка SMTP', err.message, 'warning');
      btn.disabled = false; btn.innerHTML = '<i data-feather="send"></i> Отправить'; feather.replace();
    }
  });
}

/* =============== MESSENGER =============== */
let activeChatId = null;
let chatMessages = [];
let chatList = [];
let messengerReplyTo = null;

async function loadMessenger() {
  $('#viewsContainer').innerHTML = `
    <section class="view active messenger-section" data-view="messenger">
      <div class="messenger-shell">
        <!-- Sidebar: список чатов -->
        <div class="msg-sidebar" id="msgSidebar">
          <div class="msg-sidebar-head">
            <span style="font-weight:700;font-size:15px">Мессенджер</span>
            <div style="display:flex;gap:6px">
              <button class="icon-btn" title="Новый личный чат" onclick="openNewDirectChat()"><i data-feather="user-plus"></i></button>
              <button class="icon-btn" title="Создать группу" onclick="openNewGroupChat()"><i data-feather="users"></i></button>
            </div>
          </div>
          <div class="msg-search-wrap">
            <i data-feather="search"></i>
            <input id="chatSearchInput" placeholder="Поиск чатов..." oninput="filterChatList(this.value)"/>
          </div>
          <div class="msg-chat-list" id="msgChatList">
            <div class="msg-loading"><i data-feather="loader"></i></div>
          </div>
        </div>

        <!-- Основная область: пустая или с чатом -->
        <div class="msg-main" id="msgMain">
          <div class="msg-empty-state">
            <i data-feather="message-circle" style="width:48px;height:48px;color:var(--muted)"></i>
            <h3>Выберите чат</h3>
            <p class="muted">или начните новый разговор</p>
            <div style="display:flex;gap:10px;margin-top:8px">
              <button class="btn btn-primary" onclick="openNewDirectChat()"><i data-feather="user-plus"></i> Личный чат</button>
              <button class="btn btn-ghost" onclick="openNewGroupChat()"><i data-feather="users"></i> Группа</button>
            </div>
          </div>
        </div>
      </div>
    </section>
  `;
  feather.replace();

  // Сбрасываем бейдж
  const badge = $('#messengerBadge');
  if (badge) { badge.textContent = '0'; badge.style.display = 'none'; }

  await refreshChatList();
}

async function refreshChatList() {
  try {
    const res = await api.getChats();
    chatList = res.data || [];
    renderChatList(chatList);
  } catch(e) {}
}

function renderChatList(chats) {
  const el = $('#msgChatList');
  if (!el) return;
  if (!chats.length) {
    el.innerHTML = '<div style="padding:24px;text-align:center;color:var(--muted);font-size:13px">Нет чатов. Начни первый!</div>';
    return;
  }
  el.innerHTML = chats.map(c => {
    const isGroup = c.type === 'group';
    const other = !isGroup ? c.members?.find(m => String(m._id||m) !== String(currentUser._id)) : null;
    const name = isGroup ? c.name : (other?.name || 'Неизвестный');
    const initials = name.split(' ').map(w=>w[0]).join('').slice(0,2).toUpperCase();
    const avatar = (!isGroup && other?.avatar) ? `<img src="${other.avatar}" class="chat-avatar-img"/>` : `<div class="chat-avatar-letter" style="background:${stringToColor(name)}">${initials}</div>`;
    const lastText = c.lastMessage?.text ? (c.lastMessage.text.length > 35 ? c.lastMessage.text.slice(0,35)+'…' : c.lastMessage.text) : 'Нет сообщений';
    const lastTime = c.lastMessage?.at ? formatChatTime(new Date(c.lastMessage.at)) : '';
    const unread = c.unread || 0;
    const isActive = activeChatId === c._id;
    return `<div class="chat-row ${isActive ? 'active' : ''}" data-chat-id="${c._id}" onclick="openChat('${c._id}')">
      <div class="chat-row-ava">${avatar}${isGroup ? '<span class="chat-group-dot"><i data-feather="users" style="width:9px;height:9px"></i></span>' : ''}</div>
      <div class="chat-row-body">
        <div class="chat-row-top">
          <span class="chat-row-name">${name}</span>
          <span class="chat-row-time">${lastTime}</span>
        </div>
        <div class="chat-row-preview">${lastText}</div>
      </div>
      ${unread > 0 ? `<div class="chat-unread-badge">${unread}</div>` : ''}
    </div>`;
  }).join('');
  feather.replace();
}

function filterChatList(q) {
  const filtered = chatList.filter(c => {
    const name = c.type === 'group' ? c.name : (c.members?.find(m=>String(m._id||m)!==String(currentUser._id))?.name || '');
    return name.toLowerCase().includes(q.toLowerCase());
  });
  renderChatList(filtered);
}

async function openChat(chatId) {
  activeChatId = chatId;
  messengerReplyTo = null;

  // Подсвечиваем активный чат
  document.querySelectorAll('.chat-row').forEach(r => r.classList.toggle('active', r.dataset.chatId === chatId));

  const chat = chatList.find(c => c._id === chatId);
  if (!chat) return;

  const isGroup = chat.type === 'group';
  const other = !isGroup ? chat.members?.find(m => m._id !== currentUser._id) : null;
  const chatName = isGroup ? chat.name : (other?.name || '');
  const chatSub = isGroup ? `${chat.members?.length || 0} участников` : (other ? getRoleName(other.role) : '');
  const initials = chatName.split(' ').map(w=>w[0]).join('').slice(0,2).toUpperCase();

  $('#msgMain').innerHTML = `
    <div class="msg-chat-wrap">
      <div class="msg-chat-head">
        <div class="chat-row-ava" style="margin-right:10px">
          ${other?.avatar ? `<img src="${other.avatar}" class="chat-avatar-img"/>` : `<div class="chat-avatar-letter" style="background:${stringToColor(chatName)}">${initials}</div>`}
        </div>
        <div>
          <div style="font-weight:600;font-size:14px">${chatName}</div>
          <div style="font-size:11px;color:var(--muted)">${chatSub}</div>
        </div>
        <div style="margin-left:auto;display:flex;gap:6px">
          ${isGroup ? `<button class="icon-btn" title="Настройки группы" onclick="openGroupSettings('${chatId}')"><i data-feather="settings"></i></button>` : ''}
        </div>
      </div>

      <div class="msg-messages" id="msgMessages">
        <div class="msg-loading"><i data-feather="loader"></i> Загружаем...</div>
      </div>

      <div class="msg-reply-bar" id="msgReplyBar" style="display:none"></div>

      <div class="msg-input-area">
        <label class="msg-attach-btn" title="Прикрепить файл">
          <i data-feather="paperclip"></i>
          <input type="file" id="msgFileInput" multiple style="display:none" onchange="handleMsgFiles(this.files)"/>
        </label>
        <div class="msg-files-preview" id="msgFilesPreview"></div>
        <textarea id="msgTextInput" class="msg-textarea" placeholder="Написать сообщение... (Enter — отправить, Shift+Enter — перенос)" rows="1"
          onkeydown="handleMsgKey(event)" oninput="autoResizeMsgArea(this)"></textarea>
        <button class="msg-send-btn" onclick="sendChatMessage()"><i data-feather="send"></i></button>
      </div>
    </div>
  `;
  feather.replace();

  // Загружаем сообщения
  try {
    const res = await api.getChatMessages(chatId);
    chatMessages = res.data || [];
    renderMessages(chatMessages);
    scrollToBottom();
    markChatRead(chatId);
  } catch(e) {
    $('#msgMessages').innerHTML = '<div class="msg-empty-msgs">Ошибка загрузки</div>';
  }
}

function renderMessages(msgs) {
  const el = $('#msgMessages');
  if (!el) return;
  if (!msgs.length) {
    el.innerHTML = '<div class="msg-empty-msgs">Напишите первое сообщение 👋</div>';
    return;
  }
  el.innerHTML = renderMessageGroup(msgs);
  feather.replace();
}

function renderMessageGroup(msgs) {
  let html = '';
  let prevDate = null;
  msgs.forEach(m => {
    const msgDate = new Date(m.createdAt);
    const dateStr = msgDate.toLocaleDateString('ru-RU', { day:'numeric', month:'long' });
    if (dateStr !== prevDate) {
      html += `<div class="msg-date-sep"><span>${dateStr}</span></div>`;
      prevDate = dateStr;
    }
    html += renderSingleMessage(m);
  });
  return html;
}

function renderSingleMessage(m) {
  if (m.isDeleted) {
    return `<div class="msg-row" data-msg-id="${m._id}"><span class="msg-deleted">Сообщение удалено</span></div>`;
  }
  const isMine = String(m.sender?._id || m.sender || '') === String(currentUser._id);
  const senderName = m.sender?.name || '';
  const avatar = m.sender?.avatar
    ? `<img src="${m.sender.avatar}" class="chat-avatar-img sm"/>`
    : `<div class="chat-avatar-letter sm" style="background:${stringToColor(senderName)}">${senderName.slice(0,2).toUpperCase()}</div>`;
  const time = new Date(m.createdAt).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'});

  const replyHTML = m.replyTo && !m.replyTo.isDeleted ? `
    <div class="msg-reply-preview" onclick="scrollToMsg('${m.replyTo._id}')">
      <b>${m.replyTo.sender?.name || ''}</b>
      <span>${(m.replyTo.text||'📎 Файл').slice(0,60)}</span>
    </div>` : '';

  const filesHTML = (m.attachments||[]).map(a => {
    const isImg = a.mime?.startsWith('image/');
    return isImg
      ? `<a href="${a.url}" target="_blank"><img src="${a.url}" class="msg-img-attach"/></a>`
      : `<a href="${a.url}" download="${a.name}" class="msg-file-attach"><i data-feather="file"></i> ${a.name} <span>${formatFileSize(a.size)}</span></a>`;
  }).join('');

  const deleteBtn = isMine ? `<button class="msg-action-btn" onclick="deleteChatMessage('${m._id}','${activeChatId}')" title="Удалить"><i data-feather="trash-2"></i></button>` : '';
  const replyBtn = `<button class="msg-action-btn" onclick="setReplyTo('${m._id}','${m.sender?.name||''}','${(m.text||'📎').replace(/'/g,"\\'")}')"><i data-feather="corner-up-left"></i></button>`;

  return `<div class="msg-row ${isMine ? 'mine' : 'theirs'}" data-msg-id="${m._id}">
    ${!isMine ? `<div class="msg-avatar">${avatar}</div>` : ''}
    <div class="msg-bubble-wrap">
      ${!isMine ? `<div class="msg-sender-name">${senderName}</div>` : ''}
      <div class="msg-bubble">
        ${replyHTML}
        ${m.text ? `<div class="msg-text">${escapeHtml(m.text).replace(/\n/g,'<br>')}</div>` : ''}
        ${filesHTML}
        <div class="msg-time">${time}${isMine ? ' <i data-feather="check" style="width:10px;height:10px;margin-left:2px"></i>' : ''}</div>
      </div>
      <div class="msg-actions">${replyBtn}${deleteBtn}</div>
    </div>
    ${isMine ? `<div class="msg-avatar">${avatar}</div>` : ''}
  </div>`;
}

function appendChatMessage(msg) {
  chatMessages.push(msg);
  const el = $('#msgMessages');
  if (!el) return;
  const isEmpty = el.querySelector('.msg-empty-msgs');
  if (isEmpty) isEmpty.remove();
  const div = document.createElement('div');
  div.innerHTML = renderSingleMessage(msg);
  el.appendChild(div.firstChild);
  feather.replace();
  scrollToBottom();
}

let msgFilesToSend = [];
function handleMsgFiles(files) {
  msgFilesToSend = [...(msgFilesToSend || []), ...files];
  renderMsgFilesPreview();
}

function renderMsgFilesPreview() {
  const el = $('#msgFilesPreview');
  if (!el) return;
  el.innerHTML = msgFilesToSend.map((f,i) => `
    <div class="msg-file-chip">
      <i data-feather="${f.type.startsWith('image/') ? 'image' : 'file'}"></i>
      <span>${f.name.slice(0,20)}</span>
      <button onclick="removeMsgFile(${i})"><i data-feather="x"></i></button>
    </div>`).join('');
  feather.replace();
}

function removeMsgFile(idx) {
  msgFilesToSend.splice(idx,1);
  renderMsgFilesPreview();
}

function handleMsgKey(e) {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendChatMessage(); }
}

function autoResizeMsgArea(el) {
  el.style.height = 'auto';
  el.style.height = Math.min(el.scrollHeight, 120) + 'px';
}

async function sendChatMessage() {
  if (!activeChatId) return;
  const text = $('#msgTextInput')?.value?.trim() || '';
  const files = msgFilesToSend || [];
  if (!text && !files.length) return;

  const btn = document.querySelector('.msg-send-btn');
  if (btn) btn.disabled = true;

  try {
    const res = await api.sendMessage(activeChatId, text, files, messengerReplyTo?.id);
    if ($('#msgTextInput')) $('#msgTextInput').value = '';
    if ($('#msgTextInput')) $('#msgTextInput').style.height = 'auto';
    msgFilesToSend = [];
    renderMsgFilesPreview();
    clearReplyTo();
    // Сообщение придёт через socket, но если нет — добавляем сами
    if (!chatMessages.find(m => m._id === res.data._id)) {
      appendChatMessage(res.data);
    }
    refreshChatList();
  } catch(e) {
    toast('Ошибка отправки', e.message, 'warning');
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function deleteChatMessage(msgId, chatId) {
  if (!confirm('Удалить сообщение?')) return;
  try {
    await api.deleteMessage(chatId, msgId);
    const el = document.querySelector(`[data-msg-id="${msgId}"]`);
    if (el) el.innerHTML = '<span class="msg-deleted">Сообщение удалено</span>';
  } catch(e) { toast('Ошибка', e.message, 'warning'); }
}

function setReplyTo(msgId, senderName, text) {
  messengerReplyTo = { id: msgId, name: senderName, text };
  const bar = $('#msgReplyBar');
  if (!bar) return;
  bar.style.display = 'flex';
  bar.innerHTML = `
    <div style="flex:1">
      <b style="font-size:12px">${senderName}</b>
      <div style="font-size:12px;color:var(--muted)">${text.slice(0,60)}</div>
    </div>
    <button class="icon-btn" onclick="clearReplyTo()"><i data-feather="x"></i></button>
  `;
  feather.replace();
  $('#msgTextInput')?.focus();
}

function clearReplyTo() {
  messengerReplyTo = null;
  const bar = $('#msgReplyBar');
  if (bar) { bar.style.display = 'none'; bar.innerHTML = ''; }
}

function scrollToMsg(msgId) {
  const el = document.querySelector(`[data-msg-id="${msgId}"]`);
  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function scrollToBottom() {
  const el = $('#msgMessages');
  if (el) el.scrollTop = el.scrollHeight;
}

function markChatRead(chatId) {
  const c = chatList.find(c => c._id === chatId);
  if (c) c.unread = 0;
  // Убираем бейдж в списке
  const row = document.querySelector(`.chat-row[data-chat-id="${chatId}"] .chat-unread-badge`);
  if (row) row.remove();
}

function updateChatListUnread(chatId, delta) {
  const c = chatList.find(c => c._id === chatId);
  if (c) c.unread = (c.unread || 0) + delta;
}

// Новый личный чат
async function openNewDirectChat() {
  const users = allUsers.filter(u => u._id !== currentUser._id);
  const modal = document.createElement('div');
  modal.className = 'modal open';
  modal.id = 'newDirectChatModal';
  modal.innerHTML = `
    <div class="modal-card">
      <div class="modal-head">
        <h3><i data-feather="user-plus"></i> Новый личный чат</h3>
        <button class="icon-btn" onclick="document.getElementById('newDirectChatModal').remove()"><i data-feather="x"></i></button>
      </div>
      <div class="modal-body">
        <input class="search-inline" placeholder="Поиск сотрудника..." oninput="filterDirectUserList(this.value)"/>
        <div class="user-pick-list" id="directUserList" style="margin-top:10px">
          ${renderUserPickList(users)}
        </div>
      </div>
    </div>`;
  document.body.appendChild(modal);
  feather.replace();
}

function renderUserPickList(users) {
  return users.map(u => `
    <div class="user-check-row" onclick="startDirectChat('${u._id}');document.getElementById('newDirectChatModal')?.remove()">
      <img src="${u.avatar || `https://ui-avatars.com/api/?name=${encodeURIComponent(u.name)}&background=14b8a6&color=fff`}" class="chat-avatar-img sm"/>
      <div>
        <div style="font-size:13px;font-weight:500">${u.name}</div>
        <div style="font-size:11px;color:var(--muted)">${getRoleName(u.role)}</div>
      </div>
      <i data-feather="message-circle" style="margin-left:auto;color:var(--primary)"></i>
    </div>`).join('');
}

function filterDirectUserList(q) {
  const filtered = allUsers.filter(u => u._id !== currentUser._id && u.name.toLowerCase().includes(q.toLowerCase()));
  const el = $('#directUserList');
  if (el) { el.innerHTML = renderUserPickList(filtered); feather.replace(); }
}

async function startDirectChat(userId) {
  try {
    const res = await api.createDirectChat(userId);
    const chat = res.data;
    // Добавляем в список если нет
    if (!chatList.find(c => c._id === chat._id)) chatList.unshift(chat);
    renderChatList(chatList);
    openChat(chat._id);
  } catch(e) { toast('Ошибка', e.message, 'warning'); }
}

// Новый групповой чат
function openNewGroupChat() {
  const users = allUsers.filter(u => u._id !== currentUser._id);
  const modal = document.createElement('div');
  modal.className = 'modal open';
  modal.id = 'newGroupModal';
  modal.innerHTML = `
    <div class="modal-card">
      <div class="modal-head">
        <h3><i data-feather="users"></i> Создать группу</h3>
        <button class="icon-btn" onclick="document.getElementById('newGroupModal').remove()"><i data-feather="x"></i></button>
      </div>
      <div class="modal-body">
        <div class="form">
          <label>Название группы *<input id="groupNameInput" placeholder="Команда проекта..."/></label>
          <label>Участники</label>
          <input class="search-inline" placeholder="Поиск..." oninput="filterGroupUserList(this.value)" style="margin-bottom:8px"/>
          <div class="user-pick-list" id="groupUserList">
            ${users.map(u => `
              <label class="user-check-row" style="cursor:pointer">
                <input type="checkbox" class="group-member-cb" value="${u._id}" style="margin-right:8px"/>
                <img src="${u.avatar || `https://ui-avatars.com/api/?name=${encodeURIComponent(u.name)}&background=14b8a6&color=fff`}" class="chat-avatar-img sm"/>
                <div>
                  <div style="font-size:13px;font-weight:500">${u.name}</div>
                  <div style="font-size:11px;color:var(--muted)">${getRoleName(u.role)}</div>
                </div>
              </label>`).join('')}
          </div>
        </div>
      </div>
      <div class="modal-foot">
        <button class="btn btn-ghost" onclick="document.getElementById('newGroupModal').remove()">Отмена</button>
        <button class="btn btn-primary" onclick="createGroupChat()"><i data-feather="check"></i> Создать</button>
      </div>
    </div>`;
  document.body.appendChild(modal);
  feather.replace();
}

function filterGroupUserList(q) {
  const rows = document.querySelectorAll('#groupUserList .user-check-row');
  rows.forEach(row => {
    const name = row.querySelector('div > div')?.textContent || '';
    row.style.display = name.toLowerCase().includes(q.toLowerCase()) ? '' : 'none';
  });
}

async function createGroupChat() {
  const name = document.getElementById('groupNameInput')?.value?.trim();
  if (!name) { toast('Введите название группы', '', 'warning'); return; }
  const memberIds = [...document.querySelectorAll('.group-member-cb:checked')].map(cb => cb.value);
  if (!memberIds.length) { toast('Выберите хотя бы одного участника', '', 'warning'); return; }
  try {
    const res = await api.createGroupChat(name, memberIds);
    document.getElementById('newGroupModal')?.remove();
    chatList.unshift(res.data);
    renderChatList(chatList);
    openChat(res.data._id);
    toast('Группа создана', name, 'success');
  } catch(e) { toast('Ошибка', e.message, 'warning'); }
}

async function openGroupSettings(chatId) {
  const chat = chatList.find(c => c._id === chatId);
  if (!chat) return;
  const isAdmin = chat.admins?.some(a => (a._id || a) === currentUser._id);
  if (!isAdmin) { toast('Только администратор группы', '', 'warning'); return; }

  const users = allUsers.filter(u => u._id !== currentUser._id);
  const modal = document.createElement('div');
  modal.className = 'modal open';
  modal.id = 'groupSettingsModal';
  modal.innerHTML = `
    <div class="modal-card">
      <div class="modal-head">
        <h3><i data-feather="settings"></i> Настройки группы</h3>
        <button class="icon-btn" onclick="document.getElementById('groupSettingsModal').remove()"><i data-feather="x"></i></button>
      </div>
      <div class="modal-body">
        <div class="form">
          <label>Название<input id="editGroupName" value="${chat.name || ''}"/></label>
          <label>Участники</label>
          <div class="user-pick-list">
            ${users.map(u => {
              const isMember = chat.members?.some(m => (m._id||m) === u._id);
              return `<label class="user-check-row" style="cursor:pointer">
                <input type="checkbox" class="edit-group-cb" value="${u._id}" ${isMember ? 'checked' : ''} style="margin-right:8px"/>
                <img src="${u.avatar || `https://ui-avatars.com/api/?name=${encodeURIComponent(u.name)}&background=14b8a6&color=fff`}" class="chat-avatar-img sm"/>
                <div><div style="font-size:13px;font-weight:500">${u.name}</div><div style="font-size:11px;color:var(--muted)">${getRoleName(u.role)}</div></div>
              </label>`;}).join('')}
          </div>
        </div>
      </div>
      <div class="modal-foot">
        <button class="btn btn-ghost" onclick="document.getElementById('groupSettingsModal').remove()">Отмена</button>
        <button class="btn btn-primary" onclick="saveGroupSettings('${chatId}')"><i data-feather="save"></i> Сохранить</button>
      </div>
    </div>`;
  document.body.appendChild(modal);
  feather.replace();
}

async function saveGroupSettings(chatId) {
  const name = document.getElementById('editGroupName')?.value?.trim();
  const memberIds = [...document.querySelectorAll('.edit-group-cb:checked')].map(cb => cb.value);
  try {
    await api.updateGroupChat(chatId, { name, memberIds });
    document.getElementById('groupSettingsModal')?.remove();
    await refreshChatList();
    toast('Группа обновлена', '', 'success');
  } catch(e) { toast('Ошибка', e.message, 'warning'); }
}

/* Утилиты */
function stringToColor(str) {
  let hash = 0;
  for (let i=0; i<str.length; i++) hash = str.charCodeAt(i) + ((hash<<5) - hash);
  const colors = ['#14b8a6','#818cf8','#f59e0b','#22c55e','#ef4444','#3b82f6','#a855f7','#ec4899'];
  return colors[Math.abs(hash) % colors.length];
}

function formatChatTime(d) {
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'});
  const diff = now - d;
  if (diff < 7*24*3600*1000) return d.toLocaleDateString('ru-RU',{weekday:'short'});
  return d.toLocaleDateString('ru-RU',{day:'2-digit',month:'2-digit'});
}

function formatFileSize(bytes) {
  if (!bytes) return '';
  if (bytes < 1024) return bytes + ' Б';
  if (bytes < 1024*1024) return (bytes/1024).toFixed(1) + ' КБ';
  return (bytes/1024/1024).toFixed(1) + ' МБ';
}

function escapeHtml(str) {
  return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

/* =============== PROPOSALS: DELETE =============== */
async function deleteProposal(id, proposalId) {
  if (!confirm(`Удалить КП #${proposalId}? Это действие необратимо.`)) return;
  try {
    await api.deleteProposal(id);
    toast('КП удалено', `#${proposalId}`, 'success');
    loadProposals();
  } catch(e) { toast('Ошибка удаления КП', e.message, 'warning'); }
}

/* =============== LEADS: LINK EMAILS =============== */
async function openLinkEmailsModal(leadId) {
  let emails = [];
  try {
    const res = await api.getEmails();
    emails = res.data || [];
  } catch(e) {}

  const modal = document.createElement('div');
  modal.className = 'modal open';
  modal.id = 'linkEmailsModal';
  modal.setAttribute('data-lead-id', leadId);

  modal.innerHTML = `
    <div class="modal-card xl">
      <div class="modal-head">
        <h3><i data-feather="mail"></i> Привязать письма к заявке</h3>
        <button class="icon-btn" onclick="document.getElementById('linkEmailsModal').remove()"><i data-feather="x"></i></button>
      </div>
      <div class="modal-body">
        <input class="search-inline" placeholder="Поиск по теме или отправителю..." oninput="filterLinkEmails(this.value)" style="margin-bottom:12px"/>
        <div id="linkEmailsList" style="display:flex;flex-direction:column;gap:6px">
          ${emails.length === 0
            ? '<p class="muted" style="text-align:center;padding:24px">Нет писем. Подключите почтовый ящик.</p>'
            : emails.map(em => `
              <label class="link-email-row">
                <input type="checkbox" class="link-email-cb" value="${em._id}" style="flex-shrink:0"/>
                <div class="link-email-info">
                  <div class="link-email-subject">${em.subject || '(Без темы)'}</div>
                  <div class="link-email-meta">
                    <span><i data-feather="user" style="width:11px;height:11px"></i> ${em.fromName || em.from || '?'}</span>
                    <span><i data-feather="clock" style="width:11px;height:11px"></i> ${new Date(em.date).toLocaleDateString('ru-RU',{day:'2-digit',month:'short',year:'numeric'})}</span>
                    ${em.attachments?.length ? `<span><i data-feather="paperclip" style="width:11px;height:11px"></i> ${em.attachments.length}</span>` : ''}
                  </div>
                  <div class="link-email-preview">${(em.bodyText || em.body || '').replace(/<[^>]+>/g,'').slice(0,80)}</div>
                </div>
              </label>`).join('')}
        </div>
      </div>
      <div class="modal-foot">
        <button class="btn btn-ghost" onclick="document.getElementById('linkEmailsModal').remove()">Отмена</button>
        <button class="btn btn-primary" onclick="saveLinkEmails('${leadId}')">
          <i data-feather="link"></i> Привязать выбранные
        </button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
  feather.replace();
}

function filterLinkEmails(q) {
  const rows = document.querySelectorAll('.link-email-row');
  rows.forEach(row => {
    const text = row.querySelector('.link-email-subject')?.textContent + ' ' + row.querySelector('.link-email-meta')?.textContent;
    row.style.display = text.toLowerCase().includes(q.toLowerCase()) ? '' : 'none';
  });
}

async function saveLinkEmails(leadId) {
  const selected = [...document.querySelectorAll('.link-email-cb:checked')].map(cb => cb.value);
  if (!selected.length) { toast('Выберите хотя бы одно письмо', '', 'warning'); return; }
  try {
    await Promise.all(selected.map(emailId => api.linkEmailToLead(leadId, emailId)));
    toast('Письма привязаны', `${selected.length} шт.`, 'success');
    document.getElementById('linkEmailsModal')?.remove();
    // Обновляем карточку заявки если открыта
    if (document.getElementById('leadDetailModal')) openLeadDetail(leadId);
  } catch(e) { toast('Ошибка', e.message, 'warning'); }
}

async function unlinkEmail(leadId, emailId) {
  if (!confirm('Отвязать письмо от заявки?')) return;
  try {
    await api.unlinkEmailFromLead(leadId, emailId);
    toast('Письмо отвязано', '', 'success');
    openLeadDetail(leadId);
  } catch(e) { toast('Ошибка', e.message, 'warning'); }
}

/* =============== CLIENTS: BIN CHECK =============== */
// Патч saveClient — вызывается при добавлении клиента
const _origSaveClient = typeof saveClient === 'function' ? saveClient : null;

/* =============== CLIENT: FORCE CREATE =============== */
async function forceCreateClient() {
  if (!window._pendingClientData) return;
  try {
    await api.createClient({ ...window._pendingClientData, forceCreate: true });
    document.getElementById('newClientModal')?.remove();
    window._pendingClientData = null;
    toast('Клиент создан', '', 'success');
    loadClients();
  } catch(e) { toast('Ошибка', e.message, 'warning'); }
}

/* =============== PROFILE MODAL =============== */
function openProfileModal() {
  document.getElementById('profileModal')?.remove();

  const u = currentUser;
  if (!u) return;

  const isAdmin = u.role === 'admin';
  const ava = u.avatar || `https://ui-avatars.com/api/?name=${encodeURIComponent(u.name)}&background=14b8a6&color=fff&size=200`;
  const roleLabel = getRoleName(u.role);

  const modal = document.createElement('div');
  modal.className = 'modal open';
  modal.id = 'profileModal';
  modal.innerHTML = `
    <div class="modal-card" style="max-width:520px">
      <div class="modal-head">
        <h3><i data-feather="user"></i> Мой профиль</h3>
        <button class="icon-btn" onclick="document.getElementById('profileModal').remove()"><i data-feather="x"></i></button>
      </div>
      <div class="modal-body" style="padding:0">

        <!-- Шапка профиля с аватаркой -->
        <div class="profile-hero">
          <div class="profile-ava-wrap" onclick="document.getElementById('profileAvaInput').click()" title="Нажми чтобы сменить аватарку">
            <img id="profileAvaPreview" src="${ava}" alt="Аватарка"/>
            <div class="profile-ava-overlay">
              <i data-feather="camera"></i>
            </div>
          </div>
          <input type="file" id="profileAvaInput" accept="image/jpeg,image/png,image/webp,image/gif" style="display:none" onchange="handleProfileAvaChange(this)"/>
          <div class="profile-hero-info">
            <div class="profile-hero-name">${u.name}</div>
            <div class="profile-hero-role">${roleLabel}</div>
            ${u.department ? `<div class="profile-hero-dept"><i data-feather="briefcase" style="width:12px;height:12px"></i> ${u.department}</div>` : ''}
          </div>
        </div>

        <!-- Табы -->
        <div class="profile-tabs">
          <button class="profile-tab active" onclick="switchProfileTab('info', this)">Личные данные</button>
          <button class="profile-tab" onclick="switchProfileTab('password', this)">Пароль</button>
          <button class="profile-tab" onclick="switchProfileTab('about', this)">О себе</button>
        </div>

        <!-- Таб: Личные данные -->
        <div class="profile-tab-content" id="profileTabInfo">
          <div class="form" style="padding:20px">
            <div class="row">
              <label>Имя
                <input id="profileName" value="${escapeAttr(u.name)}" placeholder="Ваше имя"/>
              </label>
              <label>Телефон
                <input id="profilePhone" value="${escapeAttr(u.phone || '')}" placeholder="+7 (777) 000-00-00"/>
              </label>
            </div>
            <label>Email (только для чтения)
              <input value="${escapeAttr(u.email)}" disabled style="opacity:.5"/>
            </label>
            <label>Отдел (только для чтения)
              <input value="${escapeAttr(u.department || '—')}" disabled style="opacity:.5"/>
            </label>
            <label>Роль (только для чтения)
              <input value="${roleLabel}" disabled style="opacity:.5"/>
            </label>
            <div style="display:flex;gap:8px;margin-top:4px">
              <button class="btn btn-primary" onclick="saveProfileInfo()"><i data-feather="save"></i> Сохранить</button>
            </div>
          </div>
        </div>

        <!-- Таб: Пароль -->
        <div class="profile-tab-content" id="profileTabPassword" style="display:none">
          <div class="form" style="padding:20px">
            ${isAdmin
              ? `<div class="info-banner" style="background:rgba(20,184,166,.1);border:1px solid rgba(20,184,166,.3);border-radius:8px;padding:10px 14px;font-size:13px;margin-bottom:16px">
                  <i data-feather="shield" style="width:14px;height:14px;color:var(--primary)"></i>
                  Вы администратор. Смена пароля доступна также через <b>Настройки → Пользователи</b>.
                </div>` : ''}
            <label>Текущий пароль
              <input type="password" id="profileCurrentPass" placeholder="Введите текущий пароль" autocomplete="current-password"/>
            </label>
            <label>Новый пароль
              <input type="password" id="profileNewPass" placeholder="Минимум 6 символов" autocomplete="new-password"/>
            </label>
            <label>Повтор нового пароля
              <input type="password" id="profileNewPass2" placeholder="Повторите новый пароль" autocomplete="new-password"/>
            </label>
            <div id="profilePassStrength" style="height:4px;border-radius:2px;background:var(--line);margin:-8px 0 8px;transition:background .3s,width .3s"></div>
            <button class="btn btn-primary" onclick="saveProfilePassword()"><i data-feather="lock"></i> Сменить пароль</button>
          </div>
        </div>

        <!-- Таб: О себе -->
        <div class="profile-tab-content" id="profileTabAbout" style="display:none">
          <div style="padding:20px">
            <div class="profile-stat-grid">
              <div class="profile-stat-card">
                <div class="profile-stat-icon" style="background:rgba(20,184,166,.15)"><i data-feather="inbox" style="color:var(--primary)"></i></div>
                <div class="profile-stat-val" id="pstatLeads">—</div>
                <div class="profile-stat-label">Заявок</div>
              </div>
              <div class="profile-stat-card">
                <div class="profile-stat-icon" style="background:rgba(245,158,11,.15)"><i data-feather="check-square" style="color:#f59e0b"></i></div>
                <div class="profile-stat-val" id="pstatTasks">—</div>
                <div class="profile-stat-label">Задач</div>
              </div>
              <div class="profile-stat-card">
                <div class="profile-stat-icon" style="background:rgba(129,140,248,.15)"><i data-feather="award" style="color:#818cf8"></i></div>
                <div class="profile-stat-val" id="pstatWon">—</div>
                <div class="profile-stat-label">Выиграно</div>
              </div>
              <div class="profile-stat-card">
                <div class="profile-stat-icon" style="background:rgba(34,197,94,.15)"><i data-feather="calendar" style="color:#22c55e"></i></div>
                <div class="profile-stat-val">${u.createdAt ? new Date(u.createdAt).toLocaleDateString('ru-RU',{day:'numeric',month:'long',year:'numeric'}) : '—'}</div>
                <div class="profile-stat-label">В системе с</div>
              </div>
            </div>
            <div style="margin-top:16px;padding:12px;background:var(--panel-2);border-radius:10px;font-size:13px">
              <div style="display:flex;justify-content:space-between;margin-bottom:6px">
                <span class="muted">Последний вход</span>
                <span>${u.lastLogin ? new Date(u.lastLogin).toLocaleString('ru-RU') : 'нет данных'}</span>
              </div>
              <div style="display:flex;justify-content:space-between">
                <span class="muted">ID пользователя</span>
                <span style="font-family:monospace;font-size:11px">${u._id}</span>
              </div>
            </div>
          </div>
        </div>

      </div>
    </div>
  `;
  document.body.appendChild(modal);
  feather.replace();

  // Загружаем статистику
  loadProfileStats();

  // Показываем силу пароля при вводе
  document.getElementById('profileNewPass')?.addEventListener('input', function() {
    updatePasswordStrength(this.value);
  });
}

function escapeAttr(str) {
  return String(str || '').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/</g, '&lt;');
}

function switchProfileTab(tab, btn) {
  // Скрываем все табы
  document.querySelectorAll('.profile-tab-content').forEach(el => el.style.display = 'none');
  document.querySelectorAll('.profile-tab').forEach(el => el.classList.remove('active'));

  // Показываем нужный
  const map = { info: 'profileTabInfo', password: 'profileTabPassword', about: 'profileTabAbout' };
  const el = document.getElementById(map[tab]);
  if (el) el.style.display = '';
  btn.classList.add('active');
}

// Превью аватарки
function handleProfileAvaChange(input) {
  const file = input.files[0];
  if (!file) return;

  if (file.size > 5 * 1024 * 1024) {
    toast('Файл слишком большой', 'Максимум 5МБ', 'warning');
    return;
  }

  // Показываем превью
  const reader = new FileReader();
  reader.onload = (e) => {
    const preview = document.getElementById('profileAvaPreview');
    if (preview) preview.src = e.target.result;
  };
  reader.readAsDataURL(file);

  // Сразу загружаем
  uploadProfileAvatar(file);
}

async function uploadProfileAvatar(file) {
  const overlay = document.querySelector('.profile-ava-overlay');
  if (overlay) overlay.innerHTML = '<i data-feather="loader"></i> Загрузка...';
  feather.replace();

  try {
    const res = await api.uploadAvatar(file);

    // Обновляем currentUser
    currentUser.avatar = res.avatar;

    // Обновляем все аватарки в хедере
    const headerAva = document.getElementById('userAvatar');
    if (headerAva) headerAva.src = res.avatar + '?t=' + Date.now();

    toast('Аватарка обновлена', '', 'success');
    if (overlay) { overlay.innerHTML = '<i data-feather="camera"></i>'; feather.replace(); }
  } catch(e) {
    toast('Ошибка загрузки аватарки', e.message, 'warning');
    if (overlay) { overlay.innerHTML = '<i data-feather="camera"></i>'; feather.replace(); }
  }
}

async function saveProfileInfo() {
  const name = document.getElementById('profileName')?.value?.trim();
  const phone = document.getElementById('profilePhone')?.value?.trim();

  if (!name) { toast('Введите имя', '', 'warning'); return; }

  const btn = document.querySelector('#profileTabInfo .btn-primary');
  if (btn) { btn.disabled = true; btn.innerHTML = '<i data-feather="loader"></i> Сохраняем...'; feather.replace(); }

  try {
    const res = await api.updateProfile({ name, phone });
    currentUser.name = res.user.name;
    currentUser.phone = res.user.phone;

    // Обновляем хедер
    const nameEl = document.getElementById('userName');
    if (nameEl) nameEl.textContent = res.user.name;

    toast('Профиль обновлён', '', 'success');
  } catch(e) {
    toast('Ошибка сохранения', e.message, 'warning');
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = '<i data-feather="save"></i> Сохранить'; feather.replace(); }
  }
}

async function saveProfilePassword() {
  const current = document.getElementById('profileCurrentPass')?.value;
  const newPass  = document.getElementById('profileNewPass')?.value;
  const newPass2 = document.getElementById('profileNewPass2')?.value;

  if (!current || !newPass || !newPass2) { toast('Заполните все поля', '', 'warning'); return; }
  if (newPass.length < 6) { toast('Новый пароль минимум 6 символов', '', 'warning'); return; }
  if (newPass !== newPass2) { toast('Пароли не совпадают', '', 'warning'); return; }

  const btn = document.querySelector('#profileTabPassword .btn-primary');
  if (btn) { btn.disabled = true; btn.innerHTML = '<i data-feather="loader"></i> Меняем...'; feather.replace(); }

  try {
    await api.changePassword(current, newPass);
    toast('Пароль успешно изменён', 'При следующем входе используй новый пароль', 'success');
    document.getElementById('profileCurrentPass').value = '';
    document.getElementById('profileNewPass').value = '';
    document.getElementById('profileNewPass2').value = '';
    updatePasswordStrength('');
  } catch(e) {
    toast('Ошибка смены пароля', e.message, 'warning');
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = '<i data-feather="lock"></i> Сменить пароль'; feather.replace(); }
  }
}

function updatePasswordStrength(pass) {
  const bar = document.getElementById('profilePassStrength');
  if (!bar) return;
  let strength = 0;
  if (pass.length >= 6) strength++;
  if (pass.length >= 10) strength++;
  if (/[A-Z]/.test(pass)) strength++;
  if (/[0-9]/.test(pass)) strength++;
  if (/[^A-Za-z0-9]/.test(pass)) strength++;

  const colors = ['', '#ef4444', '#f59e0b', '#f59e0b', '#22c55e', '#14b8a6'];
  const widths = ['0%', '20%', '40%', '60%', '80%', '100%'];
  bar.style.background = colors[strength] || 'var(--line)';
  bar.style.width = widths[strength];
  bar.style.height = strength > 0 ? '4px' : '4px';
}

async function loadProfileStats() {
  try {
    const [leadsRes, tasksRes] = await Promise.all([
      api.getLeads({ assignee: currentUser._id, limit: 1 }),
      api.getTasks({ assignee: currentUser._id, limit: 1 })
    ]);
    const leads = leadsRes.pagination?.total || 0;
    const tasks = tasksRes.pagination?.total || 0;
    const won   = leadsRes.stats?.['Завершена'] || 0;

    const el = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
    el('pstatLeads', leads);
    el('pstatTasks', tasks);
    el('pstatWon', won);
  } catch(e) {}
}

/* ── Отчёт по КП ────────────────────────────────────────────────── */
async function renderProposalsReport(params, el) {
  try {
    const res = await api.getReportsProposals(params);
    const { managers = [], bestManager, totals = {} } = res.data || {};
    const from = document.getElementById('reportFrom')?.value;
    const to   = document.getElementById('reportTo')?.value;

    const STATUS_COLORS = { 'Принято':'#22c55e','Отклонено':'#ef4444','Отправлено':'#3b82f6','Черновик':'#94a3b8' };

    el.innerHTML = `
      <!-- PDF кнопка -->
      ${currentUser?.role === 'admin' ? `
      <div style="display:flex;justify-content:flex-end;margin-bottom:16px">
        <button class="btn btn-primary" onclick="downloadReportPDF()">
          <i data-feather="download"></i> Скачать PDF отчёт
        </button>
      </div>` : ''}

      <!-- KPI -->
      <div class="kpi-grid" style="margin-bottom:20px">
        <div class="kpi-card"><span class="kpi-label">Всего КП</span><div class="kpi-value">${totals.proposals||0}</div></div>
        <div class="kpi-card"><span class="kpi-label">Отправлено</span><div class="kpi-value">${totals.sent||0}</div></div>
        <div class="kpi-card"><span class="kpi-label">Принято</span><div class="kpi-value" style="color:#22c55e">${totals.won||0}</div></div>
        <div class="kpi-card"><span class="kpi-label">Сумма КП</span><div class="kpi-value" style="font-size:16px">${((totals.amount||0)/1000000).toFixed(1)} млн ₸</div></div>
        <div class="kpi-card"><span class="kpi-label">Принято (сумма)</span><div class="kpi-value" style="font-size:16px;color:#22c55e">${((totals.wonAmount||0)/1000000).toFixed(1)} млн ₸</div></div>
      </div>

      <!-- Лучший менеджер -->
      ${bestManager ? `
      <div class="best-manager-card panel" style="margin-bottom:20px">
        <div class="best-manager-trophy">🏆</div>
        <div class="best-manager-info">
          <div class="best-manager-label">Лучший менеджер периода</div>
          <div class="best-manager-name">${bestManager.manager.name}</div>
          <div class="best-manager-stats">
            Принятых КП: <b>${bestManager.proposals.won}</b> &nbsp;·&nbsp;
            На сумму: <b>${(bestManager.amounts.won/1000000).toFixed(2)} млн ₸</b> &nbsp;·&nbsp;
            Клиентов: <b>${bestManager.clients.length}</b>
          </div>
        </div>
      </div>` : ''}

      <!-- Таблица менеджеров -->
      <div class="panel" style="margin-bottom:20px;overflow-x:auto">
        <div style="font-weight:700;font-size:15px;margin-bottom:14px"><i data-feather="bar-chart-2"></i> По менеджерам</div>
        ${managers.length === 0 ? '<p class="muted" style="text-align:center;padding:30px">Нет данных за выбранный период</p>' : `
        <table class="table">
          <thead><tr>
            <th>#</th><th>Менеджер</th><th>Всего КП</th><th>Отправлено</th>
            <th>Принято</th><th>Отклонено</th><th>Конверсия</th>
            <th>Сумма КП</th><th>Принято (₸)</th><th>Клиенты</th>
          </tr></thead>
          <tbody>
            ${managers.map((m, idx) => {
              const conv = m.proposals.sent > 0 ? Math.round(m.proposals.won/m.proposals.sent*100) : 0;
              const isBest = bestManager && bestManager.manager._id === m.manager._id;
              return `<tr style="${isBest ? 'background:rgba(245,158,11,.08)' : ''}">
                <td class="tc" style="font-weight:600">${idx+1}${isBest ? ' 🏆' : ''}</td>
                <td>
                  <div style="display:flex;align-items:center;gap:8px">
                    <img src="${m.manager.avatar || `https://ui-avatars.com/api/?name=${encodeURIComponent(m.manager.name)}&background=14b8a6&color=fff&size=28`}" style="width:28px;height:28px;border-radius:50%;object-fit:cover"/>
                    <div><div style="font-weight:600">${m.manager.name}</div><div style="font-size:11px;color:var(--muted)">${m.manager.department||''}</div></div>
                  </div>
                </td>
                <td class="tc"><b>${m.proposals.total}</b></td>
                <td class="tc">${m.proposals.sent}</td>
                <td class="tc" style="color:#22c55e;font-weight:700">${m.proposals.won}</td>
                <td class="tc" style="color:#ef4444">${m.proposals.lost}</td>
                <td class="tc">
                  <div style="display:flex;align-items:center;gap:5px">
                    <div style="flex:1;height:5px;background:var(--line);border-radius:3px;min-width:30px">
                      <div style="height:5px;border-radius:3px;width:${conv}%;background:${conv>50?'#22c55e':conv>25?'#f59e0b':'#ef4444'}"></div>
                    </div>
                    <span style="font-size:12px;font-weight:600">${conv}%</span>
                  </div>
                </td>
                <td style="text-align:right">${(m.amounts.total/1000000).toFixed(2)} млн</td>
                <td style="text-align:right;color:#22c55e;font-weight:700">${(m.amounts.won/1000000).toFixed(2)} млн</td>
                <td style="font-size:12px;max-width:180px">${m.clients.slice(0,3).join(', ')}${m.clients.length>3?` +${m.clients.length-3}`:''}</td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>`}
      </div>

      <!-- Детальный список всех КП -->
      <div class="panel" style="overflow-x:auto">
        <div style="font-weight:700;font-size:15px;margin-bottom:14px"><i data-feather="list"></i> Все КП за период</div>
        ${managers.flatMap(m => m.items).length === 0 ? '<p class="muted" style="text-align:center;padding:30px">Нет КП</p>' : `
        <table class="table">
          <thead><tr><th>№ КП</th><th>Менеджер</th><th>Клиент</th><th>Название</th><th>Статус</th><th>Сумма</th><th>Дата</th></tr></thead>
          <tbody>
            ${managers.flatMap(m => m.items.map(p => `
              <tr>
                <td style="font-family:monospace;font-size:11px">${p.proposalId}</td>
                <td>${m.manager.name}</td>
                <td>${p.client}</td>
                <td style="max-width:200px;font-size:12px">${p.title}</td>
                <td><span class="status-badge" style="background:${STATUS_COLORS[p.status]||'#94a3b8'}22;color:${STATUS_COLORS[p.status]||'#94a3b8'}">${p.status}</span></td>
                <td style="text-align:right;font-weight:600">${(p.total||0).toLocaleString('ru-RU',{minimumFractionDigits:2})} ${p.currency||'KZT'}</td>
                <td>${new Date(p.createdAt).toLocaleDateString('ru-RU')}</td>
              </tr>`)).join('')}
          </tbody>
        </table>`}
      </div>
    `;
    feather.replace();
  } catch(e) {
    el.innerHTML = `<div class="panel" style="text-align:center;padding:40px;color:var(--muted)">Ошибка загрузки: ${e.message}</div>`;
  }
}

async function downloadReportPDF() {
  const from = document.getElementById('reportFrom')?.value || '';
  const to   = document.getElementById('reportTo')?.value || '';
  const params = `?${from?'from='+from:''}${from&&to?'&':''}${to?'to='+to:''}`;
  toast('Генерируем отчёт...', '', 'info');
  try {
    const res = await api.generateReportPDF(params);
    if (res.htmlUrl) {
      window.open(res.htmlUrl, '_blank');
      toast('Отчёт открыт', 'Нажмите «Печать / PDF» в новой вкладке', 'success');
    }
  } catch(e) { toast('Ошибка', e.message, 'warning'); }
}

/* ── Отчёт по заявкам (переименованный) ─────────────────────────── */
async function renderLeadsReport(params, el) {
  try {
    const leadsRes = await api.getReportsLeads(params);
    const { byStatus=[], bySource=[], recentDynamic=[] } = leadsRes.data || {};

    el.innerHTML = `
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-bottom:20px">
        <div class="panel">
          <div style="font-weight:700;font-size:14px;margin-bottom:14px;display:flex;align-items:center;gap:8px"><i data-feather="pie-chart"></i> Воронка заявок</div>
          ${byStatus.map(s => {
            const total = byStatus.reduce((a,b) => a+b.count,0)||1;
            const pct = Math.round(s.count/total*100);
            const colors = {'Новая':'#14b8a6','В работе':'#3b82f6','Завершена':'#22c55e','Отклонена':'#ef4444','Ожидает КП':'#f59e0b'};
            const c = colors[s._id]||'#8a98b3';
            return `<div style="margin-bottom:10px">
              <div style="display:flex;justify-content:space-between;font-size:13px;margin-bottom:4px">
                <span>${s._id||'Не указан'}</span><span style="font-weight:600">${s.count} (${pct}%)</span>
              </div>
              <div style="height:8px;background:var(--line);border-radius:4px">
                <div style="height:8px;background:${c};border-radius:4px;width:${pct}%"></div>
              </div>
            </div>`;
          }).join('')}
        </div>
        <div class="panel">
          <div style="font-weight:700;font-size:14px;margin-bottom:14px;display:flex;align-items:center;gap:8px"><i data-feather="zap"></i> Источники</div>
          ${bySource.map(s => `
            <div style="display:flex;justify-content:space-between;padding:7px 0;border-bottom:1px solid var(--line);font-size:13px">
              <span>${s._id||'Не указан'}</span><span style="font-weight:600">${s.count}</span>
            </div>`).join('')}
        </div>
      </div>
    `;
    feather.replace();
  } catch(e) {
    el.innerHTML = `<div class="panel" style="text-align:center;padding:40px;color:var(--muted)">Ошибка: ${e.message}</div>`;
  }
}

/* =============== CURRENCY RATES =============== */
async function loadCurrencyRates() {
  const el = document.getElementById('currencyStrip');
  if (!el) return;

  try {
    // Используем открытый API exchangerate-api (бесплатный, без ключа для базовых валют)
    // Базовая валюта KZT
    const res = await fetch('https://api.exchangerate-api.com/v4/latest/KZT');
    const data = await res.json();
    const rates = data.rates || {};

    // Нам нужны USD, EUR, RUB, CNY к KZT — переворачиваем (сколько KZT за 1 единицу)
    const currencies = [
      { code: 'USD', name: 'Доллар',  flag: '🇺🇸', kztRate: rates.USD ? (1/rates.USD) : null },
      { code: 'EUR', name: 'Евро',    flag: '🇪🇺', kztRate: rates.EUR ? (1/rates.EUR) : null },
      { code: 'RUB', name: 'Рубль',   flag: '🇷🇺', kztRate: rates.RUB ? (1/rates.RUB) : null },
      { code: 'CNY', name: 'Юань',    flag: '🇨🇳', kztRate: rates.CNY ? (1/rates.CNY) : null },
    ];

    const now = new Date().toLocaleTimeString('ru-RU', { hour:'2-digit', minute:'2-digit' });

    el.innerHTML = `
      <div class="currency-label"><i data-feather="trending-up"></i> Курсы валют</div>
      ${currencies.map(c => c.kztRate ? `
        <div class="currency-item">
          <span class="currency-flag">${c.flag}</span>
          <span class="currency-code">${c.code}</span>
          <span class="currency-rate">${c.kztRate.toFixed(2)} ₸</span>
        </div>` : '').join('')}
      <div class="currency-updated">обновлено ${now}</div>
    `;
    feather.replace();
  } catch(e) {
    // Fallback — статичные примерные курсы
    el.innerHTML = `
      <div class="currency-label"><i data-feather="trending-up"></i> Курсы валют</div>
      <div class="currency-item"><span class="currency-flag">🇺🇸</span><span class="currency-code">USD</span><span class="currency-rate">≈ 450 ₸</span></div>
      <div class="currency-item"><span class="currency-flag">🇪🇺</span><span class="currency-code">EUR</span><span class="currency-rate">≈ 490 ₸</span></div>
      <div class="currency-item"><span class="currency-flag">🇷🇺</span><span class="currency-code">RUB</span><span class="currency-rate">≈ 4.9 ₸</span></div>
      <div class="currency-item"><span class="currency-flag">🇨🇳</span><span class="currency-code">CNY</span><span class="currency-rate">≈ 62 ₸</span></div>
      <div class="currency-updated" style="color:#f59e0b">офлайн</div>
    `;
    feather.replace();
  }
}

/* =============== MOBILE SIDEBAR =============== */
function toggleMobileSidebar() {
  const sidebar = document.querySelector('.sidebar');
  const overlay = document.getElementById('mobileOverlay');
  sidebar?.classList.toggle('mobile-open');
  overlay?.classList.toggle('open');
}
function closeMobileSidebar() {
  document.querySelector('.sidebar')?.classList.remove('mobile-open');
  document.getElementById('mobileOverlay')?.classList.remove('open');
}
// Закрываем при навигации на мобиле
const origNavigate = navigate;

/* =============== EMAIL SECURITY =============== */
/**
 * Санитизация HTML тела письма.
 * Разрешаем безопасный HTML (форматирование), блокируем всё опасное.
 * Используем iframe sandbox для полной изоляции HTML писем.
 */
function sanitizeEmailBody(htmlBody, textBody) {
  if (!htmlBody && !textBody) {
    return '<p class="muted" style="text-align:center;padding:20px">Нет содержимого</p>';
  }

  // Если только текст — рендерим как plain text (безопасно)
  if (!htmlBody && textBody) {
    const safe = textBody
      .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
      .replace(/"/g,'&quot;').replace(/'/g,'&#39;')
      .replace(/\n/g,'<br/>');
    return `<pre style="white-space:pre-wrap;font-family:inherit;font-size:14px;line-height:1.7;word-break:break-word">${safe}</pre>`;
  }

  // HTML письмо — изолируем в sandboxed iframe
  // srcdoc + sandbox="allow-same-origin" — JS письма не исполняется
  const escaped = htmlBody
    .replace(/&/g,'&amp;')
    .replace(/"/g,'&quot;');

  return `<iframe
    srcdoc="${escaped}"
    sandbox="allow-same-origin"
    style="width:100%;min-height:400px;border:none;background:#fff;border-radius:8px"
    onload="this.style.height=(this.contentWindow.document.body.scrollHeight+40)+'px'"
    referrerpolicy="no-referrer"
  ></iframe>`;
}

/* =============== PERSONAL CONTACTS =============== */
let contactsData = [];
let contactSearchTimer = null;
let contactShowFavorites = false;

async function loadPersonalContacts(search = '') {
  const params = `?search=${encodeURIComponent(search)}&limit=200${contactShowFavorites ? '&favorite=true' : ''}`;
  $('#viewsContainer').innerHTML = `
    <section class="view active" data-view="contacts">
      <div class="page-head">
        <div><h1>Контакты</h1><p class="muted">Личная контактная книга — видите только вы</p></div>
        <div class="page-head-actions" style="flex-wrap:wrap;gap:8px">
          <button class="btn btn-ghost${contactShowFavorites ? ' active-filter' : ''}" onclick="toggleContactFavFilter()">
            <i data-feather="star"></i> <span class="btn-label">Избранные</span>
          </button>
          <button class="btn btn-primary" onclick="openContactModal()">
            <i data-feather="user-plus"></i> <span class="btn-label">Добавить</span>
          </button>
        </div>
      </div>
      <div class="contacts-search-wrap">
        <i data-feather="search"></i>
        <input id="contactSearchInp" class="contacts-search" placeholder="Поиск по имени, телефону, email, компании..."
          value="${escapeAttr(search)}"
          oninput="debouncedContactSearch(this.value)"/>
        ${search ? `<button class="icon-btn" onclick="loadPersonalContacts('')" style="flex-shrink:0"><i data-feather="x"></i></button>` : ''}
      </div>
      <div id="contactsGrid" class="contacts-grid">
        <div style="display:flex;align-items:center;gap:10px;padding:40px;color:var(--muted);justify-content:center">
          <i data-feather="loader"></i> Загрузка...
        </div>
      </div>
    </section>
  `;
  feather.replace();

  try {
    const res = await api.getContacts(params);
    contactsData = res.data || [];
    renderContactsGrid(contactsData);
  } catch(e) {
    toast('Ошибка загрузки контактов', e.message, 'warning');
  }
}

function debouncedContactSearch(val) {
  clearTimeout(contactSearchTimer);
  contactSearchTimer = setTimeout(() => loadPersonalContacts(val), 350);
}

function toggleContactFavFilter() {
  contactShowFavorites = !contactShowFavorites;
  loadPersonalContacts(document.getElementById('contactSearchInp')?.value || '');
}

function renderContactsGrid(contacts) {
  const el = document.getElementById('contactsGrid');
  if (!el) return;

  if (!contacts.length) {
    el.innerHTML = `
      <div class="contacts-empty">
        <i data-feather="user-x" style="width:48px;height:48px;color:var(--muted)"></i>
        <h3>Контактов нет</h3>
        <p class="muted">Добавьте первый контакт</p>
        <button class="btn btn-primary" onclick="openContactModal()"><i data-feather="user-plus"></i> Добавить контакт</button>
      </div>
    `;
    feather.replace();
    return;
  }

  // Группируем по первой букве
  const groups = {};
  contacts.forEach(c => {
    const letter = c.favorite ? '★' : (c.name[0]?.toUpperCase() || '#');
    if (!groups[letter]) groups[letter] = [];
    groups[letter].push(c);
  });

  const sortedKeys = Object.keys(groups).sort((a,b) => {
    if (a === '★') return -1;
    if (b === '★') return 1;
    return a.localeCompare(b, 'ru');
  });

  el.innerHTML = sortedKeys.map(letter => `
    <div class="contacts-group">
      <div class="contacts-group-letter">${letter}</div>
      <div class="contacts-cards-row">
        ${groups[letter].map(c => renderContactCard(c)).join('')}
      </div>
    </div>
  `).join('');
  feather.replace();
}

function renderContactCard(c) {
  const initials = c.name.split(' ').map(w => w[0]).join('').slice(0,2).toUpperCase();
  const colors = ['#14b8a6','#818cf8','#f59e0b','#22c55e','#ef4444','#3b82f6','#a855f7'];
  const color = colors[c.name.charCodeAt(0) % colors.length];

  return `
    <div class="contact-card" onclick="openContactDetail('${c._id}')">
      <div class="contact-card-head">
        <div class="contact-avatar" style="background:${color}">${initials}</div>
        <button class="icon-btn contact-fav-btn ${c.favorite ? 'active' : ''}"
          title="${c.favorite ? 'Убрать из избранных' : 'В избранные'}"
          onclick="event.stopPropagation();toggleFavorite('${c._id}')">
          <i data-feather="star" style="width:14px;height:14px"></i>
        </button>
      </div>
      <div class="contact-card-name">${c.name}</div>
      ${c.company ? `<div class="contact-card-company"><i data-feather="briefcase" style="width:11px;height:11px"></i> ${c.company}</div>` : ''}
      ${c.position ? `<div class="contact-card-pos">${c.position}</div>` : ''}
      <div class="contact-card-contacts">
        ${c.phone ? `<a href="tel:${c.phone}" onclick="event.stopPropagation()" class="contact-chip phone">
          <i data-feather="phone" style="width:11px;height:11px"></i> ${c.phone}
        </a>` : ''}
        ${c.email ? `<a href="mailto:${c.email}" onclick="event.stopPropagation()" class="contact-chip email">
          <i data-feather="mail" style="width:11px;height:11px"></i> ${c.email}
        </a>` : ''}
        ${c.telegram ? `<a href="https://t.me/${c.telegram.replace('@','')}" target="_blank" onclick="event.stopPropagation()" class="contact-chip tg">
          <i data-feather="send" style="width:11px;height:11px"></i> ${c.telegram}
        </a>` : ''}
      </div>
    </div>
  `;
}

function openContactDetail(id) {
  const c = contactsData.find(x => x._id === id);
  if (!c) return;

  const modal = document.createElement('div');
  modal.className = 'modal open';
  modal.id = 'contactDetailModal';
  const initials = c.name.split(' ').map(w => w[0]).join('').slice(0,2).toUpperCase();
  const colors = ['#14b8a6','#818cf8','#f59e0b','#22c55e','#ef4444','#3b82f6','#a855f7'];
  const color = colors[c.name.charCodeAt(0) % colors.length];

  modal.innerHTML = `
    <div class="modal-card" style="max-width:480px">
      <div class="modal-head">
        <h3>Контакт</h3>
        <div style="display:flex;gap:8px">
          <button class="btn btn-ghost" onclick="document.getElementById('contactDetailModal').remove();openContactModal('${c._id}')">
            <i data-feather="edit-2"></i>
          </button>
          <button class="icon-btn" onclick="document.getElementById('contactDetailModal').remove()"><i data-feather="x"></i></button>
        </div>
      </div>
      <div class="modal-body" style="padding:24px">
        <div style="display:flex;align-items:center;gap:16px;margin-bottom:20px">
          <div style="width:64px;height:64px;border-radius:50%;background:${color};display:flex;align-items:center;justify-content:center;font-size:22px;font-weight:700;color:#fff;flex-shrink:0">${initials}</div>
          <div>
            <div style="font-size:20px;font-weight:700">${c.name}</div>
            ${c.position ? `<div style="color:var(--muted);font-size:13px">${c.position}</div>` : ''}
            ${c.company  ? `<div style="color:var(--primary);font-size:13px;font-weight:500">${c.company}</div>` : ''}
          </div>
        </div>
        <div class="contact-detail-rows">
          ${c.phone   ? `<div class="cdr"><i data-feather="phone"></i><a href="tel:${c.phone}">${c.phone}</a></div>` : ''}
          ${c.phone2  ? `<div class="cdr"><i data-feather="phone-call"></i><a href="tel:${c.phone2}">${c.phone2}</a></div>` : ''}
          ${c.email   ? `<div class="cdr"><i data-feather="mail"></i><a href="mailto:${c.email}">${c.email}</a></div>` : ''}
          ${c.telegram? `<div class="cdr"><i data-feather="send"></i><a href="https://t.me/${c.telegram.replace('@','')}" target="_blank">${c.telegram}</a></div>` : ''}
          ${c.whatsapp? `<div class="cdr"><i data-feather="message-circle"></i><a href="https://wa.me/${c.whatsapp.replace(/\D/g,'')}" target="_blank">${c.whatsapp}</a></div>` : ''}
          ${c.notes   ? `<div class="cdr" style="align-items:flex-start"><i data-feather="file-text" style="margin-top:2px"></i><span style="white-space:pre-wrap">${c.notes}</span></div>` : ''}
        </div>
        ${c.tags?.length ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:12px">${c.tags.map(t=>`<span class="tag-pill">${t}</span>`).join('')}</div>` : ''}
      </div>
      <div class="modal-foot">
        <button class="btn btn-ghost" style="color:#ef4444;border-color:#ef4444" onclick="deleteContact('${c._id}')">
          <i data-feather="trash-2"></i> Удалить
        </button>
        <button class="btn btn-ghost" onclick="document.getElementById('contactDetailModal').remove()">Закрыть</button>
        <button class="btn btn-primary" onclick="document.getElementById('contactDetailModal').remove();openContactModal('${c._id}')">
          <i data-feather="edit-2"></i> Редактировать
        </button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
  feather.replace();
}

function openContactModal(editId) {
  const c = editId ? contactsData.find(x => x._id === editId) : null;
  document.getElementById('contactFormModal')?.remove();

  const modal = document.createElement('div');
  modal.className = 'modal open';
  modal.id = 'contactFormModal';
  modal.innerHTML = `
    <div class="modal-card" style="max-width:520px">
      <div class="modal-head">
        <h3><i data-feather="${c ? 'edit-2' : 'user-plus'}"></i> ${c ? 'Редактировать контакт' : 'Новый контакт'}</h3>
        <button class="icon-btn" onclick="document.getElementById('contactFormModal').remove()"><i data-feather="x"></i></button>
      </div>
      <div class="modal-body">
        <div class="form">
          <div class="row">
            <label>Имя *<input id="cfName" value="${escapeAttr(c?.name||'')}" placeholder="Иван Иванов"/></label>
            <label>Компания<input id="cfCompany" value="${escapeAttr(c?.company||'')}" placeholder="ТОО Romashka"/></label>
          </div>
          <label>Должность<input id="cfPosition" value="${escapeAttr(c?.position||'')}" placeholder="Директор"/></label>
          <div class="row">
            <label>Телефон<input id="cfPhone" type="tel" value="${escapeAttr(c?.phone||'')}" placeholder="+7 777 000 00 00"/></label>
            <label>Телефон 2<input id="cfPhone2" type="tel" value="${escapeAttr(c?.phone2||'')}" placeholder="+7 777 000 00 00"/></label>
          </div>
          <div class="row">
            <label>Email<input id="cfEmail" type="email" value="${escapeAttr(c?.email||'')}" placeholder="ivan@example.kz"/></label>
            <label>WhatsApp<input id="cfWhatsapp" type="tel" value="${escapeAttr(c?.whatsapp||'')}" placeholder="+7 777 000 00 00"/></label>
          </div>
          <label>Telegram<input id="cfTelegram" value="${escapeAttr(c?.telegram||'')}" placeholder="@username"/></label>
          <label>Заметки<textarea id="cfNotes" rows="3" placeholder="Любая информация о контакте...">${escapeAttr(c?.notes||'')}</textarea></label>
          <label class="checkbox">
            <input type="checkbox" id="cfFavorite" ${c?.favorite ? 'checked' : ''}/> ⭐ Добавить в избранные
          </label>
        </div>
      </div>
      <div class="modal-foot">
        <button class="btn btn-ghost" onclick="document.getElementById('contactFormModal').remove()">Отмена</button>
        <button class="btn btn-primary" onclick="saveContact('${editId||''}')">
          <i data-feather="${c ? 'save' : 'user-plus'}"></i> ${c ? 'Сохранить' : 'Добавить'}
        </button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
  feather.replace();
}

async function saveContact(editId) {
  const name = document.getElementById('cfName')?.value?.trim();
  if (!name) { toast('Введите имя контакта', '', 'warning'); return; }

  const data = {
    name,
    company:  document.getElementById('cfCompany')?.value?.trim()  || '',
    position: document.getElementById('cfPosition')?.value?.trim() || '',
    phone:    document.getElementById('cfPhone')?.value?.trim()    || '',
    phone2:   document.getElementById('cfPhone2')?.value?.trim()   || '',
    email:    document.getElementById('cfEmail')?.value?.trim()    || '',
    telegram: document.getElementById('cfTelegram')?.value?.trim() || '',
    whatsapp: document.getElementById('cfWhatsapp')?.value?.trim() || '',
    notes:    document.getElementById('cfNotes')?.value?.trim()    || '',
    favorite: document.getElementById('cfFavorite')?.checked || false
  };

  const btn = document.querySelector('#contactFormModal .btn-primary');
  if (btn) { btn.disabled = true; btn.innerHTML = '<i data-feather="loader"></i>'; feather.replace(); }

  try {
    if (editId) {
      await api.updateContact(editId, data);
      toast('Контакт обновлён', name, 'success');
    } else {
      await api.createContact(data);
      toast('Контакт добавлен', name, 'success');
    }
    document.getElementById('contactFormModal')?.remove();
    document.getElementById('contactDetailModal')?.remove();
    loadPersonalContacts(document.getElementById('contactSearchInp')?.value || '');
  } catch(e) {
    toast('Ошибка', e.message, 'warning');
    if (btn) { btn.disabled = false; btn.innerHTML = '<i data-feather="save"></i> Сохранить'; feather.replace(); }
  }
}

async function toggleFavorite(id) {
  try {
    await api.toggleContactFavorite(id);
    loadPersonalContacts(document.getElementById('contactSearchInp')?.value || '');
  } catch(e) { toast('Ошибка', e.message, 'warning'); }
}

async function deleteContact(id) {
  if (!confirm('Удалить контакт?')) return;
  try {
    await api.deleteContact(id);
    toast('Контакт удалён', '', 'success');
    document.getElementById('contactDetailModal')?.remove();
    loadPersonalContacts('');
  } catch(e) { toast('Ошибка', e.message, 'warning'); }
}
