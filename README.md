# FilmLab ScanEasy

**Free, open-source film scanning, negative conversion, dust removal and colour grading.**
Windows, macOS, Linux and in your browser.

**Website & downloads: https://filmlabseasyscan.github.io**

* Scan directly with your flatbed scanner, including the Canon CanoScan 8800F film light (transparency unit), 48-bit, up to 4800 dpi
* Automatic frame detection for 35mm and 120 strips and film holders (blank frames and empty slots are skipped)
* Negative → positive in three clicks (crop, choose your film stock, Convert), with 30+ film stocks
* Perfect Restore: removes dust, hairs, scratches and water spots without touching real detail
* Colour grading: shadows / midtones / highlights wheels, curves, HSL, LUT import and export (.cube), plus 15 ready-made grades that explain how they're made
* My Looks: save your own looks and apply them to any frame
* Easy and Pro modes, full-resolution zoom, 16-bit TIFF export
* Private and offline: photos never leave your computer

## Download

| System | File |
|---|---|
| Windows 10/11 | [FilmLab-ScanEasy-Windows-Setup.exe](https://github.com/filmlabseasyscan/filmlabseasyscan.github.io/releases/latest/download/FilmLab-ScanEasy-Windows-Setup.exe) |
| macOS | [FilmLab-ScanEasy-Mac.dmg](https://github.com/filmlabseasyscan/filmlabseasyscan.github.io/releases/latest/download/FilmLab-ScanEasy-Mac.dmg) |
| Linux | [AppImage](https://github.com/filmlabseasyscan/filmlabseasyscan.github.io/releases/latest/download/FilmLab-ScanEasy-Linux.AppImage) · [.deb](https://github.com/filmlabseasyscan/filmlabseasyscan.github.io/releases/latest/download/FilmLab-ScanEasy-Linux.deb) |
| Browser | [Open FilmLab ScanEasy](https://filmlabseasyscan.github.io/app/) (Chrome or Edge) |

All versions: [Releases](https://github.com/filmlabseasyscan/filmlabseasyscan.github.io/releases)

## Code signing policy

Free code signing provided by [SignPath.io](https://about.signpath.io), certificate by [SignPath Foundation](https://signpath.org).

Windows installers are built from this repository's source by GitHub Actions (`.github/workflows/release.yml`) and signed only after manual approval.

**Team roles**

* Committers and reviewers: [repository members](https://github.com/filmlabseasyscan/filmlabseasyscan.github.io/graphs/contributors) (currently the project owner, [@filmlabseasyscan](https://github.com/filmlabseasyscan))
* Approvers: [owners](https://github.com/filmlabseasyscan) (currently [@filmlabseasyscan](https://github.com/filmlabseasyscan))

All team members use multi-factor authentication for GitHub and SignPath.

## Privacy policy

This program will not transfer any information to other networked systems unless specifically requested by the user or the person installing or operating it.

FilmLab ScanEasy has no accounts, ads or tracking, and collects no data. Your photos, settings, looks and LUTs stay on your computer. The website is hosted on GitHub Pages, whose own [privacy statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement) covers ordinary visitor logs.

## System changes

FilmLab ScanEasy only changes system settings after asking you, and every change can be undone:

* **Windows:** an optional switch of the Canon CanoScan 8800F to the WinUSB driver (bundled [Zadig](https://zadig.akeo.ie/)). Switch back from **Scanner → Switch Canon 8800F back to Canon's driver**.
* **Linux:** a USB permission rule for scanners (`/etc/udev/rules.d/70-filmlab-scanners.rules`), and optionally the SANE scanner drivers.
* **macOS:** nothing.

Uninstall from Windows Settings → Apps, by deleting the app on macOS, or by removing the package / AppImage on Linux.

## Building

* Browser app: plain HTML/JS. Serve the folder, or run `Start-FilmLab.cmd` on Windows (also starts the Scanner Bridge).
* Desktop apps: `cd desktop && npm install && npx electron-builder`. Releases are built by GitHub Actions on every `v*` tag.

## Licence

GPL-3.0-or-later. See [LICENSE](LICENSE) and [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
