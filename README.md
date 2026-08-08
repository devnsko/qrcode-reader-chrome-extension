# QR Reader

A Chrome extension that reads QR codes off your screen. Open the popup, hit **Scan this tab**,
and whatever code is visible on the page gets decoded — on your machine, with no network call.

<p>
  <img alt="Manifest V3" src="https://img.shields.io/badge/Manifest-V3-a8492a?style=flat-square" />
  <img alt="No network access" src="https://img.shields.io/badge/network-none-2f6a55?style=flat-square" />
  <img alt="Zero runtime dependencies" src="https://img.shields.io/badge/runtime%20deps-0-2f6a55?style=flat-square" />
  <img alt="MIT licence" src="https://img.shields.io/badge/licence-MIT-555?style=flat-square" />
</p>

| Light                                              | Dark                                             |
| -------------------------------------------------- | ------------------------------------------------ |
| ![Popup, light theme](readme_imgs/popup-light.png) | ![Popup, dark theme](readme_imgs/popup-dark.png) |

## What it does

- **Scan the visible tab.** One click captures the viewport and finds the code in it.
- **Scan an image.** Drop a file on the popup, pick one with **Image…**, or press <kbd>Ctrl</kbd>+<kbd>V</kbd>
  to scan whatever is on your clipboard.
- **Understands the payload.** Links, email addresses, phone numbers, SMS, geo coordinates,
  Wi-Fi credentials, contact cards and authenticator keys each get their own presentation
  instead of a wall of raw text.
- **Keeps a history.** The last 100 scans, newest first, each openable, copyable or removable.
- **Light, dark, or follow the system.** Toggle in the top-right corner.

## Privacy

Decoding happens entirely in the extension. There is no analytics, no telemetry, no remote
endpoint — the manifest requests no host permissions at all, so the extension is not capable
of making one. A screenshot of your tab never leaves your computer.

Two details that follow from taking that seriously:

- History lives in `chrome.storage.local`, never `sync`, because a scan list can contain
  Wi-Fi passwords.
- A `WIFI:` payload shows the network name but not the password, and an `otpauth:` payload
  shows the account but not the secret. Both are still on the clipboard if you press **Copy**.

## Install

**From a clone (developer mode)**

```bash
git clone https://github.com/devnsko/qrcode-reader-chrome-extension.git
```

1. Open `chrome://extensions/`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the cloned folder.

No build step — the repository is loadable as-is. Pin the extension to your toolbar and it is
reachable with <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>Q</kbd>.

## How it works

```
manifest.json          MV3 config: activeTab + storage, and nothing else
src/popup.html/.css    the popup shell and its warm-paper design system
src/popup.js           controller — capture, drop, paste, render
src/decoder.js         two decode engines behind one function
src/payload.js         payload classification and URL vetting
src/history.js         chrome.storage.local persistence
vendor/jsqr.min.js     jsQR 1.4.0, bundled (Apache-2.0)
```

**Decoding** tries the native [Barcode Detection API][bda] first: Chrome does the work
natively, which is fast even on a 4K screenshot. Where that API is missing or comes up empty,
`decoder.js` lazily imports jsQR and retries at several scales with inversion enabled —
downscaling rescues noisy screenshots, upscaling rescues codes that are only a few dozen
pixels across. The jsQR bundle is only fetched into memory when that fallback is actually
needed.

**Permissions** are deliberately small. `activeTab` grants a screenshot of the current tab
for the moment you click the toolbar icon, and nothing more; `storage` holds the history and
your theme choice. The v1 of this project sent every screenshot to a third-party web API and
requested `<all_urls>` to do it — both are gone.

**Untrusted input.** A QR code is something a stranger can print and tape to a wall, so
`payload.js` treats every payload as hostile: nothing reaches the DOM except through
`textContent`, and only `http`, `https`, `mailto`, `tel`, `sms` and `geo` URLs are ever
openable. A `javascript:` or `data:` payload is displayed as inert text. Those rules are what
`test/payload.test.js` exists to pin down.

[bda]: https://developer.mozilla.org/en-US/docs/Web/API/Barcode_Detection_API

## Development

```bash
npm install     # tooling only — the extension itself ships zero runtime dependencies
npm test        # unit tests for payload parsing and URL vetting
npm run lint    # ESLint, flat config
npm run check   # lint + test, same as CI
npm run package # dist/qr-reader-<version>.zip, ready for the Web Store
npm run icons   # re-render icons/icon-*.png from icons/icon.svg
```

CI runs lint, tests and the packaging step on every push and pull request.

## Contributing

Issues and pull requests are welcome. Please run `npm run check` before opening one, and add a
test to `test/payload.test.js` if you touch how payloads are parsed or vetted.

## Licence

MIT — see [LICENSE](LICENSE). Bundled jsQR is Apache-2.0; its licence is kept alongside the
bundle at [`vendor/jsqr.LICENSE.txt`](vendor/jsqr.LICENSE.txt).

Built by [Dev.nsko](https://github.com/devnsko).
