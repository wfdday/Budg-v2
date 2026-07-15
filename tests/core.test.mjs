import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

function evaluateSection(startMarker, endMarker, expose) {
  const start = html.indexOf(startMarker);
  const end = html.indexOf(endMarker, start);
  assert.ok(start >= 0 && end > start, `Не найден раздел ${startMarker}`);
  const context = vm.createContext({Date, Math, JSON, Set, Number, String, Object, Array, Boolean, RegExp});
  vm.runInContext(`${html.slice(start, end)}\nglobalThis.__value = ${expose};`, context);
  return context.__value;
}

const migrate = evaluateSection(
  'const SLOT_COLORS',
  '/* ================= форматирование',
  'migrate'
);

const migratedV2 = migrate({
  version: 2,
  settings: {theme: 'dark'},
  categories: ['Продукты', 'Другое'],
  credits: [{id:'c1', name:'Кредит', balance:100000, payment:10000}],
  months: {
    '2026-07': {
      transactions: [
        {id:'i1', type:'income', name:'Зарплата', amount:100000, date:'2026-07-05'},
        {id:'e1', type:'expense', name:'Еда', amount:5000, category:'Продукты', date:'2026-08-31', planned:false},
        {id:'e2', type:'expense', name:'План', amount:-100, category:'Другое', date:'not-a-date', planned:true}
      ]
    }
  }
});

assert.equal(migratedV2.version, 4);
assert.equal(migratedV2.credits[0].principal, 100000);
assert.equal(migratedV2.months['2026-07'].incomes[0].amount, 100000);
assert.equal(migratedV2.months['2026-07'].incomes[0].date, '2026-07-05');
assert.ok(migratedV2.categories.every(category => typeof category.name === 'string'));
const product = migratedV2.categories.find(category => category.name === 'Продукты');
assert.equal(migratedV2.months['2026-07'].plans[product.id].a, 5000);
assert.equal(migratedV2.months['2026-07'].plans[product.id].aPaid, true);
assert.equal(migratedV2.months['2026-07'].plans[product.id].aDate, '2026-07-01');

const migrateInvalid = migrate({categories:[42, null], months:{}});
assert.ok(migrateInvalid.categories.length >= 8);

const creditCalc = evaluateSection(
  'function creditCalc',
  '/* ================= рендеринг',
  'creditCalc'
);
const credit = creditCalc({principal:100000, rate:12, payment:10000, day:15});
assert.equal(credit.n, 11);
assert.ok(credit.over > 5800 && credit.over < 6000);
assert.equal(creditCalc({principal:100000, rate:12, payment:500, day:15}).never, true);

const worker = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
assert.match(worker, /key\.startsWith\(CACHE_PREFIX\)/);
assert.match(worker, /url\.origin !== self\.location\.origin/);

const inlineScripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)]
  .map(match => match[1])
  .join('\n');
assert.doesNotThrow(() => new Function(inlineScripts));

console.log('core.test.mjs: OK');
