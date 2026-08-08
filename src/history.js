/**
 * Scan history, persisted in `chrome.storage.local`.
 *
 * Local storage only — the list never syncs, because a scan history can contain
 * Wi-Fi passwords and authenticator keys and has no business leaving the device.
 */

const KEY = 'scans';
const LIMIT = 100;

/**
 * @typedef {object} Scan
 * @property {string} id
 * @property {string} text  The raw decoded payload.
 * @property {number} at    Unix ms.
 */

function newId() {
  return crypto.randomUUID();
}

/** @returns {Promise<Scan[]>} newest first */
export async function list() {
  const stored = await chrome.storage.local.get(KEY);
  const scans = stored[KEY];
  if (!Array.isArray(scans)) return [];
  return scans.filter((s) => s && typeof s.text === 'string' && typeof s.at === 'number');
}

/** @param {Scan[]} scans */
async function write(scans) {
  await chrome.storage.local.set({ [KEY]: scans.slice(0, LIMIT) });
}

/**
 * Record a scan. Re-scanning the same code moves the existing entry to the top
 * and refreshes its timestamp rather than adding a duplicate row.
 *
 * @param {string} text
 * @returns {Promise<Scan>}
 */
export async function record(text) {
  const scans = await list();
  const existing = scans.find((s) => s.text === text);
  const entry = { id: existing?.id ?? newId(), text, at: Date.now() };
  await write([entry, ...scans.filter((s) => s.text !== text)]);
  return entry;
}

/** @param {string} id */
export async function remove(id) {
  const scans = await list();
  await write(scans.filter((s) => s.id !== id));
}

export async function clear() {
  await chrome.storage.local.remove(KEY);
}

/**
 * "just now" / "4m" / "3h" / "6d" / a date once it stops being useful as a delta.
 *
 * @param {number} at Unix ms
 * @returns {string}
 */
export function relativeTime(at) {
  const seconds = Math.max(0, Math.round((Date.now() - at) / 1000));
  if (seconds < 45) return 'just now';
  if (seconds < 3600) return `${Math.round(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.round(seconds / 3600)}h ago`;
  if (seconds < 604800) return `${Math.round(seconds / 86400)}d ago`;
  return new Date(at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
