(() => {
  const cfg = window.FILMLAB_SITE || {};
  const repo = cfg.GITHUB_REPO || '';
  const ready = repo && !repo.startsWith('YOUR-');
  const dl = (file) => (ready ? `https://github.com/${repo}/releases/latest/download/${file}` : '#download');

  // download buttons -> newest GitHub release
  document.querySelectorAll('[data-file]').forEach((a) => {
    a.href = dl(a.dataset.file);
    if (!ready) a.addEventListener('click', (e) => { e.preventDefault(); alert('Downloads appear here once the first version is published (see PUBLISHING.md).'); });
  });
  // while no Mac build is published, the Mac button opens the browser app instead of a missing file
  if (cfg.MAC_APP_READY === false) {
    const mac = document.querySelector('.dl[data-os="mac"]');
    if (mac) {
      mac.href = '/app/';
      mac.querySelector('span').textContent = 'App coming soon · runs in Chrome or Edge now';
      mac.querySelector('em').textContent = 'Open in your browser';
    }
  }
  document.querySelectorAll('[data-version]').forEach((el) => (el.textContent = cfg.VERSION || '1.0.0'));
  const gh = document.getElementById('ghLink');
  if (gh) gh.href = ready ? `https://github.com/${repo}/releases` : '#download';

  // the web app lives at /app/ on the published site (at / when previewing locally from the app folder)
  if (location.pathname.startsWith('/website/')) document.querySelectorAll('[data-app-link]').forEach((a) => (a.href = '/'));

  // highlight the visitor's own system
  const ua = navigator.userAgent;
  const os = /Windows/i.test(ua) ? 'win' : /Mac OS X|Macintosh/i.test(ua) && !/iPhone|iPad/i.test(ua) ? 'mac' : /Linux/i.test(ua) && !/Android/i.test(ua) ? 'linux' : '';
  const names = { win: 'Windows', mac: 'macOS', linux: 'Linux' };
  if (os) {
    const card = document.querySelector(`.dl[data-os="${os}"]`);
    if (card) { card.classList.add('mine'); card.parentElement.prepend(card); }
    const hb = document.getElementById('heroDownload');
    if (hb) { hb.textContent = `Download for ${names[os]} — free`; hb.href = card ? card.href : '#download'; }
  }

  if (cfg.CONTACT_EMAIL) {
    const p = document.getElementById('footLinks');
    const a = document.createElement('a');
    a.href = 'mailto:' + cfg.CONTACT_EMAIL; a.textContent = 'Contact';
    p.append(' · ', a);
  }
})();
