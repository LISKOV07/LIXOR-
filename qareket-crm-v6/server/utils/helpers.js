const { format } = require('date-fns');
const { ru } = require('date-fns/locale');

const generateLeadId = () => {
  const now = new Date();
  const year = now.getFullYear();
  const random = Math.floor(1000 + Math.random() * 9000);
  return `${year}-${random}`;
};

const generateProposalId = () => {
  const now = new Date();
  const year = now.getFullYear();
  const random = Math.floor(100 + Math.random() * 900);
  return `КП-${year}-${random}`;
};

const formatDate = (date) => {
  return format(new Date(date), 'dd.MM.yyyy HH:mm', { locale: ru });
};

const formatCurrency = (amount) => {
  return new Intl.NumberFormat('ru-RU').format(amount) + ' ₸';
};

const sanitizeEmail = (email) => {
  return email.toLowerCase().trim();
};

const extractClientFromEmail = (from, body) => {
  // Простая эвристика для извлечения названия компании
  const patterns = [
    /ТОО\s+"([^"]+)"/i,
    /АО\s+"([^"]+)"/i,
    /ИП\s+"([^"]+)"/i,
    /ООО\s+"([^"]+)"/i,
  ];

  for (const pattern of patterns) {
    const match = body.match(pattern) || from.match(pattern);
    if (match) return 'ТОО "' + match[1] + '"';
  }

  // Если не нашли компанию — берём домен email
  const domain = from.split('@')[1];
  if (domain) {
    const company = domain.split('.')[0];
    return company.charAt(0).toUpperCase() + company.slice(1);
  }

  return from;
};

module.exports = {
  generateLeadId,
  generateProposalId,
  formatDate,
  formatCurrency,
  sanitizeEmail,
  extractClientFromEmail,
};
