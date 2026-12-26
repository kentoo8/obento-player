const test = require('node:test');
const assert = require('node:assert/strict');
const { createCellStateStore, createVideoCells } = require('../video-cell.js');
const { createPlaybackHistory } = require('../playback-history.js');
const { createPlaybackManager } = require('../playback-manager.js');

test('セル要素にプロパティを追加せず、履歴と切替状態をセルごとに保持する', () => {
  const getCellState = createCellStateStore(createPlaybackHistory);
  const first = Object.freeze({});
  const second = Object.freeze({});
  getCellState(first).switchTimer = 3;
  assert.equal(getCellState(first).switchTimer, 3);
  assert.equal(getCellState(second).switchTimer, null);
  assert.notEqual(getCellState(first).history, getCellState(second).history);
});

test('セル破棄で予約と読み込みを中止し、両レイヤーの動画と音声を解放する', () => {
  const getCellState = createCellStateStore(createPlaybackHistory);
  const cleared = [], released = [];
  const playbackManager = createPlaybackManager({ getCellState, clearTimer: id => cleared.push(id) });
  const { disposeCell } = createVideoCells({
    getCellState, playbackManager, audioManager: { release: video => released.push(video) },
  });
  const layers = [0, 1].map(() => ({
    src: 'video',
    pause() { this.paused = true; },
    hasAttribute(name) { return name in this; },
    removeAttribute(name) { delete this[name]; },
    load() { this.loaded = true; },
  }));
  const cell = { querySelectorAll: () => layers, remove() { this.removed = true; } };
  const pending = new AbortController();
  Object.assign(getCellState(cell), { prepareTimer: 0, switchTimer: 1, pendingSwitch: pending });
  disposeCell(cell);
  assert.deepEqual(cleared, [0, 1]);
  assert.ok(pending.signal.aborted);
  assert.deepEqual(released, layers);
  assert.ok(layers.every(video => video.paused && video.loaded && !video.src));
  assert.ok(cell.removed);
});
