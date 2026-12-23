import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Локальные пакеты scalp-libs, которые веб-сборка берёт из GitHub Packages. */
const PACKAGES = [
  'canvas-chart',
  'cluster-chart',
  'scalp-core',
  'scalping-orderbook',
  'twap-detect',
];

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkgPath = path.join(root, 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));

if (!pkg.dependencies) {
  throw new Error('В package.json нет dependencies');
}

for (const shortName of PACKAGES) {
  const localName = `@max89701/${shortName}`;
  if (!pkg.dependencies[localName]) {
    throw new Error(`В package.json нет ${localName}`);
  }
  pkg.dependencies[localName] = `npm:@maksim-zakharov/${shortName}@^0.1.0`;
}

fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
console.log('зависимости @max89701/* переключены на GitHub Packages @maksim-zakharov/*');
