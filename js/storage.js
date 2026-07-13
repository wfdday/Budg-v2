(() => {
  'use strict';

  const STORAGE_KEY = 'moy-budget-data';
  const BACKUP_KEY = 'budg-v2-before-import';
  const VERSION = 2;

  const defaultCategories = ['Продукты','Дом','Транспорт','Здоровье','Развлечения','Подписки','Кредиты','Другое'];

  function uid(prefix = 'id') {
    return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }

  function createDefaultState() {
    return {
      version: VERSION,
      categories: [...defaultCategories],
      months: {},
      credits: [],
      settings: { theme: 'dark' },
      updatedAt: new Date().toISOString()
    };
  }

  function ensureMonth(state, key) {
    if (!state.months[key]) state.months[key] = { transactions: [] };
    if (!Array.isArray(state.months[key].transactions)) state.months[key].transactions = [];
    return state.months[key];
  }

  function migrate(raw) {
    const base = createDefaultState();
    if (!raw || typeof raw !== 'object') return base;

    const next = {
      ...base,
      ...raw,
      version: VERSION,
      categories: Array.isArray(raw.categories) && raw.categories.length ? raw.categories.filter(Boolean) : base.categories,
      months: {},
      credits: Array.isArray(raw.credits) ? raw.credits : [],
      settings: { ...base.settings, ...(raw.settings || {}) }
    };

    Object.entries(raw.months || {}).forEach(([key, month]) => {
      const converted = { transactions: [] };

      if (Array.isArray(month?.transactions)) {
        converted.transactions = month.transactions.map(t => ({
          id: t.id || uid('tx'),
          type: t.type === 'income' ? 'income' : 'expense',
          name: String(t.name || t.title || 'Операция'),
          amount: Number(t.amount) || 0,
          category: String(t.category || (t.type === 'income' ? 'Доход' : 'Другое')),
          date: t.date || `${key}-01`,
          planned: Boolean(t.planned),
          paid: t.paid !== false
        }));
      } else {
        // Мягкая миграция распространённых структур старого Budg.
        const incomes = month?.incomes || month?.income || [];
        if (Array.isArray(incomes)) {
          incomes.forEach(i => converted.transactions.push({
            id: i.id || uid('tx'), type: 'income',
            name: String(i.name || i.title || 'Доход'),
            amount: Number(i.amount || i.sum) || 0,
            category: 'Доход', date: i.date || `${key}-01`,
            planned: false, paid: true
          }));
        }
        const expenseGroups = [month?.expenses, month?.payments, month?.stageA, month?.stageB];
        expenseGroups.filter(Array.isArray).flat().forEach(e => converted.transactions.push({
          id: e.id || uid('tx'), type: 'expense',
          name: String(e.name || e.title || 'Расход'),
          amount: Number(e.amount || e.sum) || 0,
          category: String(e.category || e.cat || 'Другое'),
          date: e.date || `${key}-01`,
          planned: Boolean(e.planned || e.paid === false),
          paid: e.paid !== false
        }));
      }
      next.months[key] = converted;
    });

    next.credits = next.credits.map(c => ({
      id: c.id || uid('credit'),
      name: String(c.name || 'Кредит'),
      balance: Number(c.balance || c.remaining || 0),
      payment: Number(c.payment || c.monthlyPayment || 0)
    }));

    next.updatedAt = new Date().toISOString();
    return next;
  }

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? migrate(JSON.parse(raw)) : createDefaultState();
    } catch {
      return createDefaultState();
    }
  }

  function save(state) {
    const prepared = migrate(state);
    prepared.updatedAt = new Date().toISOString();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prepared));
    return prepared;
  }

  function exportJson(state) {
    return JSON.stringify(save(state), null, 2);
  }

  function backupBeforeImport(state) {
    localStorage.setItem(BACKUP_KEY, JSON.stringify(state));
  }

  window.BudgStorage = {
    STORAGE_KEY, VERSION, uid, createDefaultState, ensureMonth,
    migrate, load, save, exportJson, backupBeforeImport
  };
})();
