/**
 * 赌博达人 · 进场选桌。
 *
 * 为什么这一层要用 Node 而不是全写在 bat 里：
 *
 *   cmd.exe 按「当时的控制台代码页」逐字节解码批处理文件。zh-CN 机器
 *   开窗是 cp936，UTF-8 的中文字节会被当成 GBK 双字节字配对，字节边界
 *   一路错位、连换行都被吞掉，后面每条命令都变成乱码报错。而在开头加
 *   chcp 65001 反而更糟：cmd 是按文件字节偏移回读脚本的，中途换代码页
 *   会让偏移和解码对不上。
 *
 *   所以 进场.bat 保持纯 ASCII（只负责查 Node、切代码页、调用本文件），
 *   中文一律由 Node 打印——Node 写的是真 UTF-8，配合已切好的 65001
 *   能正常显示。顺带还换来两个好处：单键即走的选择（cmd 的 choice 只能
 *   整行提示）和实时刷新的倒计时。
 *
 * 启动方式是 import 而不是 spawn：
 *   server.mjs 从 process.argv 里读 --game=，那么把参数塞进 argv 再
 *   动态 import 即可在**同一个进程**里起服务，不必多开一个 node。
 *   这样 Ctrl+C、退出码、EADDRINUSE 的处理全部保持原样。
 */

import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GAMES, DEFAULT_GAME_ID, findGame } from '../js/games/registry.mjs';

/** casino2d/ 根目录。按本文件位置推，与 cwd 无关 */
const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));

/**
 * 「已经报过错并已暂停」的退出码。
 *
 * 进场.bat 见到 2 就直接收尾，不再叠一次自己的 pause；
 * 见到 1 才认为是没人管的意外崩溃，替我们把窗口留住。
 */
const EXIT_HANDLED = 2;

/** 无输入时默认进哪张桌 */
const DEFAULT_GAME = DEFAULT_GAME_ID;

/** 倒计时秒数。够看清菜单，又不至于让人干等 */
const COUNTDOWN = 8;

/** 牌桌清单只有一份，见 js/games/registry.mjs */
const TABLES = GAMES;

await main();

async function main() {
  setWindowTitle('赌博达人 · 进场');

  const game = readShortcut() ?? await chooseTable();

  // 用户主动退出
  if (!game) {
    console.log('\n  已取消。\n');
    return;
  }

  /*
   * 麻将素材校验只在真的要进麻将时做。
   *
   * assets/mahjong/ 是已固化的母版素材（源图已删除，无法重新烘焙），
   * 丢了只能从备份恢复。但扑克两张桌完全不需要它，
   * 所以不该因为麻将素材缺失就把整个入口卡住。
   */
  if (game === 'mahjong' && !existsSync(join(ROOT, 'assets', 'mahjong', 'manifest.json'))) {
    console.error('\n  [错误] 缺少 assets\\mahjong\\manifest.json');
    console.error('  麻将素材目录已损坏或被误删，请从备份恢复该目录。');
    console.error('  （该目录是固化母版，源图已删除，无法重新生成）\n');
    await pause();
    process.exit(EXIT_HANDLED);
  }

  console.log(`\n  正在进场：${labelOf(game)}\n`);

  /*
   * server.mjs 读的是 process.argv 里的 --game=，
   * 所以先把参数塞进去，再 import 就等于替它带上了命令行开关。
   */
  process.argv.push(`--game=${game}`);
  await import('../server.mjs');
}

/* ═════ 选桌 ═════ */

/**
 * 直达参数：`node tools/enter.mjs mahjong` 直接进场，跳过菜单。
 *
 * 给两种场合用：
 *   · 想给某张桌单独做个快捷方式的用户；
 *   · 验收脚本要点验某一条分支（菜单是交互的，自动化点不了）。
 *
 * 只认白名单里的名字。写错了不静默回落到默认桌——那会让人以为
 * 自己进的是想要的桌，其实进了别的。
 */
