/**
 * 下载 Three.js addons 到 casino2d/vendor/（本地化，断网可跑）。
 *
 * 用法：node tools/fetch-vendor.mjs
 *
 * 版本必须和 vendor/three/three.module.js 里的 REVISION 一致：
 * addons 会从裸模块名 'three' 导入内部 API，跳版本会出现找不到导出的错。
 */

import { writeFile, mkdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/* 从本地 three.module.js 读出真实版本，避免手写常量和实际不符 */
const core = await readFile(path.join(ROOT, 'vendor/three/three.module.js'), 'utf8');
const revision = core.match(/const REVISION = '(\d+)'/)?.[1];
if (!revision) {
  console.error('✗ 读不到 vendor/three/three.module.js 的 REVISION');
  process.exit(1);
}
const version = `0.${revision}.0`;
const BASE = `https://unpkg.com/three@${version}`;

const TARGETS = [
  [`${BASE}/examples/jsm/controls/OrbitControls.js`, 'vendor/three/addons/controls/OrbitControls.js'],
  [`${BASE}/examples/jsm/loaders/RGBELoader.js`, 'vendor/three/addons/loaders/RGBELoader.js'],
  // 和室房间、麻将牌等外部模型都是 GLB
  [`${BASE}/examples/jsm/loaders/GLTFLoader.js`, 'vendor/three/addons/loaders/GLTFLoader.js'],
  // GLTFLoader 会引用它的 toTrianglesDrawMode，缺了会直接报模块解析失败
  [`${BASE}/examples/jsm/utils/BufferGeometryUtils.js`, 'vendor/three/addons/utils/BufferGeometryUtils.js'],
];

let ok = 0;
let fail = 0;

for (const [url, rel] of TARGETS) {
  const dest = path.join(ROOT, rel);
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
    const buf = Buffer.from(await res.arrayBuffer());
    await mkdir(path.dirname(dest), { recursive: true });
    await writeFile(dest, buf);
    console.log(`  \x1b[32m✓\x1b[0m ${rel}  ${(buf.length / 1024).toFixed(0)} KB`);
    ok += 1;
  } catch (err) {
    console.log(`  \x1b[31m✗\x1b[0m ${rel}  ${err.message}`);
    fail += 1;
  }
}

console.log(`\nthree.js ${version}：成功 ${ok}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
