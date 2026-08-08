/**
 * Popup controller: wires the three ways of getting an image (tab capture,
 * file, clipboard) to the decoder, and renders results and history.
 *
 * Every string that originates from a QR code reaches the DOM through
 * `textContent`. There is no `innerHTML` in this file, and there should not be.
 */

import { decodeDataUrl, decodeImage, DecodeError } from './decoder.js';
import { classify, condense, resolveTarget } from './payload.js';
import * as history from './history.js';

const THEME_KEY = 'theme';
const THEMES = /** @type {const} */ (['auto', 'light', 'dark']);

const els = {
  scan: /** @type {HTMLButtonElement} */ (document.getElementById('scan')),
  pick: /** @type {HTMLButtonElement} */ (document.getElementById('pick')),
  file: /** @type {HTMLInputElement} */ (document.getElementById('file')),
  theme: /** @type {HTMLButtonElement} */ (document.getElementById('theme')),
  status: /** @type {HTMLElement} */ (document.getElementById('status')),
  result: /** @type {HTMLElement} */ (document.getElementById('result')),
  resultLabel: /** @type {HTMLElement} */ (document.getElementById('resultLabel')),
  resultValue: /** @type {HTMLElement} */ (document.getElementById('resultValue')),
  resultNote: /** @type {HTMLElement} */ (document.getElementById('resultNote')),
  engine: /** @type {HTMLElement} */ (document.getElementById('engine')),
  open: /** @type {HTMLButtonElement} */ (document.getElementById('open')),
  copy: /** @type {HTMLButtonElement} */ (document.getElementById('copy')),
  historyList: /** @type {HTMLElement} */ (document.getElementById('historyList')),
  historyEmpty: /** @type {HTMLElement} */ (document.getElementById('historyEmpty')),
  clear: /** @type {HTMLButtonElement} */ (document.getElementById('clear')),
  row: /** @type {HTMLTemplateElement} */ (document.getElementById('historyRow')),
  toast: /** @type {HTMLElement} */ (document.getElementById('toast')),
};

/** Payload currently shown in the result card, if any. */
let current = null;
let busy = false;

/* --- chrome-facing helpers ------------------------------------------------ */

/**
 * Turn a capture failure into something a person can act on. Chrome refuses to
 * screenshot its own pages and the Web Store, and says so only in prose.
 *
 * @param {unknown} error
 * @returns {string}
 */
function captureMessage(error) {
  const detail = error instanceof Error ? error.message : String(error);
  if (/cannot be scripted|cannot access|extension manifest|chrome:\/\//i.test(detail)) {
    return 'Chrome blocks screenshots of this page. Try it on a normal website.';
  }
  if (/activeTab|permission/i.test(detail)) {
    return 'No permission to capture this tab. Reopen the popup and try again.';
  }
  return 'Could not capture this tab.';
}

/** @param {string} url */
async function openUrl(url) {
  await chrome.tabs.create({ url });
  window.close();
}

/* --- rendering ------------------------------------------------------------ */

/**
 * @param {string | null} message
 * @param {'busy' | 'error'} [tone]
 */
function setStatus(message, tone = 'busy') {
  els.status.hidden = !message;
  els.status.textContent = message ?? '';
  els.status.dataset.tone = tone;
}

let toastTimer;

/** @param {string} message */
function toast(message) {
  els.toast.textContent = message;
  els.toast.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove('is-visible'), 1800);
}

/**
 * @param {import('./payload.js').Payload} payload
 * @param {string} [engine]
 */
function showResult(payload, engine) {
  current = payload;
  els.resultLabel.textContent = payload.label;
  els.resultValue.textContent = payload.preview;
  els.resultNote.textContent = payload.note ?? '';
  els.resultNote.hidden = !payload.note;
  els.engine.textContent = engine === 'native' ? 'native decoder' : engine ? 'jsQR' : '';
  els.open.hidden = !payload.url;
  els.result.hidden = false;
}

function clearResult() {
  current = null;
  els.result.hidden = true;
}

async function renderHistory() {
  const scans = await history.list();
  els.historyList.replaceChildren();
  els.historyEmpty.hidden = scans.length > 0;
  els.clear.hidden = scans.length === 0;

  for (const scan of scans) {
    const node = /** @type {DocumentFragment} */ (els.row.content.cloneNode(true));
    const open = /** @type {HTMLButtonElement} */ (node.querySelector('.history-open'));
    const kind = /** @type {HTMLElement} */ (node.querySelector('.history-kind'));
    const text = /** @type {HTMLElement} */ (node.querySelector('.history-text'));
    const time = /** @type {HTMLElement} */ (node.querySelector('.history-time'));
    const del = /** @type {HTMLButtonElement} */ (node.querySelector('.history-delete'));

    const payload = classify(scan.text);
    text.textContent = condense(payload.preview);
    text.title = payload.preview;
    time.textContent = history.relativeTime(scan.at);
    kind.dataset.openable = String(Boolean(payload.url));
    open.title = payload.url ? `Open ${payload.url}` : 'Copy to clipboard';

    open.addEventListener('click', async () => {
      if (payload.url) {
        await openUrl(payload.url);
      } else {
        await copyText(scan.text);
      }
    });
    del.addEventListener('click', async () => {
      await history.remove(scan.id);
      await renderHistory();
    });

    els.historyList.append(node);
  }
}

