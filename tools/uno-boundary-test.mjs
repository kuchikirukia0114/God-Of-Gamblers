import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import { dirname, resolve, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const visited = new Set();
async function inspect(path) {
  if (visited.has(path)) return;
  visited.add(path);
  const name = relative(root, path).split(sep).join('/');
  assert(!name.startsWith('js/doudizhu/'), `UNO imports 斗地主 implementation: ${name}`);
  const source = await readFile(path, 'utf8');
  assert(!source.includes('__doudizhu'), `UNO publishes/uses 斗地主 diagnostics: ${name}`);
  assert(!source.includes('assets/doudizhu/'), `UNO uses a 斗地主-owned asset: ${name}`);
  // Walk literal static imports, re-exports and dynamic imports, including settings dependencies.
  const imports = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s*)['"]([^'"]+)['"]/g;
  for (const match of source.matchAll(imports)) {
    if (match[1].startsWith('.')) await inspect(resolve(dirname(path), match[1]));
  }
}
await inspect(resolve(root, 'js/uno/app.js'));
const preview = await readFile(resolve(root, 'js/doudizhu/stranger-preview.js'), 'utf8');
assert(preview.includes('../rooms/stranger-room.js'), 'Preview must use the shared room');
assert(preview.includes('window.__doudizhuPreview'), 'Preserve preview diagnostics');
await access(resolve(root, 'assets/rooms/stranger-props.glb'));
await access(resolve(root, 'assets/rooms/private-room.glb'));
await access(resolve(root, 'assets/rooms/private-table.glb'));
const environmentPreview = await readFile(resolve(root, 'js/doudizhu/preview.js'), 'utf8');
assert(environmentPreview.includes('../rooms/private-room.js'), 'Private preview must use the shared room');
console.log(`PASS: UNO dependency boundary (${visited.size} modules), shared room asset and preview adapter`);
