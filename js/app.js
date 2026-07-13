(() => {
  'use strict';

  const S = window.BudgStorage;
  const $ = id => document.getElementById(id);
  const money = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', maximumFractionDigits: 0 });
  const monthFmt = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric' });
  const dateFmt = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' });

  let state = S.load();
  let cursor = new Date();
  cursor.setDate(1);
  let toastTimer;

  const icons = {
    'Продукты':'🛒','Дом':'🏠','Транспорт':'🚕','Здоровье':'❤️',
    'Развлечения':'🎬','Подписки':'📱','Кредиты':'🏦','Другое':'•','Доход':'↗'
  };

  function monthKey(date = cursor) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
  }

  function currentMonth() {
    return S.ensureMonth(state, monthKey());
  }

  function persist(message = '') {
    state = S.save(state);
    $('saveStatus').textContent = `Сохранено ${new Date().toLocaleTimeString('ru-RU', {hour:'2-digit',minute:'2-digit'})}`;
    if (message) toast(message);
  }

  function toast(message) {
    const el = $('toast');
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2300);
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[ch]));
  }

  function plural(n, one, few, many) {
    const mod10 = n % 10, mod100 = n % 100;
    if (mod10 === 1 && mod100 !== 11) return one;
    if (mod10 >= 2 && mod10 <= 4 && !(mod100 >= 12 && mod100 <= 14)) return few;
    return many;
  }

  function render() {
    document.documentElement.dataset.theme = state.settings.theme || 'dark';
    $('monthLabel').textContent = monthFmt.format(cursor);
    $('transactionDate').value = `${monthKey()}-${String(Math.min(new Date().getDate(), 28)).padStart(2,'0')}`;
    renderCategoryOptions();
    renderSummary();
    renderTransactions();
    renderChart();
    renderCredits();
    renderCategoryManager();
  }

  function renderCategoryOptions() {
    const type = document.querySelector('input[name="transactionType"]:checked').value;
    const options = type === 'income' ? ['Доход'] : state.categories;
    const old = $('transactionCategory').value;
    $('transactionCategory').innerHTML = options.map(c => `<option>${escapeHtml(c)}</option>`).join('');
    if (options.includes(old)) $('transactionCategory').value = old;
  }

  function totals() {
    const tx = currentMonth().transactions;
    const incomes = tx.filter(t => t.type === 'income' && !t.planned);
    const expenses = tx.filter(t => t.type === 'expense' && !t.planned);
    const planned = tx.filter(t => t.type === 'expense' && t.planned);
    return {
      tx, incomes, expenses, planned,
      income: incomes.reduce((a,t) => a + t.amount, 0),
      expense: expenses.reduce((a,t) => a + t.amount, 0),
      plannedTotal: planned.reduce((a,t) => a + t.amount, 0)
    };
  }

  function renderSummary() {
    const t = totals();
    $('incomeTotal').textContent = money.format(t.income);
    $('expenseTotal').textContent = money.format(t.expense);
    $('balanceTotal').textContent = money.format(t.income - t.expense);
    $('plannedTotal').textContent = money.format(t.plannedTotal);
    $('incomeCount').textContent = `${t.incomes.length} ${plural(t.incomes.length,'операция','операции','операций')}`;
    $('expenseCount').textContent = `${t.expenses.length} ${plural(t.expenses.length,'операция','операции','операций')}`;
    $('plannedCount').textContent = `${t.planned.length} ${plural(t.planned.length,'платёж','платежа','платежей')}`;
  }

  function renderTransactions() {
    const filter = $('transactionFilter').value;
    let tx = [...currentMonth().transactions].sort((a,b) => String(b.date).localeCompare(String(a.date)));
    if (filter === 'income' || filter === 'expense') tx = tx.filter(t => t.type === filter && !t.planned);
    if (filter === 'planned') tx = tx.filter(t => t.planned);

    if (!tx.length) {
      $('transactionList').innerHTML = '<div class="empty">В этом месяце пока нет подходящих операций.</div>';
      return;
    }

    $('transactionList').innerHTML = tx.map(t => `
      <div class="list-item">
        <div class="item-main">
          <div class="item-icon">${icons[t.category] || '•'}</div>
          <div>
            <div class="item-title">${escapeHtml(t.name)}</div>
            <div class="item-meta">${escapeHtml(t.category)} · ${dateFmt.format(new Date(`${t.date}T12:00:00`))}${t.planned ? ' · запланировано' : ''}</div>
          </div>
        </div>
        <div class="item-side">
          <div class="item-amount ${t.type}">${t.type === 'income' ? '+' : '−'}${money.format(t.amount)}</div>
          <div class="item-actions">
            ${t.planned ? `<button class="tiny-button" data-action="pay" data-id="${t.id}">Оплатить</button>` : ''}
            <button class="tiny-button" data-action="delete" data-id="${t.id}">Удалить</button>
          </div>
        </div>
      </div>`).join('');
  }

  function renderChart() {
    const expenses = totals().expenses;
    const grouped = expenses.reduce((acc,t) => {
      acc[t.category] = (acc[t.category] || 0) + t.amount;
      return acc;
    }, {});
    const rows = Object.entries(grouped).sort((a,b) => b[1]-a[1]);
    const max = rows[0]?.[1] || 1;
    $('categoryChart').innerHTML = rows.length ? rows.map(([name,value]) => `
      <div class="bar-row">
        <div class="bar-label">${escapeHtml(name)}</div>
        <div class="bar-track"><div class="bar-fill" style="width:${Math.max(4,value/max*100)}%"></div></div>
        <div class="bar-value">${money.format(value)}</div>
      </div>`).join('') : '<div class="empty">Диаграмма появится после первого оплаченного расхода.</div>';
  }

  function renderCredits() {
    if (!state.credits.length) {
      $('creditList').innerHTML = '<div class="empty">Кредиты не добавлены.</div>';
      return;
    }
    $('creditList').innerHTML = state.credits.map(c => {
      const months = c.payment > 0 ? Math.ceil(c.balance / c.payment) : 0;
      return `<div class="list-item">
        <div class="item-main">
          <div class="item-icon">🏦</div>
          <div><div class="item-title">${escapeHtml(c.name)}</div>
          <div class="item-meta">Платёж ${money.format(c.payment)} · примерно ${months} мес.</div></div>
        </div>
        <div class="item-side">
          <div class="item-amount expense">${money.format(c.balance)}</div>
          <button class="tiny-button" data-credit-delete="${c.id}">Удалить</button>
        </div>
      </div>`;
    }).join('');
  }

  function renderCategoryManager() {
    $('categoryManager').innerHTML = state.categories.map(name => `
      <span class="chip">${escapeHtml(name)}
        <button type="button" title="Удалить категорию" data-category-delete="${escapeHtml(name)}">×</button>
      </span>`).join('');
  }

  $('transactionForm').addEventListener('submit', e => {
    e.preventDefault();
    const type = document.querySelector('input[name="transactionType"]:checked').value;
    const amount = Number($('transactionAmount').value);
    const name = $('transactionName').value.trim();
    if (!name || !Number.isFinite(amount) || amount <= 0) return;

    currentMonth().transactions.push({
      id: S.uid('tx'), type, name, amount,
      category: $('transactionCategory').value,
      date: $('transactionDate').value,
      planned: type === 'expense' && $('transactionPlanned').checked,
      paid: !$('transactionPlanned').checked
    });
    $('transactionName').value = '';
    $('transactionAmount').value = '';
    $('transactionPlanned').checked = false;
    persist('Операция добавлена');
    render();
  });

  document.querySelectorAll('input[name="transactionType"]').forEach(el => el.addEventListener('change', () => {
    $('transactionPlanned').disabled = el.value === 'income' && el.checked;
    if ($('transactionPlanned').disabled) $('transactionPlanned').checked = false;
    renderCategoryOptions();
  }));

  $('transactionFilter').addEventListener('change', renderTransactions);

  $('transactionList').addEventListener('click', e => {
    const btn = e.target.closest('button[data-id]');
    if (!btn) return;
    const tx = currentMonth().transactions;
    const item = tx.find(t => t.id === btn.dataset.id);
    if (!item) return;
    if (btn.dataset.action === 'pay') { item.planned = false; item.paid = true; persist('Платёж отмечен оплаченным'); }
    if (btn.dataset.action === 'delete') {
      currentMonth().transactions = tx.filter(t => t.id !== btn.dataset.id);
      persist('Операция удалена');
    }
    render();
  });

  $('creditForm').addEventListener('submit', e => {
    e.preventDefault();
    const name = $('creditName').value.trim();
    const balance = Number($('creditBalance').value);
    const payment = Number($('creditPayment').value);
    if (!name || balance < 0 || payment <= 0) return;
    state.credits.push({ id:S.uid('credit'), name, balance, payment });
    e.target.reset();
    persist('Кредит добавлен');
    renderCredits();
  });

  $('creditList').addEventListener('click', e => {
    const btn = e.target.closest('[data-credit-delete]');
    if (!btn) return;
    state.credits = state.credits.filter(c => c.id !== btn.dataset.creditDelete);
    persist('Кредит удалён');
    renderCredits();
  });

  $('categoryForm').addEventListener('submit', e => {
    e.preventDefault();
    const name = $('categoryName').value.trim();
    if (!name || state.categories.some(c => c.toLowerCase() === name.toLowerCase())) return toast('Такая категория уже есть');
    state.categories.push(name);
    $('categoryName').value = '';
    persist('Категория добавлена');
    renderCategoryOptions();
    renderCategoryManager();
  });

  $('categoryManager').addEventListener('click', e => {
    const btn = e.target.closest('[data-category-delete]');
    if (!btn) return;
    if (state.categories.length <= 1) return toast('Нужна хотя бы одна категория');
    const name = btn.dataset.categoryDelete;
    state.categories = state.categories.filter(c => c !== name);
    Object.values(state.months).forEach(m => m.transactions?.forEach(t => {
      if (t.category === name) t.category = 'Другое';
    }));
    if (!state.categories.includes('Другое')) state.categories.push('Другое');
    persist('Категория удалена');
    render();
  });

  $('prevMonth').addEventListener('click', () => { cursor.setMonth(cursor.getMonth()-1); render(); });
  $('nextMonth').addEventListener('click', () => { cursor.setMonth(cursor.getMonth()+1); render(); });
  $('monthLabel').addEventListener('click', () => { cursor = new Date(); cursor.setDate(1); render(); });

  $('themeToggle').addEventListener('click', () => {
    state.settings.theme = state.settings.theme === 'light' ? 'dark' : 'light';
    persist();
    render();
  });

  $('exportData').addEventListener('click', () => {
    const blob = new Blob([S.exportJson(state)], {type:'application/json'});
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `budg-v2-${monthKey()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast('Резервная копия сохранена');
  });

  $('importData').addEventListener('click', () => $('importFile').click());
  $('importFile').addEventListener('change', e => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        S.backupBeforeImport(state);
        const imported = JSON.parse(reader.result);
        state = S.migrate(imported);
        persist('Данные загружены');
        render();
      } catch {
        toast('Не удалось прочитать файл');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  });

  $('resetData').addEventListener('click', () => {
    if (!confirm('Удалить все доходы, расходы, кредиты и категории на этом устройстве?')) return;
    state = S.createDefaultState();
    persist('Данные очищены');
    render();
  });

  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(console.warn));
  }

  render();
  persist();
})();
