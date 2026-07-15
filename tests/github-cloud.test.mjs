import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import vm from 'node:vm';

function storageMock() {
  const values = new Map();
  return {
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, String(value)); },
    removeItem(key) { values.delete(key); }
  };
}

function mockResponse(status, data) {
  return {
    status,
    ok: status >= 200 && status < 300,
    async text() { return data == null ? '' : JSON.stringify(data); }
  };
}

let remote = null;
let commits = 0;
let authorization = '';
const fetchMock = async (url, options = {}) => {
  authorization = options.headers?.Authorization || authorization;
  const path = new URL(url).pathname;
  if (path === '/repos/wfdday/Budg-data' && (!options.method || options.method === 'GET')) {
    return mockResponse(200, {private: true, default_branch: 'main'});
  }
  if (path === '/repos/wfdday/Budg-data/contents/budget.enc.json' && (!options.method || options.method === 'GET')) {
    return remote ? mockResponse(200, {type: 'file', sha: remote.sha, content: remote.content}) : mockResponse(404, {message: 'Not Found'});
  }
  if (path === '/repos/wfdday/Budg-data/contents/budget.enc.json' && options.method === 'PUT') {
    const body = JSON.parse(options.body);
    commits += 1;
    remote = {sha: `sha-${commits}`, content: body.content, message: body.message};
    return mockResponse(200, {content: {sha: remote.sha}});
  }
  return mockResponse(500, {message: `Unexpected request: ${options.method || 'GET'} ${path}`});
};

const localStorage = storageMock();
const window = {};
const context = vm.createContext({
  window,
  localStorage,
  fetch: fetchMock,
  crypto: webcrypto,
  TextEncoder,
  TextDecoder,
  URL,
  Date,
  JSON,
  String,
  Boolean,
  Uint8Array,
  SyntaxError,
  Error,
  btoa(value) { return Buffer.from(value, 'binary').toString('base64'); },
  atob(value) { return Buffer.from(value, 'base64').toString('binary'); }
});

const source = readFileSync(new URL('../js/cloud.js', import.meta.url), 'utf8');
vm.runInContext(source, context);
const Cloud = window.BudgCloud;

await Cloud.connect({
  owner: 'wfdday',
  repo: 'Budg-data',
  token: 'test-token-with-minimum-length-123456',
  passphrase: 'надёжный пароль 123',
  rememberToken: true
});

assert.equal(Cloud.session().owner, 'wfdday');
assert.equal(authorization, 'Bearer test-token-with-minimum-length-123456');

const payload = {
  version: 4,
  updatedAt: '2026-07-15T10:00:00.000Z',
  categories: [{id: 'secret', name: 'Ипотека 55 000 ₽'}],
  months: {'2026-07': {plans: {secret: {a: 55000}}}}
};

await Cloud.push(payload);
assert.equal(commits, 1);
const encryptedFile = Buffer.from(remote.content, 'base64').toString('utf8');
assert.doesNotMatch(encryptedFile, /Ипотека|55000|"months"/);
const envelope = JSON.parse(encryptedFile);
assert.equal(envelope.cipher, 'AES-256-GCM');
assert.ok(envelope.ciphertext.length > 50);

const row = await Cloud.pull();
assert.equal(JSON.stringify(row.payload), JSON.stringify(payload));
assert.equal(row.sha, 'sha-1');

Cloud.disconnect();
await Cloud.connect({
  owner: 'wfdday',
  repo: 'Budg-data',
  token: '',
  passphrase: 'совсем другой пароль',
  rememberToken: true
});
await assert.rejects(() => Cloud.pull(), /Не удалось расшифровать/);

Cloud.disconnect({forget: true});
assert.equal(Cloud.savedConfig().hasToken, false);

console.log('github-cloud.test.mjs: OK');
