// Ad-hoc signs the Mac app (free, no Apple Developer account needed).
// Without any signature, Apple Silicon Macs refuse to start a downloaded app and report it as
// "damaged and can't be opened". Ad-hoc signed, macOS instead shows the normal
// "unverified developer" message, which the user can get past once with "Open Anyway".
// Runs as afterPack: only on the final universal app (signing the x64/arm64 halves before they
// are merged would make them differ and break the merge).
const { execFileSync } = require('child_process');
const path = require('path');
const { Arch } = require('electron-builder');

exports.default = async function (context) {
  if (context.electronPlatformName !== 'darwin') return;
  if (Arch[context.arch] !== 'universal') return;
  const app = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
  console.log(`  • ad-hoc signing ${app}`);
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', '--timestamp=none', app], { stdio: 'inherit' });
  execFileSync('codesign', ['--verify', '--deep', '--strict', '--verbose=2', app], { stdio: 'inherit' });
};