function readShortcut() {
  const arg = process.argv[2];
  if (!arg) return null;

  const hit = findGame(arg);
  if (hit) return hit.id;

  console.error(`\n  [错误] 不认识的牌桌：${arg}`);
  console.error(`  可用：${TABLES.map((t) => t.id).join(' / ')}\n`);
  process.exit(EXIT_HANDLED);
}

/**
 * 打印菜单并等一个按键。
 *
 * @returns {Promise<string|null>} 选中的玩法 id；null 表示用户要退出
 */
function chooseTable() {
  console.log('');
  console.log('  ==================================');
  console.log('      赌 博 达 人   ·   进 场');
  console.log('  ==================================');
  for (const t of TABLES) console.log(`     [${t.key}]  ${t.label}`);
  console.log('     [Q]  退出');
  console.log('');

  return new Promise((done) => {
    const { stdin } = process;

    /*
     * 非交互环境（被脚本重定向、无头验收）直接用默认桌。
     *
     * 这种情况下 setRawMode 不存在，按键永远不会来，
     * 不早退就会永久挂住——自动化里表现为「启动脚本卡死」。
     */
    if (!stdin.isTTY) {
      console.log(`  非交互环境，直接进场：${labelOf(DEFAULT_GAME)}`);
      done(DEFAULT_GAME);
      return;
    }

    let left = COUNTDOWN;
    let finished = false;

    const timer = setInterval(() => {
      left -= 1;
      if (left > 0) {
        draw();
        return;
      }
      finish(DEFAULT_GAME);
    }, 1000);

    function draw() {
      // \r 回到行首就地重写，不刷屏；末尾补空格盖掉上一次的残留
      process.stdout.write(
        `\r  请选择牌桌（${left} 秒后默认进入${labelOf(DEFAULT_GAME)}）： `,
      );
    }

    function finish(id) {
      if (finished) return;
      finished = true;
      clearInterval(timer);
      stdin.off('data', onData);

      /*
       * 必须还原 raw mode 并停止读取，然后才能去起服务器。
       *
       * raw mode 下 Ctrl+C 不再由终端转成 SIGINT，而是作为普通字节
       * 送进 stdin。留着不还原的话，服务器跑起来之后 Ctrl+C 就停不掉。
       */
      stdin.setRawMode(false);
      stdin.pause();

      console.log('');
      done(id);
    }

    function onData(buf) {
      const ch = buf.toString('utf8');

      // raw mode 下 Ctrl+C 是 0x03 字节，得自己认
      if (ch === '\u0003' || ch.toLowerCase() === 'q') {
        finish(null);
        return;
      }

      // 回车 = 接受默认
      if (ch === '\r' || ch === '\n') {
        finish(DEFAULT_GAME);
        return;
      }

      const hit = findGame(ch);
      if (hit) finish(hit.id);
      // 其余按键忽略：倒计时继续跑，不打断
    }

    stdin.setRawMode(true);
    stdin.resume();
    stdin.on('data', onData);
    draw();
  });
}

/* ═════ 小工具 ═════ */

function labelOf(id) {
  return TABLES.find((t) => t.id === id)?.label ?? id;
}

/**
 * 报错后留住窗口。
 *
 * 不用 bat 的 pause：那会在 Node 已经打印过中文提示之后
 * 再叠一句英文的「请按任意键继续」，两次暂停很难看。
 */
function pause() {
  const { stdin } = process;
  if (!stdin.isTTY) return Promise.resolve();

  console.log('  按任意键关闭窗口……');
  return new Promise((done) => {
    stdin.setRawMode(true);
    stdin.resume();
    stdin.once('data', () => {
      stdin.setRawMode(false);
      stdin.pause();
      done();
    });
  });
}

/**
 * 设置窗口标题。
 *
 * bat 里的 title 只能写 ASCII（本文件开头解释过原因），
 * 中文标题改由这条 OSC 转义序列设置，conhost 与 Windows Terminal 都认。
 */
function setWindowTitle(text) {
  if (process.stdout.isTTY) process.stdout.write(`\u001b]0;${text}\u0007`);
}
