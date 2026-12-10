# Putting FilmLab ScanEasy online (free)

Everything is already built. These steps publish:

* **the website**, where people read about FilmLab and download it, plus the browser version at `/app/`
* **real installers for Windows (.exe), Mac (.dmg) and Linux (.AppImage / .deb)**, built automatically by GitHub on its own Windows, Mac and Linux computers

It costs nothing: GitHub hosts the website (GitHub Pages) and builds the apps (GitHub Actions) for free.

---

## 1. Claim your free web address (5 minutes)

Your website will be **https://filmlabseasyscan.github.io**. It's free forever. On 10 Dec 2026 that name was still available. Whoever registers it first gets it, so do this soon.

1. Sign up at <https://github.com/signup> (free) with the **username `filmlabseasyscan`**. The username becomes your web address.
2. Click **New repository**, name it exactly **`filmlabseasyscan.github.io`**, make it **Public**, and don't add a README.

Everything in FilmLab is already set to this address (`website/js/config.js` and `desktop/package.json`).

## 2. Upload FilmLab

In this folder (`FilmLab`), run in PowerShell:

```powershell
git init
git add .
git commit -m "FilmLab 1.0"
git branch -M main
git remote add origin https://github.com/filmlabseasyscan/filmlabseasyscan.github.io.git
git push -u origin main
```

`.gitignore` keeps your test photos (`_work`) out.

## 3. Turn on the website

On GitHub: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
After about a minute your site is live at **https://filmlabseasyscan.github.io**.
The browser version is at **https://filmlabseasyscan.github.io/app/**.

## 4. Build the Windows / Mac / Linux apps

```powershell
git tag v1.0.0
git push origin v1.0.0
```

GitHub builds all three installers. It takes about 10 minutes; watch progress under the **Actions** tab. When it's done they appear under **Releases**, and the website's download buttons start working on their own.

Each new version follows the same steps: change `version` in `desktop/package.json` and `VERSION` in `website/js/config.js`, then push a new tag (`v1.0.1`, …).

## Your website link

**https://filmlabseasyscan.github.io**

That's the link to share, put in your bio and post with your videos. Google and Bing list it once you submit it (see "Get found" below).

**Other free addresses** if you ever want one (each needs its own free account): `filmlabseasyscan.netlify.app`, `filmlabseasyscan.vercel.app`, `filmlabseasyscan.pages.dev` (Cloudflare). All were free on 10 Dec 2026.
A paid domain like `filmlabseasyscan.com` (about $10 a year) can be added later under **Settings → Pages → Custom domain**, and the github.io link keeps working.

## Scanner setup in the downloaded apps (automatic)

* **Windows:** on first start, if a Canon CanoScan 8800F is plugged in, FilmLab offers "Set up now". It opens the bundled Zadig with WinUSB already chosen; you pick *CanoScan* and click *Replace Driver*, and FilmLab connects the moment that's done. Other scanners work through their normal Windows driver (TWAIN/WIA) with nothing to do. You can switch back from the **Scanner** menu.
* **Linux:** the .deb installs the USB permission by itself. The AppImage asks for your password once. FilmLab also offers to install SANE (drivers for nearly every scanner).
* **Mac:** nothing to install. The 8800F connects directly. Other scanners work through SANE (`brew install sane-backends`).
* **Everywhere:** plug in the scanner and FilmLab connects automatically; the light at the top turns green.

## 5. Get found

* **To show up when people search for it:** go to <https://search.google.com/search-console>, add your site's address, and submit `sitemap.xml` (the website already creates it). Google usually lists a new site within a few days to two weeks. Do the same at <https://www.bing.com/webmasters> (Bing also powers DuckDuckGo and Yahoo). The more places link to your site (Reddit posts, YouTube descriptions), the higher it shows up.
* Post on r/AnalogCommunity, r/filmphotography, the Photrio and DPReview film forums, YouTube and TikTok (before/after clips work well), and Product Hunt.

---

## Good to know before promoting

* **The name "FilmLab".** Other film-scanning apps already use this name, so check before you market it widely. You may want a unique name and domain you can own. Renaming means changing the name in `index.html`, `manifest.webmanifest`, `desktop/package.json` and `website/`.
* **Unsigned apps.** Windows ("Windows protected your PC" → More info → Run anyway) and macOS (right-click → Open) warn about new apps that aren't code-signed. The website explains this. To remove the warnings later, Apple charges $99 a year for a Developer ID and Windows needs a code-signing certificate.
* **Licence of the Canon 8800F driver.** `js/canon8800f.js` is based on the SANE pixma backend, which is GPL-2.0. A public repository with that notice is fine for a free app. If you ever want to sell FilmLab closed-source, that file would need replacing.
* **Scanner support by system.** On Windows, every TWAIN/WIA scanner works through the bundled Scanner Bridge, and the 8800F also works directly. On Mac and Linux, the direct Canon 8800F driver and "Watch folder" (any scanning program) work. They haven't been tested on a real Mac or Linux machine yet.
