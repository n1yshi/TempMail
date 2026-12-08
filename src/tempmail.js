const DEFAULT_BASE_URL = 'https://tempmail.digital';
const DEFAULT_LANG = 'en';

function decodeHtmlEntities(value) {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function parseSetCookie(setCookieHeader) {
  if (!setCookieHeader) return null;
  return setCookieHeader.split(';', 1)[0];
}

function mergeCookies(existing, setCookieHeaders) {
  const jar = new Map();
  for (const part of (existing || '').split(';')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const idx = trimmed.indexOf('=');
    if (idx <= 0) continue;
    jar.set(trimmed.slice(0, idx), trimmed.slice(idx + 1));
  }
  for (const header of setCookieHeaders || []) {
    const nv = parseSetCookie(header);
    if (!nv) continue;
    const idx = nv.indexOf('=');
    if (idx <= 0) continue;
    jar.set(nv.slice(0, idx), nv.slice(idx + 1));
  }
  return Array.from(jar.entries()).map(([k, v]) => `${k}=${v}`).join('; ');
}

function getSetCookieHeaders(headers) {
  if (typeof headers.getSetCookie === 'function') return headers.getSetCookie();
  const single = headers.get('set-cookie');
  return single ? [single] : [];
}

function extractInputValue(html, id) {
  const re = new RegExp(`<input[^>]*id=["']${id}["'][^>]*value=["']([^"']*)["'][^>]*>`, 'i');
  const m = html.match(re);
  return m ? m[1] : null;
}

function extractComponent(html, componentName) {
  const tagRe = new RegExp(`<([a-z0-9-]+)([^>]*data-live-name-value=["']${componentName}["'][^>]*)>`, 'i');
  const tagMatch = html.match(tagRe);
  if (!tagMatch) return null;
  const attrs = tagMatch[2];

  const attr = (name) => {
    const m = attrs.match(new RegExp(`${name}=["']([^"']*)["']`, 'i'));
    return m ? decodeHtmlEntities(m[1]) : null;
  };

  const propsRaw = attr('data-live-props-value');
  let props = null;
  if (propsRaw) {
    try {
      props = JSON.parse(propsRaw);
    } catch {
      props = null;
    }
  }

  return {
    name: componentName,
    id: attr('id'),
    url: attr('data-live-url-value'),
    props,
    checksum: props?.['@checksum'] ?? null,
  };
}

function stripTags(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseInboxMessagesFromHtml(html) {
  const messages = [];
  const rowRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let rowMatch;

  while ((rowMatch = rowRe.exec(html))) {
    const row = rowMatch[1];
    if (/<th\b/i.test(row)) continue;

    const text = stripTags(row);
    if (!text) continue;
    if (/waiting for incoming|wird geladen|loading/i.test(text)) continue;

    const cells = Array.from(row.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)).map((m) => stripTags(m[1]));
    if (cells.length === 0) continue;

    const idMatch = row.match(/data-live-id=["']([^"']+)["']/i)
      || row.match(/data-message-id=["']([^"']+)["']/i)
      || row.match(/messageId["']?\s*[:=]\s*["']?([a-z0-9-]+)/i);

    messages.push({
      id: idMatch ? idMatch[1] : null,
      cells,
      text,
    });
  }

  if (messages.length === 0) {
    const itemRe = /<(?:li|article|div)[^>]*class=["'][^"']*(?:message|inbox|mail)[^"']*["'][^>]*>([\s\S]*?)<\/(?:li|article|div)>/gi;
    let m;
    while ((m = itemRe.exec(html))) {
      const text = stripTags(m[1]);
      if (!text || /waiting for incoming|wird geladen|loading/i.test(text)) continue;
      messages.push({ id: null, cells: [text], text });
    }
  }

  return messages;
}

function normalizeBaseUrl(baseUrl) {
  return (baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, '');
}

function normalizeLang(lang) {
  const l = (lang || DEFAULT_LANG).toLowerCase();
  return ['en', 'de', 'es', 'ru'].includes(l) ? l : DEFAULT_LANG;
}

export class TempMailClient {
  constructor(options = {}) {
    this.baseUrl = normalizeBaseUrl(options.baseUrl);
    this.lang = normalizeLang(options.lang);
    this.cookie = options.cookie || '';
    this.email = options.email || null;
    this._emailComponent = options.emailComponent || null;
    this._listComponent = options.listComponent || null;
    this._userAgent = options.userAgent || 'tempmail-digital-api/1.0 (+node)';
  }

  get address() {
    return this.email;
  }

  async _fetch(path, init = {}) {
    const url = path.startsWith('http') ? path : `${this.baseUrl}${path}`;
    const headers = {
      'user-agent': this._userAgent,
      ...(init.headers || {}),
    };
    if (this.cookie) headers.cookie = this.cookie;

    const res = await fetch(url, { ...init, headers, redirect: 'manual' });
    const setCookies = getSetCookieHeaders(res.headers);
    if (setCookies.length) this.cookie = mergeCookies(this.cookie, setCookies);

    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const location = res.headers.get('location');
      if (location) {
        const next = new URL(location, url).toString();
        const method = res.status === 303 ? 'GET' : (init.method || 'GET');
        const nextInit = { ...init, method };
        if (method === 'GET') {
          delete nextInit.body;
        }
        return this._fetch(next, nextInit);
      }
    }

    return res;
  }

  async init() {
    const res = await this._fetch(`/${this.lang}/`, {
      headers: { accept: 'text/html' },
    });
    if (!res.ok) {
      throw new Error(`Failed to load tempmail.digital (${res.status})`);
    }
    const html = await res.text();

    this.email = extractInputValue(html, 'email-display-input') || this.email;
    this._emailComponent = extractComponent(html, 'EmailAddressComponent') || this._emailComponent;
    this._listComponent = extractComponent(html, 'EmailList') || this._listComponent;

    if (!this.email) {
      throw new Error('Could not extract temporary email address from page.');
    }
    if (!this._listComponent?.props || !this._listComponent?.url) {
      throw new Error('Could not extract inbox component state from page.');
    }

    return this;
  }

  async getAddress() {
    if (!this.email) await this.init();
    return this.email;
  }

  async callComponentAction(component, action = null, args = {}) {
    if (!component?.url || !component?.props) {
      throw new Error('Component state is missing (url/props). Call init() first.');
    }

    const url = action ? `${component.url}/${encodeURIComponent(action)}` : component.url;
    const body = new FormData();
    body.set('data', JSON.stringify({
      props: component.props,
      updated: {},
      ...(action ? { args } : {}),
    }));

    const res = await this._fetch(url, {
      method: 'POST',
      headers: {
        accept: 'application/vnd.live-component+html',
      },
      body,
    });

    const text = await res.text();
    if (!res.ok) {
      const snippet = stripTags(text).slice(0, 200);
      throw new Error(`Live component request failed (${res.status}): ${snippet}`);
    }

    return text;
  }

  _updateComponentFromHtml(componentName, html) {
    const updated = extractComponent(html, componentName);
    if (updated?.props) {
      if (componentName === 'EmailAddressComponent') this._emailComponent = updated;
      if (componentName === 'EmailList') this._listComponent = updated;
    }
    const email = extractInputValue(html, 'email-display-input');
    if (email) this.email = email;
    return updated;
  }

  async checkInbox(state = {}) {
    const knownCount = Number.isFinite(state.knownCount) ? state.knownCount : 0;
    const knownLatestAt = state.knownLatestAt ?? '';
    const params = new URLSearchParams({ known_count: String(knownCount) });
    if (knownLatestAt) params.set('known_latest_at', String(knownLatestAt));

    const res = await this._fetch(`/inbox/has-new?${params.toString()}`, {
      headers: { accept: 'application/json' },
    });
    if (!res.ok) {
      throw new Error(`Failed to check inbox (${res.status})`);
    }
    return res.json();
  }

  async getInbox() {
    if (!this._listComponent) await this.init();
    const html = await this.callComponentAction(this._listComponent, null);
    this._updateComponentFromHtml('EmailList', html);
    const messages = parseInboxMessagesFromHtml(html);
    return {
      address: this.email,
      messages,
      rawHtml: html,
    };
  }

  async rotateAddress() {
    if (!this._emailComponent) await this.init();
    const html = await this.callComponentAction(this._emailComponent, 'delete');
    this._updateComponentFromHtml('EmailAddressComponent', html);
    await this.init();
    return this.email;
  }

  async waitForMessage(options = {}) {
    const intervalMs = options.intervalMs ?? 5000;
    const timeoutMs = options.timeoutMs ?? 120000;
    const started = Date.now();
    let state = { knownCount: 0, knownLatestAt: '' };

    while (true) {
      if (options.signal?.aborted) {
        throw new Error('waitForMessage aborted');
      }

      const status = await this.checkInbox(state);
      state = {
        knownCount: status.count ?? 0,
        knownLatestAt: status.latest_at ?? '',
      };

      if (status.has_new || (status.count ?? 0) > 0) {
        const inbox = await this.getInbox();
        if (inbox.messages.length > 0 || (status.count ?? 0) > 0) {
          return { status, inbox };
        }
      }

      if (Date.now() - started > timeoutMs) {
        throw new Error(`Timed out waiting for message after ${timeoutMs}ms`);
      }

      await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }
  }
}

export async function createTempMail(options = {}) {
  const client = new TempMailClient(options);
  await client.init();
  return client;
}

export default TempMailClient;
