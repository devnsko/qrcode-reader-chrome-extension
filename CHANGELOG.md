# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[semantic versioning](https://semver.org/spec/v2.0.0.html).

## [2.0.0]

A rewrite. The extension no longer talks to the internet.

### Changed

- **Decoding is now on-device.** v1 uploaded a screenshot of the user's tab to
  `api.qrserver.com` for every scan. Decoding now uses the native Barcode Detection API where
  Chrome offers it, falling back to a bundled copy of jsQR. Nothing is transmitted.
- **Permissions cut to `activeTab` and `storage`.** `<all_urls>` host permissions and the
  `scripting` permission are gone; without a remote endpoint there is nothing to reach.
- **Redesigned popup** — warm paper-and-ink palette, serif headings, light/dark/system themes,
  proper focus states, `prefers-reduced-motion` support and live-region status messages.
- **History rewritten.** Entries are keyed by id rather than array position, deduplicated,
  timestamped with relative times, and capped at 100.
- Sources moved to `src/`, with decoding, payload parsing and persistence split into modules.

### Added

- Scan from an image file, a drag-and-drop, or the clipboard (<kbd>Ctrl</kbd>+<kbd>V</kbd>).
- Payload classification for links, email, phone, SMS, geo, Wi-Fi, contact cards and
  authenticator keys, each with its own presentation.
- <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>Q</kbd> keyboard shortcut.
- Unit tests, ESLint, a Web Store packaging script, and CI running all three.
- Extension icons at every size Chrome asks for, generated from a committed SVG source.

### Fixed

- **Stored-payload injection.** Decoded text was written into the popup with `innerHTML`;
  it now goes through `textContent` exclusively.
- **Unsafe navigation.** Any payload was openable, and non-URL text was silently prefixed with
  `http://`. Only an allowlist of schemes is openable now, and `javascript:`, `data:`, `blob:`,
  `file:` and `chrome:` payloads render as inert text.
- **Corrupt deletions.** Deleting a history entry indexed into a stale array, so removing one
  row could delete a different one.
- An implicit global in `addLink` and a leftover unused `captureScreen` helper.
- The loading spinner was left visible when tab capture itself failed.

## [1.0.0]

- Initial release: capture the visible tab, decode via the qrserver.com web API, save results.
