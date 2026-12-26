const test = require('node:test');
const { createCellStateStore } = require('../video-cell.js');
const { createPlaybackHistory } = require('../playback-history.js');
const getCellState = createCellStateStore(createPlaybackHistory);
const assert = require('node:assert/strict');
const { createSceneTransition } = require('../scene-transition.js');

function fixture() {
  const history = [], returned = [], errors = [], shown = [];
  const timers = new Map();
  const layers = [true, false].map(active => Object.assign(new EventTarget(), {
    classList: {
      add() { active = true; },
      remove() { active = false; },
      contains() { return active; },
    },
    duration: 60, paused: !active, readyState: 3, HAVE_FUTURE_DATA: 3,
    pause() { this.paused = true; },
    async play() { this.paused = false; },
    removeAttribute() { delete this.src; },
    load() {},
    emit(type) { this.dispatchEvent(new Event(type)); },
  }));
  const cell = {
    classList: { contains: () => false, add() {}, remove() {} },
    querySelectorAll: () => layers,
    querySelector: () => layers.find(layer => layer.classList.contains('active')),
  };
  getCellState(cell).history.record = seg => history.push(seg.videoIndex);
  getCellState(cell).updatePlaybackControls = (_, name) => shown.push(name);
  const apply = createSceneTransition({
    getCellState,
    state: { blacklistedVideos: new Set(), isPlaying: true, playbackSpeed: 1 },
    videoLibrary: { get: index => ({ url: String(index), file: { name: String(index) } }) },
    shuffleManager: { returnSegment: seg => returned.push(seg.videoIndex) },
    applyAudioState() {}, updateVideoOrientation() {}, applyRotationToLayer() {},
    onError: (_, index, active) => errors.push([index, active]),
    fadeMs: 800,
    setTimer(callback, delay) { timers.set(callback, delay); return callback; },
    clearTimer: id => timers.delete(id),
    requestFrame: callback => callback(),
  });
  const start = (videoIndex, options) => apply(cell, { videoIndex, startTime: 15, key: videoIndex + ':15' }, options);
  return { cell, start, history, shown, errors, returned, timers, active: layers[0], next: layers[1] };
}

test('シーク完了と再生準備を両方待ち、履歴更新後に旧レイヤーを停止する', () => {
  const { cell, start, next, active, timers, history } = fixture();
  start(1, { prepare: true });
  getCellState(cell).preparedSwitch.activate();
  next.seeking = true;
  next.emit('loadedmetadata');
  assert.equal(next.currentTime, 15);
  next.emit('canplay');
  next.seeking = false;
  next.readyState = 2;
  next.emit('seeked');
  assert.equal(cell.querySelector(), active);
  next.readyState = 3;
  next.emit('canplay');
  next.emit('seeked');
  assert.deepEqual(history, [1]);
  assert.equal(cell.querySelector(), next);
  assert.equal(active.paused, false);
  assert.deepEqual([...timers.values()], [800]);
  for (const callback of timers.keys()) callback();
  assert.equal(active.paused, true);
});

test('先読みが先に完了しても切替時刻までは表示せず、連続切替で古い停止予約を解除する', () => {
  const { cell, start, next, active, timers, shown, history } = fixture();
  start(1, { prepare: true });
  next.emit('loadedmetadata');
  assert.deepEqual(shown, []);
  getCellState(cell).preparedSwitch.activate();
  assert.deepEqual(shown, ['1']);
  start(2, { immediate: true, storeInHistory: false });
  active.emit('loadedmetadata');
  assert.equal(timers.size, 0);
  assert.equal(next.paused, true);
  assert.deepEqual(shown, ['1', '2']);
  assert.deepEqual(history, [1]);
});

test('先読み中止で候補を一度だけ戻し、上書きされた読み込みは履歴に残さない', () => {
  const { cell, start, next, history, returned } = fixture();
  start(1, { prepare: true });
  const prepared = getCellState(cell).preparedSwitch;
  start(2);
  prepared.cancel();
  prepared.activate();
  start(3);
  next.emit('loadedmetadata');
  assert.deepEqual(returned, [1]);
  assert.deepEqual(history, [3]);
});

test('先読み失敗と切替時の失敗を区別し、どちらも現在の映像を維持する', () => {
  const { cell, start, next, active, errors, history } = fixture();
  start(1, { prepare: true });
  next.emit('error');
  assert.equal(getCellState(cell).preparedSwitch, null);
  start(2);
  next.emit('error');
  next.emit('loadedmetadata');
  assert.equal(getCellState(cell).pendingSwitch, null);
  assert.equal(cell.querySelector(), active);
  assert.deepEqual(history, []);
  assert.deepEqual(errors, [[1, false], [2, true]]);
});
