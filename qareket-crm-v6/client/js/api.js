const API_BASE = window.location.origin + '/api';

class ApiClient {
  constructor() {
    this.token = localStorage.getItem('qareket_token');
  }

  setToken(token) {
    this.token = token;
    localStorage.setItem('qareket_token', token);
  }

  clearToken() {
    this.token = null;
    localStorage.removeItem('qareket_token');
  }

  async request(endpoint, options = {}) {
    const url = `${API_BASE}${endpoint}`;
    const config = {
      headers: {
        'Content-Type': 'application/json',
        ...(this.token && { 'Authorization': `Bearer ${this.token}` })
      },
      ...options
    };

    if (config.body && typeof config.body === 'object') {
      config.body = JSON.stringify(config.body);
    }

    try {
      const response = await fetch(url, config);
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || `HTTP ${response.status}`);
      }

      return data;
    } catch (err) {
      if (err.message.includes('401') || err.message.includes('Недействительный токен')) {
        this.clearToken();
        window.location.reload();
      }
      throw err;
    }
  }

  // Auth
  login(email, password) { return this.request('/auth/login', { method: 'POST', body: { email, password } }); }
  // register удалён — создание пользователей через POST /api/users (только admin)
  me() { return this.request('/auth/me'); }

  // Leads
  getLeads(params = '') {
    if (typeof params === 'object') {
      const qs = Object.entries(params).filter(([,v]) => v !== undefined).map(([k,v]) => `${k}=${encodeURIComponent(v)}`).join('&');
      return this.request(`/leads${qs ? '?' + qs : ''}`);
    }
    return this.request(`/leads${params}`);
  }
  getLead(id) { return this.request(`/leads/${id}`); }
  createLead(data) { return this.request('/leads', { method: 'POST', body: data }); }
  updateLead(id, data) { return this.request(`/leads/${id}`, { method: 'PUT', body: data }); }
  assignLead(id, assigneeId) { return this.request(`/leads/${id}/assign`, { method: 'POST', body: { assigneeId } }); }
  deleteLead(id) { return this.request(`/leads/${id}`, { method: 'DELETE' }); }
  archiveLead(id) { return this.request(`/leads/${id}/archive`, { method: 'POST' }); }
  attachEmailToLead(leadId, emailId) { return this.request(`/leads/${leadId}/attach-email`, { method: 'POST', body: { emailId } }); }
  addLeadComment(id, text) { return this.request(`/leads/${id}/comment`, { method: 'POST', body: { text } }); }
  addTaskComment(id, text) { return this.request(`/tasks/${id}/comment`, { method: 'POST', body: { text } }); }
  getTask(id) { return this.request(`/tasks/${id}`); }
  getDashboardStats() { return this.request('/leads/dashboard/stats'); }

  // Clients
  getClients(params = '') { return this.request(`/clients${params}`); }
  getClient(id) { return this.request(`/clients/${id}`); }
  createClient(data) { return this.request('/clients', { method: 'POST', body: data }); }

  // Proposals
  getProposals(params = '') { return this.request(`/proposals${params}`); }
  createProposal(data) { return this.request('/proposals', { method: 'POST', body: data }); }
  sendProposal(id) { return this.request(`/proposals/${id}/send`, { method: 'POST' }); }
  acceptProposal(id) { return this.request(`/proposals/${id}/accept`, { method: 'POST' }); }
  generatePDF(id) { return this.request(`/proposals/${id}/pdf`); }

  // Products
  getProducts(params = '') { return this.request(`/products${params}`); }
  syncWooCommerce() { return this.request('/products/sync-woocommerce', { method: 'POST' }); }

  // Emails
  getEmails(params = '') { return this.request(`/emails${params}`); }
  getEmail(id) { return this.request(`/emails/${id}`); }
  createLeadFromEmail(id) { return this.request(`/emails/${id}/create-lead`, { method: 'POST' }); }
  fetchImap() { return this.request('/emails/fetch-imap', { method: 'POST' }); }
  sendEmail(data) { return this.request('/emails/send', { method: 'POST', body: data }); }
  async sendEmailWithAttachments(formData) {
    const url = `${API_BASE}/emails/send`;
    const response = await fetch(url, {
      method: 'POST',
      headers: { ...(this.token && { 'Authorization': `Bearer ${this.token}` }) },
      body: formData  // не ставим Content-Type — браузер сам поставит multipart/form-data
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || `HTTP ${response.status}`);
    return data;
  }

  // Tasks
  getTasks(params = '') {
    if (typeof params === 'object') {
      const qs = Object.entries(params).filter(([,v]) => v !== undefined).map(([k,v]) => `${k}=${encodeURIComponent(v)}`).join('&');
      return this.request(`/tasks${qs ? '?' + qs : ''}`);
    }
    return this.request(`/tasks${params}`);
  }
  createTask(data) { return this.request('/tasks', { method: 'POST', body: data }); }
  updateTask(id, data) { return this.request(`/tasks/${id}`, { method: 'PUT', body: data }); }
  deleteTask(id) { return this.request(`/tasks/${id}`, { method: 'DELETE' }); }

  // Activities
  getActivities(limit = 50) { return this.request(`/activities?limit=${limit}`); }
  getDashboardActivities() { return this.request('/activities/dashboard'); }

  // Settings — IMAP
  getImapConfigs() { return this.request('/settings/imap'); }
  createImapConfig(data) { return this.request('/settings/imap', { method: 'POST', body: data }); }
  updateImapConfig(id, data) { return this.request(`/settings/imap/${id}`, { method: 'PUT', body: data }); }
  deleteImapConfig(id) { return this.request(`/settings/imap/${id}`, { method: 'DELETE' }); }
  testImapConnection(id) { return this.request(`/settings/imap/${id}/test`, { method: 'POST' }); }
  syncImapConfig(id) { return this.request(`/settings/imap/${id}/sync`, { method: 'POST' }); }

  // Proposals
  getProposals(params = '') { return this.request(`/proposals${params}`); }
  getProposal(id) { return this.request(`/proposals/${id}`); }
  createProposal(data) { return this.request('/proposals', { method: 'POST', body: data }); }
  generateProposalPDF(id) { return this.request(`/proposals/${id}/pdf`); }
  generateProposalExcel(id) { return this.request(`/proposals/${id}/excel`); }
  sendProposalEmail(id, data) { return this.request(`/proposals/${id}/send-email`, { method: 'POST', body: data }); }
  deleteProposal(id) { return this.request(`/proposals/${id}`, { method: 'DELETE' }); }

  // Personal Contacts
  getContacts(params='') { return this.request(`/contacts${params}`); }
  createContact(data) { return this.request('/contacts', { method: 'POST', body: data }); }
  updateContact(id, data) { return this.request(`/contacts/${id}`, { method: 'PUT', body: data }); }
  deleteContact(id) { return this.request(`/contacts/${id}`, { method: 'DELETE' }); }
  toggleContactFavorite(id) { return this.request(`/contacts/${id}/favorite`, { method: 'POST' }); }

  // WooCommerce
  searchWcProducts(search, page = 1) { return this.request(`/wc/products?search=${encodeURIComponent(search)}&page=${page}&per_page=10`); }

  // Leads — linked emails
  linkEmailToLead(leadId, emailId) { return this.request(`/leads/${leadId}/link-email`, { method: 'POST', body: { emailId } }); }
  unlinkEmailFromLead(leadId, emailId) { return this.request(`/leads/${leadId}/link-email/${emailId}`, { method: 'DELETE' }); }

  // Profile
  updateProfile(data) { return this.request('/auth/me', { method: 'PUT', body: data }); }
  changePassword(currentPassword, newPassword) {
    return this.request('/auth/change-password', { method: 'POST', body: { currentPassword, newPassword } });
  }
  async uploadAvatar(file) {
    const url = `${this.baseUrl || (window.location.origin + '/api')}/auth/avatar`;
    const fd = new FormData();
    fd.append('avatar', file);
    const res = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${this.token}` }, body: fd });
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || 'Ошибка загрузки');
    return data;
  }

  // Chats
  getChats() { return this.request('/chats'); }
  createDirectChat(userId) { return this.request('/chats/direct', { method: 'POST', body: { userId } }); }
  createGroupChat(name, memberIds) { return this.request('/chats/group', { method: 'POST', body: { name, memberIds } }); }
  updateGroupChat(chatId, data) { return this.request(`/chats/${chatId}`, { method: 'PUT', body: data }); }
  getChatMessages(chatId, before) { return this.request(`/chats/${chatId}/messages${before ? '?before=' + before : ''}`); }
  deleteMessage(chatId, msgId) { return this.request(`/chats/${chatId}/messages/${msgId}`, { method: 'DELETE' }); }

  async sendMessage(chatId, text, files, replyTo) {
    const url = `${this.baseUrl || (window.location.origin + '/api')}/chats/${chatId}/messages`;
    const fd = new FormData();
    if (text) fd.append('text', text);
    if (replyTo) fd.append('replyTo', replyTo);
    if (files) for (const f of files) fd.append('files', f);
    const res = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${this.token}` }, body: fd });
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || 'Ошибка отправки');
    return data;
  }

  // Users management
  getUsers() { return this.request('/users'); }
  getAllUsers() { return this.request('/users/all'); }
  createUser(data) { return this.request('/users', { method: 'POST', body: data }); }
  updateUser(id, data) { return this.request(`/users/${id}`, { method: 'PUT', body: data }); }
  deactivateUser(id) { return this.request(`/users/${id}`, { method: 'DELETE' }); }
  activateUser(id, isActive) { return this.request(`/users/${id}/activate`, { method: 'PATCH', body: { isActive } }); }
  deleteUserPermanently(id) { return this.request(`/users/${id}`, { method: 'DELETE' }); }
  updateClient(id, data) { return this.request(`/clients/${id}`, { method: 'PUT', body: data }); }
  deleteClient(id) { return this.request(`/clients/${id}`, { method: 'DELETE' }); }
  getReportsUsers(params = '') { return this.request(`/reports/users${params}`); }
  getReportsLeads(params = '') { return this.request(`/reports/leads${params}`); }
  getReportsSummary() { return this.request('/reports/summary'); }
  getReportsProposals(params='') { return this.request(`/reports/proposals${params}`); }
  generateReportPDF(params='') { return this.request(`/reports/proposals/pdf${params}`); }
}

const api = new ApiClient();