/* --- actions -------------------------------------------------------------- */

/** @param {string} text */
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast('Copied to clipboard');
  } catch {
    toast('Clipboard unavailable');
  }
}

/**
 * Run a decode, keeping the UI honest about progress and failure.
 *
 * @param {() => Promise<{ text: string, engine: string }>} decode
 * @param {string} pendingMessage
 */
async function run(decode, pendingMessage) {
  if (busy) return;
  busy = true;
  els.scan.disabled = true;
  els.pick.disabled = true;
  clearResult();
  setStatus(pendingMessage);

  try {
    const { text, engine } = await decode();
    setStatus(null);
    showResult(classify(text), engine);
    await history.record(text);
    await renderHistory();
  } catch (error) {
    if (error instanceof DecodeError) {
      setStatus(
        error.code === 'not_found'
          ? 'No QR code found. Make sure the whole code is visible, then try again.'
          : error.message,
        'error',
      );
    } else {
      setStatus(captureMessage(error), 'error');
    }
  } finally {
    busy = false;
    els.scan.disabled = false;
    els.pick.disabled = false;
  }
}

function scanTab() {
  return run(async () => {
    const dataUrl = await chrome.tabs.captureVisibleTab({ format: 'png' });
    if (!dataUrl) throw new Error('capture returned nothing');
    return decodeDataUrl(dataUrl);
  }, 'Capturing this tab…');
}

/** @param {Blob} blob */
function scanBlob(blob) {
  return run(() => decodeImage(blob), 'Reading image…');
}

/* --- theme ---------------------------------------------------------------- */

/** @param {string} theme */
function applyTheme(theme) {
  if (theme === 'auto') {
    delete document.documentElement.dataset.theme;
  } else {
    document.documentElement.dataset.theme = theme;
  }
  els.theme.dataset.mode = theme;
  els.theme.title = `Theme: ${theme} — click to change`;
}

async function initTheme() {
  const stored = await chrome.storage.local.get(THEME_KEY);
  applyTheme(THEMES.includes(stored[THEME_KEY]) ? stored[THEME_KEY] : 'auto');
}

async function cycleTheme() {
  const stored = await chrome.storage.local.get(THEME_KEY);
  // An unset or unrecognised value is 'auto', which is index 0 — without the
  // clamp, indexOf's -1 would make the first click a no-op.
  const index = Math.max(0, THEMES.indexOf(stored[THEME_KEY]));
  const next = THEMES[(index + 1) % THEMES.length];
  await chrome.storage.local.set({ [THEME_KEY]: next });
  applyTheme(next);
}

/* --- wiring --------------------------------------------------------------- */

els.scan.addEventListener('click', scanTab);
els.pick.addEventListener('click', () => els.file.click());
els.theme.addEventListener('click', cycleTheme);

els.file.addEventListener('change', () => {
  const [file] = els.file.files ?? [];
  if (file) scanBlob(file);
  els.file.value = '';
});

els.copy.addEventListener('click', () => {
  if (current) copyText(current.text);
});

els.open.addEventListener('click', () => {
  // Re-vet at the point of navigation rather than trusting the stored value.
  const url = current && resolveTarget(current.text);
  if (url) openUrl(url);
});

els.clear.addEventListener('click', async () => {
  await history.clear();
  await renderHistory();
});

/* Drag and drop, guarded so the popup never navigates to a dropped file. */
let dragDepth = 0;
document.addEventListener('dragenter', (event) => {
  event.preventDefault();
  dragDepth += 1;
  document.body.classList.add('is-dragging');
});
document.addEventListener('dragover', (event) => event.preventDefault());
document.addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) document.body.classList.remove('is-dragging');
});
document.addEventListener('drop', (event) => {
  event.preventDefault();
  dragDepth = 0;
  document.body.classList.remove('is-dragging');
  const file = [...(event.dataTransfer?.files ?? [])].find((f) => f.type.startsWith('image/'));
  if (file) scanBlob(file);
  else setStatus('That was not an image file.', 'error');
});

document.addEventListener('paste', (event) => {
  const item = [...(event.clipboardData?.items ?? [])].find((i) => i.type.startsWith('image/'));
  const file = item?.getAsFile();
  if (file) {
    event.preventDefault();
    scanBlob(file);
  }
});

/* Enter/Space on the popup with nothing focused should just scan. */
document.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && event.target === document.body) scanTab();
});

await initTheme();
await renderHistory();
