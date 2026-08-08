/**
 * Interpreting a decoded QR payload.
 *
 * A QR code is attacker-controlled input: anyone can print one and leave it on
 * a poster. Two rules follow, and everything in this module exists to enforce
 * them:
 *
 *   1. The payload is never handed to `innerHTML`, `eval`, or a navigation API
 *      without passing `resolveTarget()` first.
 *   2. Only an explicit allowlist of URL schemes is ever openable. `javascript:`,
 *      `data:`, `blob:`, `file:` and `chrome:` payloads are shown as plain text
 *      and nothing more.
 */

/** Schemes we are willing to hand to `chrome.tabs.create`. */
const OPENABLE_SCHEMES = new Set(['http:', 'https:', 'mailto:', 'tel:', 'sms:', 'geo:']);

/** Bare hostnames like `example.com/path` that people expect to just work. */
const BARE_HOST = /^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?([/?#]\S*)?$/i;

/**
 * @typedef {object} Payload
 * @property {'url' | 'email' | 'phone' | 'sms' | 'wifi' | 'geo' | 'contact' | 'otp' | 'text'} kind
 * @property {string} label      Human-readable type, for the result card's badge.
 * @property {string} text       The raw decoded string, verbatim.
 * @property {string} preview    What to show. May be redacted; never trust it to round-trip.
 * @property {string|null} url   A vetted, openable absolute URL, or null.
 * @property {string} [note]     Extra context worth surfacing (Wi-Fi security, OTP issuer…).
 */

/**
 * Parse a `KEY:value;KEY:value;;` structured payload (Wi-Fi, MeCard).
 *
 * @param {string} body
 * @returns {Record<string, string>}
 */
function parseFields(body) {
  /** @type {Record<string, string>} */
  const fields = {};
  // Split on unescaped semicolons; the format escapes literals with a backslash.
  const parts = body.split(/(?<!\\);/);
  for (const part of parts) {
    const at = part.indexOf(':');
    if (at < 1) continue;
    const key = part.slice(0, at).trim().toUpperCase();
    const value = part.slice(at + 1).replace(/\\(.)/g, '$1');
    if (key) fields[key] = value;
  }
  return fields;
}

/**
 * Vet a string for use as a navigation target.
 *
 * @param {string} candidate
 * @returns {string|null} an absolute URL safe to open, or null
 */
export function resolveTarget(candidate) {
  const trimmed = candidate.trim();
  if (!trimmed) return null;

  const attempts = [trimmed];
  // Only guess at a scheme for things that actually look like hostnames — never
  // for arbitrary text, which would turn "javascript:alert(1)" into a target.
  if (!/^[a-z][a-z0-9+.-]*:/i.test(trimmed) && BARE_HOST.test(trimmed)) {
    attempts.push(`https://${trimmed}`);
  }

  for (const attempt of attempts) {
    let url;
    try {
      url = new URL(attempt);
    } catch {
      continue;
    }
    if (!OPENABLE_SCHEMES.has(url.protocol)) return null;
    if ((url.protocol === 'http:' || url.protocol === 'https:') && !url.hostname) return null;
    return url.href;
  }
  return null;
}

/**
 * Classify a decoded payload so the UI can present it meaningfully.
 *
 * @param {string} raw
 * @returns {Payload}
 */
export function classify(raw) {
  const text = raw.trim();
  const lower = text.toLowerCase();

  /** @type {Payload} */
  const base = { kind: 'text', label: 'Text', text: raw, preview: raw, url: null };

  if (lower.startsWith('wifi:')) {
    const fields = parseFields(text.slice(5));
    const ssid = fields.S || 'Unknown network';
    const security = fields.T && fields.T !== 'nopass' ? fields.T.toUpperCase() : 'Open';
    return {
      ...base,
      kind: 'wifi',
      label: 'Wi-Fi network',
      preview: ssid,
      note: fields.P ? `${security} · password hidden, copy to reveal` : security,
    };
  }

  if (lower.startsWith('otpauth://')) {
    // The shared secret is in this string. Show who it is for, never the secret.
    let account = 'Authenticator account';
    let issuer = '';
    try {
      const url = new URL(text);
      account = decodeURIComponent(url.pathname.replace(/^\/+/, '')) || account;
      issuer = url.searchParams.get('issuer') || '';
    } catch {
      /* fall back to the generic label */
    }
    return {
      ...base,
      kind: 'otp',
      label: 'One-time-password key',
      preview: issuer ? `${issuer} — ${account}` : account,
      note: 'Contains a secret key — treat it like a password',
    };
  }

  if (lower.startsWith('begin:vcard') || lower.startsWith('mecard:')) {
    const name = lower.startsWith('mecard:')
      ? parseFields(text.slice(7)).N
      : text.match(/^FN:(.*)$/im)?.[1];
    return {
      ...base,
      kind: 'contact',
      label: 'Contact card',
      preview: name?.trim() || 'Contact details',
    };
  }

  if (lower.startsWith('mailto:')) {
    return {
      ...base,
      kind: 'email',
      label: 'Email',
      preview: text.slice(7),
      url: resolveTarget(text),
    };
  }

  if (lower.startsWith('tel:')) {
    return {
      ...base,
      kind: 'phone',
      label: 'Phone number',
      preview: text.slice(4),
      url: resolveTarget(text),
    };
  }

  if (lower.startsWith('smsto:') || lower.startsWith('sms:')) {
    const body = text.slice(text.indexOf(':') + 1);
    const [number] = body.split(/[:;]/);
    return {
      ...base,
      kind: 'sms',
      label: 'Text message',
      preview: number || body,
      url: resolveTarget(`sms:${number}`),
    };
  }

  if (lower.startsWith('geo:')) {
    return {
      ...base,
      kind: 'geo',
      label: 'Location',
      preview: text.slice(4),
      url: resolveTarget(text),
    };
  }

  const url = resolveTarget(text);
  if (url) {
    return { ...base, kind: 'url', label: 'Link', preview: text, url };
  }

  return base;
}

/**
 * Shorten a URL for a list row: host first, then as much path as fits.
 *
 * @param {string} value
 * @param {number} [max]
 * @returns {string}
 */
export function condense(value, max = 64) {
  const collapsed = value.replace(/\s+/g, ' ').trim();
  let display = collapsed;
  try {
    const url = new URL(collapsed);
    if (url.protocol === 'http:' || url.protocol === 'https:') {
      display =
        url.host.replace(/^www\./, '') + (url.pathname === '/' ? '' : url.pathname) + url.search;
    }
  } catch {
    /* not a URL — show it as-is */
  }
  return display.length > max ? `${display.slice(0, max - 1)}…` : display;
}
