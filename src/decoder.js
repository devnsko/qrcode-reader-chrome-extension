/**
 * QR decoding, entirely on-device.
 *
 * Two engines, tried in order:
 *   1. The native Barcode Detection API, when Chrome exposes it and reports
 *      support for `qr_code`. It is hardware-accelerated and by far the fastest
 *      path on a full-resolution screenshot.
 *   2. jsQR (vendored, Apache-2.0), loaded lazily so its ~128 KB only enters
 *      memory on browsers or pages where the native detector is unavailable
 *      or comes up empty.
 *
 * Nothing here touches the network: a screenshot of the user's tab never
 * leaves the machine.
 */

/** Screenshots on HiDPI displays get large; decoding above this is wasted work. */
const MAX_EDGE = 1600;

/** @type {Promise<BarcodeDetector | null> | null} */
let nativeDetectorPromise = null;

/** @type {Promise<typeof import('../vendor/jsqr.min.js').default> | null} */
let jsQRPromise = null;

export class DecodeError extends Error {
  /** @param {string} message @param {string} [code] */
  constructor(message, code = 'decode_failed') {
    super(message);
    this.name = 'DecodeError';
    this.code = code;
  }
}

function getNativeDetector() {
  nativeDetectorPromise ??= (async () => {
    if (!('BarcodeDetector' in globalThis)) return null;
    try {
      const formats = await globalThis.BarcodeDetector.getSupportedFormats();
      if (!formats.includes('qr_code')) return null;
      return new globalThis.BarcodeDetector({ formats: ['qr_code'] });
    } catch {
      return null;
    }
  })();
  return nativeDetectorPromise;
}

function getJsQR() {
  jsQRPromise ??= import('../vendor/jsqr.min.js').then((m) => m.default);
  return jsQRPromise;
}

/**
 * @param {Blob} blob
 * @returns {Promise<ImageBitmap>}
 */
async function toBitmap(blob) {
  try {
    return await createImageBitmap(blob);
  } catch {
    throw new DecodeError('That file could not be read as an image.', 'bad_image');
  }
}

/**
 * Passes to try with jsQR, cheapest first. Downscaling rescues noisy or
 * over-sharp screenshots; upscaling rescues codes that are only a few dozen
 * pixels across, where the locator has too little to work with.
 *
 * @param {ImageBitmap} bitmap
 * @returns {number[]} scale factors, relative to the MAX_EDGE-capped size
 */
function passesFor(bitmap) {
  const longest = Math.max(bitmap.width, bitmap.height);
  if (longest > MAX_EDGE) return [1, 0.5];
  if (longest < 500) return [1, 2];
  return [1, 0.5, 2];
}

/**
 * Rasterise a bitmap at `scale`, capped so we never hand a needlessly huge
 * buffer to the pure-JS decoder.
 *
 * @param {ImageBitmap} bitmap
 * @param {number} scale
 * @returns {ImageData}
 */
function rasterise(bitmap, scale) {
  const longest = Math.max(bitmap.width, bitmap.height);
  const factor = Math.min(1, MAX_EDGE / longest) * scale;
  const width = Math.max(1, Math.round(bitmap.width * factor));
  const height = Math.max(1, Math.round(bitmap.height * factor));

  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingEnabled = factor < 1;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, width, height);
  return ctx.getImageData(0, 0, width, height);
}

/**
 * Decode the first QR code found in an image.
 *
 * @param {Blob} blob
 * @returns {Promise<{ text: string, engine: 'native' | 'jsqr' }>}
 * @throws {DecodeError} when the image is unreadable or holds no QR code
 */
export async function decodeImage(blob) {
  const bitmap = await toBitmap(blob);

  try {
    const detector = await getNativeDetector();
    if (detector) {
      try {
        const [match] = await detector.detect(bitmap);
        if (match?.rawValue) return { text: match.rawValue, engine: 'native' };
      } catch {
        // A detector failure is not fatal — fall through to jsQR.
      }
    }

    const jsQR = await getJsQR();
    for (const scale of passesFor(bitmap)) {
      const image = rasterise(bitmap, scale);
      const match = jsQR(image.data, image.width, image.height, {
        inversionAttempts: 'attemptBoth',
      });
      if (match?.data) return { text: match.data, engine: 'jsqr' };
    }
  } finally {
    bitmap.close();
  }

  throw new DecodeError('No QR code found in this image.', 'not_found');
}

/**
 * Decode a QR code from a `data:` URL, as produced by tab capture.
 *
 * @param {string} dataUrl
 * @returns {Promise<{ text: string, engine: 'native' | 'jsqr' }>}
 */
export async function decodeDataUrl(dataUrl) {
  const response = await fetch(dataUrl);
  return decodeImage(await response.blob());
}
