/**
 * Zips the plugin into dist/claude-premiere-copilot.zip for distribution
 * outside UXP Developer Tools (e.g. sharing with another editor to load
 * manually). Requires a `zip` binary on PATH; UXP Developer Tools itself
 * doesn't need this step during local development — "Load" points directly
 * at this folder's manifest.json.
 */
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const distDir = path.join(root, 'dist');
const outFile = path.join(distDir, 'claude-premiere-copilot.zip');

const include = ['manifest.json', 'index.html', 'css', 'js', 'icons'];

if (!fs.existsSync(distDir)) fs.mkdirSync(distDir);
if (fs.existsSync(outFile)) fs.rmSync(outFile);

try {
  execFileSync('zip', ['-r', outFile, ...include], { cwd: root, stdio: 'inherit' });
  console.log(`Wrote ${path.relative(root, outFile)}`);
} catch (err) {
  console.error('Packaging failed — is `zip` installed and on PATH?');
  console.error(err.message);
  process.exit(1);
}
