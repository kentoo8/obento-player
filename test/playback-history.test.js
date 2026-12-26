const test = require('node:test');
const assert = require('node:assert/strict');

const { createPlaybackHistory } = require('../playback-history.js');

test('空の履歴や先頭・末尾では現在位置を変えず、移動先がないことを返す', () => {
  const history = createPlaybackHistory();
  assert.equal(history.previous(), undefined);
  assert.equal(history.next(), undefined);
  const first = { videoIndex: 0, startTime: 10 };
  const second = { videoIndex: 0, startTime: 20 };
  history.record(first);
  history.record(second);
  assert.equal(history.next(), undefined);
  assert.equal(history.previous(), first);
  assert.equal(history.previous(), undefined);
  assert.equal(history.next(), second);
});

test('戻ってから記録すると、その先の履歴だけを置き換える', () => {
  const history = createPlaybackHistory();
  const segments = [0, 1, 2, 3, 4].map(videoIndex => ({ videoIndex }));
  segments.slice(0, 4).forEach(history.record);
  history.previous();
  history.previous();
  history.record(segments[4]);
  assert.equal(history.next(), undefined);
  assert.equal(history.previous(), segments[1]);
  assert.equal(history.previous(), segments[0]);
  assert.equal(history.next(), segments[1]);
  assert.equal(history.next(), segments[4]);
  assert.equal(history.next(), undefined);
});

test('セルごとに直近50件を保持する', () => {
  const history = createPlaybackHistory();
  const other = createPlaybackHistory();
  for (let i = 0; i < 55; i++) history.record({ videoIndex: i });
  other.record({ videoIndex: 99 });
  assert.equal(other.previous(), undefined);
  for (let i = 53; i >= 5; i--) assert.equal(history.previous().videoIndex, i);
  assert.equal(history.previous(), undefined);
  assert.equal(history.next().videoIndex, 6);
});

test('最低解像度未満の履歴を両方向で飛ばし、解除後は再び選べる', () => {
  let filtered = true;
  const history = createPlaybackHistory(index => filtered && index === 1);
  for (const videoIndex of [0, 1, 2]) history.record({ videoIndex });
  assert.equal(history.previous().videoIndex, 0);
  assert.equal(history.next().videoIndex, 2);
  filtered = false;
  assert.equal(history.previous().videoIndex, 1);
});
