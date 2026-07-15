(() => {
  'use strict';

  const SETTINGS_KEY = 'budg-github-settings-v1';
  const DATA_FILE = 'budget.enc.json';
  const API_ROOT = 'https://api.github.com';
  const API_VERSION = '2022-11-28';
  const ENVELOPE_VERSION = 1;
  const PBKDF2_ITERATIONS = 310000;

  let active = null;
  let lastSha = null;
  let remoteKnown = false;

  function readSaved() {
    try {
      const value = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null');
      if (!value || typeof value !== 'object') return null;
      return {
        owner: String(value.owner || ''),
        repo: String(value.repo || ''),
        rememberToken: Boolean(value.rememberToken),
        token: value.rememberToken ? String(value.token || '') : ''
      };
    } catch {
      return null;
    }
  }

  function savedConfig() {
    const saved = readSaved();
    return {
      owner: saved?.owner || 'wfdday',
      repo: saved?.repo || 'Budg-data',
      rememberToken: Boolean(saved?.rememberToken),
      hasToken: Boolean(saved?.token)
    };
  }

  function writeSaved(config) {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify({
        owner: config.owner,
        repo: config.repo,
        rememberToken: config.rememberToken,
        ...(config.rememberToken ? {token: config.token} : {})
      }));
    } catch {
      // Синхронизация продолжит работать до закрытия страницы.
    }
  }

  function configured() {
    return Boolean(active?.owner && active?.repo && active?.token && active?.passphrase);
  }

  function session() {
    if (!configured()) return null;
    return {owner: active.owner, repo: active.repo, rememberToken: active.rememberToken};
  }

  function normalizePart(value, label) {
    const part = String(value || '').trim();
    if (!/^[A-Za-z0-9_.-]+$/.test(part)) throw new Error(`Некорректное поле «${label}»`);
    return part;
  }

  async function request(path, {method = 'GET', body, allow404 = false} = {}) {
    if (!active?.token) throw new Error('Сначала подключите приватный репозиторий GitHub');
    const response = await fetch(`${API_ROOT}${path}`, {
      method,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${active.token}`,
        'X-GitHub-Api-Version': API_VERSION,
        ...(body !== undefined ? {'Content-Type': 'application/json'} : {})
      },
      ...(body !== undefined ? {body: JSON.stringify(body)} : {})
    });

    const text = await response.text();
    let data = null;
    if (text) {
      try { data = JSON.parse(text); } catch { data = text; }
    }
    if (allow404 && response.status === 404) return null;
    if (!response.ok) {
      let message = data?.message || `GitHub API: ошибка ${response.status}`;
      if (response.status === 401) message = 'GitHub отклонил токен. Проверьте его и срок действия.';
      if (response.status === 403) message = 'Токену не хватает права Contents: Read and write для этого репозитория.';
      if (response.status === 404) message = 'Приватный репозиторий не найден или токен не имеет к нему доступа.';
      const error = new Error(message);
      error.status = response.status;
      throw error;
    }
    return data;
  }

  function bytesToBase64(bytes) {
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function base64ToBytes(value) {
    const binary = atob(String(value || '').replace(/\s/g, ''));
    return Uint8Array.from(binary, character => character.charCodeAt(0));
  }

  function textToBase64(value) {
    return bytesToBase64(new TextEncoder().encode(value));
  }

  function base64ToText(value) {
    return new TextDecoder().decode(base64ToBytes(value));
  }

  async function deriveKey(passphrase, salt, usages) {
    const material = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(passphrase),
      'PBKDF2',
      false,
      ['deriveKey']
    );
    return crypto.subtle.deriveKey(
      {name: 'PBKDF2', salt, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256'},
      material,
      {name: 'AES-GCM', length: 256},
      false,
      usages
    );
  }

  async function encryptPayload(payload) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveKey(active.passphrase, salt, ['encrypt']);
    const plaintext = new TextEncoder().encode(JSON.stringify(payload));
    const ciphertext = await crypto.subtle.encrypt({name: 'AES-GCM', iv}, key, plaintext);
    return {
      version: ENVELOPE_VERSION,
      cipher: 'AES-256-GCM',
      kdf: 'PBKDF2-SHA256',
      iterations: PBKDF2_ITERATIONS,
      salt: bytesToBase64(salt),
      iv: bytesToBase64(iv),
      ciphertext: bytesToBase64(new Uint8Array(ciphertext)),
      updatedAt: payload?.updatedAt || new Date().toISOString()
    };
  }

  async function decryptPayload(envelope) {
    if (!envelope || envelope.version !== ENVELOPE_VERSION || !envelope.ciphertext) {
      throw new Error('Файл облачной копии имеет неподдерживаемый формат');
    }
    try {
      const salt = base64ToBytes(envelope.salt);
      const iv = base64ToBytes(envelope.iv);
      const key = await deriveKey(active.passphrase, salt, ['decrypt']);
      const plaintext = await crypto.subtle.decrypt(
        {name: 'AES-GCM', iv},
        key,
        base64ToBytes(envelope.ciphertext)
      );
      return JSON.parse(new TextDecoder().decode(plaintext));
    } catch (error) {
      if (error instanceof SyntaxError) throw new Error('В облачной копии повреждены данные');
      throw new Error('Не удалось расшифровать копию. Проверьте пароль шифрования.');
    }
  }

  function repoPath(suffix = '') {
    return `/repos/${encodeURIComponent(active.owner)}/${encodeURIComponent(active.repo)}${suffix}`;
  }

  async function connect({owner, repo, token, passphrase, rememberToken = false}) {
    const saved = readSaved();
    const normalized = {
      owner: normalizePart(owner, 'владелец'),
      repo: normalizePart(repo, 'репозиторий'),
      token: String(token || saved?.token || '').trim(),
      passphrase: String(passphrase || ''),
      rememberToken: Boolean(rememberToken)
    };
    if (normalized.token.length < 20) throw new Error('Введите fine-grained token GitHub');
    if (normalized.passphrase.length < 10) throw new Error('Пароль шифрования должен содержать минимум 10 символов');

    const previous = active;
    active = normalized;
    try {
      const repository = await request(repoPath());
      if (!repository?.private) throw new Error('Для финансовых данных нужен приватный репозиторий GitHub');
      writeSaved(normalized);
      lastSha = null;
      remoteKnown = false;
      return session();
    } catch (error) {
      active = previous;
      throw error;
    }
  }

  function disconnect({forget = false} = {}) {
    active = null;
    lastSha = null;
    remoteKnown = false;
    if (forget) {
      try { localStorage.removeItem(SETTINGS_KEY); } catch {}
    }
  }

  async function getRemoteFile() {
    return request(repoPath(`/contents/${encodeURIComponent(DATA_FILE)}`), {allow404: true});
  }

  async function pull() {
    if (!configured()) throw new Error('Сначала подключите приватный репозиторий GitHub');
    const file = await getRemoteFile();
    remoteKnown = true;
    lastSha = file?.sha || null;
    if (!file) return null;
    if (file.type !== 'file' || !file.content) throw new Error('Облачная копия имеет неверный формат');
    const envelope = JSON.parse(base64ToText(file.content));
    const payload = await decryptPayload(envelope);
    return {payload, updated_at: envelope.updatedAt, revision: file.sha, sha: file.sha};
  }

  async function push(payload, {force = false} = {}) {
    if (!configured()) throw new Error('Сначала подключите приватный репозиторий GitHub');
    const current = await getRemoteFile();
    const currentSha = current?.sha || null;
    if (!force && remoteKnown && currentSha !== lastSha) {
      const error = new Error('Облачная копия изменилась на другом устройстве. Сначала нажмите «Синхронизировать».');
      error.code = 'GITHUB_CONFLICT';
      throw error;
    }
    if (!force && !remoteKnown && currentSha) {
      const error = new Error('В репозитории уже есть облачная копия. Сначала загрузите её или подтвердите принудительную отправку.');
      error.code = 'GITHUB_CONFLICT';
      throw error;
    }

    const envelope = await encryptPayload(payload);
    const body = {
      message: `Budg sync ${new Date().toISOString()}`,
      content: textToBase64(`${JSON.stringify(envelope, null, 2)}\n`),
      ...(currentSha ? {sha: currentSha} : {})
    };
    const result = await request(repoPath(`/contents/${encodeURIComponent(DATA_FILE)}`), {method: 'PUT', body});
    lastSha = result?.content?.sha || null;
    remoteKnown = true;
    return {updated_at: envelope.updatedAt, revision: lastSha, sha: lastSha};
  }

  window.BudgCloud = {
    configured,
    session,
    savedConfig,
    connect,
    disconnect,
    pull,
    push
  };
})();
