import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { createAudio } from '../js/mahjong/audio.js';

// 不发网络请求、不发声；专门验证状态重绘不会重播，以及过期解码与销毁。
test('独立音频：解锁、事件去重、音量、重开与销毁', async () => {
  const originalFetch = globalThis.fetch,
    originalWindow = globalThis.window;
  const manifest = JSON.parse(
    await readFile(new URL('../assets/mahjong/audio/manifest.json', import.meta.url), 'utf8'),
  );
  const loaded = [],
    started = [],
    contexts = [];
  class Context {
    constructor() {
      this.state = 'suspended';
      this.destination = {};
      contexts.push(this);
    }
    createGain() {
      return { gain: { value: 0 }, connect() {} };
    }
    resume() {
      this.state = 'running';
      return Promise.resolve();
    }
    close() {
      this.state = 'closed';
      return Promise.resolve();
    }
    decodeAudioData(buffer) {
      return Promise.resolve({ buffer });
    }
    createBufferSource() {
      const node = {
        connect() {},
        disconnect() {},
        start() {
          started.push(node);
        },
        stop() {
          node.stopped = true;
          node.onended?.();
        },
      };
      return node;
    }
  }
  globalThis.window = { AudioContext: Context };
  globalThis.fetch = async (url) => {
    loaded.push(String(url));
    return { ok: true, json: async () => manifest, arrayBuffer: async () => new ArrayBuffer(4) };
  };
  let audio;
  const flush = () => new Promise((r) => setImmediate(r));
  try {
    audio = createAudio();
    audio.unlock();
    assert.equal(audio.getDiagnostics().state, 'running');
    audio.consume([
      { id: 1, type: 'discard', player: 0 },
      { id: 2, type: 'pon', player: 1 },
    ]);
    await flush();
    assert.equal(started.length, 2, 'discard 落牌音改为3D触桌关键帧播放；pon 仍有副露音效和语音');
    assert.ok(loaded.some((u) => u.includes('/characters/katsura/voice/actions/pon.mp3')));
    audio.consume([
      { id: 1, type: 'discard', player: 0 },
      { id: 2, type: 'pon', player: 1 },
    ]);
    await flush();
    assert.equal(started.length, 2, '重绘不重播');
    audio.setVolume('voice', 0);
    audio.consume([{ id: 3, type: 'ron', player: 2 }]);
    await flush();
    assert.equal(started.length, 2, '静音不播放');
    audio.setVolume('voice', 0.8);
    audio.consume([{ id: 4, type: 'ron', player: 2 }]);
    audio.reset();
    await flush();
    assert.equal(started.length, 2, '重开前的异步加载不能再发声');
    assert.ok(started.every((n) => n.stopped));
    audio.consume([{ id: 1, type: 'tsumo', player: 3 }]);
    await flush();
    assert.equal(started.length, 3);
    assert.ok(loaded.some((u) => u.includes('/characters/takasugi/voice/actions/tsumo.mp3')));
    audio.dispose();
    await flush();
    assert.equal(contexts[0].state, 'closed');
    assert.ok(started[2].stopped);
    audio.unlock();
    assert.equal(contexts.length, 1, '已销毁音频不能重新建上下文');
  } finally {
    audio?.dispose();
    globalThis.fetch = originalFetch;
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
  }
});
