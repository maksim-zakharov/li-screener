import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Локальные пакеты scalp-libs, которые веб-сборка берёт из GitHub Packages. */
const PACKAGES = [
  { name: 'canvas-chart', version: '^0.1.4' },
  { name: 'cluster-chart', version: '^0.1.4' },
  { name: 'react-bybit-uikit', version: '^0.1.1' },
  { name: 'scalp-core', version: '^0.1.4' },
  { name: 'scalping-orderbook', version: '^0.1.4' },
  { name: 'twap-detect', version: '^0.1.4' },
];

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkgPath = path.join(root, 'package.json');
const lockPath = path.join(root, 'package-lock.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));

if (!pkg.dependencies) {
  throw new Error('В package.json нет dependencies');
}

for (const { name: shortName, version } of PACKAGES) {
  const localName = `@max89701/${shortName}`;
  if (!pkg.dependencies[localName]) {
    throw new Error(`В package.json нет ${localName}`);
  }
  pkg.dependencies[localName] = `npm:@maksim-zakharov/${shortName}@${version}`;
}

fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);

/** Lockfile с file:../scalp-libs нельзя использовать в CI: npm оставляет битые symlink и не ходит в registry. */
if (fs.existsSync(lockPath)) {
  fs.unlinkSync(lockPath);
}

console.log('зависимости @max89701/* переключены на GitHub Packages @maksim-zakharov/*');
