const test = require('node:test');
const assert = require('node:assert/strict');

const { createShuffleManager } = require('../shuffle-manager.js');

function managerFor(durations, excluded = new Set(), random = () => 0) {
  return createShuffleManager({
    getVideoCount: () => durations.length,
    getDuration: index => durations[index],
    getInterval: () => 10,
    isExcluded: index => excluded.has(index),
    random,
  });
}

test('一括追加では未選択の候補と新しい動画を一度だけシャッフルする', () => {
  let calls = 0;
  const durations = [30, 30, 30];
  const manager = managerFor(durations, new Set(), () => {
    calls++;
    return 0;
  });
  manager.addVideos([0, 1, 2]);
  const played = manager.popSegment().videoIndex;

  durations.push(30, 30, 30);
  calls = 0;
  manager.addVideos([3, 4, 5]);
  assert.equal(calls, 4); // 残り2本と追加3本を並べ替える乱数の回数
  manager.addVideos([]);
  assert.equal(calls, 4);

  const remaining = Array.from({ length: 5 }, () => manager.popSegment().videoIndex);
  assert.deepEqual(remaining.sort(), [0, 1, 2, 3, 4, 5].filter(index => index !== played));
});

test('動画の長さに関係なく一巡ごとの選択回数が等しい', () => {
  const manager = managerFor([30, 300, 3000]);
  const counts = [0, 0, 0];

  for (let i = 0; i < 300; i++) {
    counts[manager.popSegment().videoIndex]++;
  }

  assert.deepEqual(counts, [100, 100, 100]);
});

test('除外動画を候補に含めない', () => {
  const manager = managerFor([30, 30, 30], new Set([1]));
  const selected = Array.from({ length: 20 }, () => manager.popSegment().videoIndex);

  assert.equal(selected.includes(1), false);
});

test('すべての動画が除外された場合は候補なしを返す', () => {
  const manager = managerFor([30, 30], new Set([0, 1]));
  assert.equal(manager.popSegment(), null);
});

test('可能な場合は表示中の動画を避ける', () => {
  const manager = managerFor([30, 30, 30]);
  const scene = manager.popSegment(new Set(), new Set([0, 1]));

  assert.equal(scene.videoIndex, 2);
});

test('デッキから選べる間は全動画を走査せず、表示中の候補しか残らないときだけ補充する', () => {
  let scans = 0;
  const manager = createShuffleManager({
    getVideoCount: () => { scans++; return 3; },
    getDuration: () => 30,
    getInterval: () => 10,
    isExcluded: () => false,
    random: () => 0,
  });
  manager.addVideos([0, 1, 2]);
  const active = new Set([0, 1]);
  assert.equal(manager.popSegment(new Set(), active).videoIndex, 2);
  assert.equal(scans, 0);
  assert.equal(manager.popSegment(new Set(), active).videoIndex, 2);
  assert.equal(scans, 1);
});

test('動画内の全シーンを使うまで同じシーンを繰り返さない', () => {
  const manager = managerFor([30]);
  const keys = Array.from({ length: 3 }, () => manager.popSegment().key);

  assert.equal(new Set(keys).size, 3);
});

test('リセット後も再利用できる', () => {
  const manager = managerFor([30, 30]);
  manager.popSegment();
  manager.reset();

  assert.doesNotThrow(() => manager.popSegment());
});

test('取り消した先読みを候補に戻し、除外済みの動画は復活させない', () => {
  const excluded = new Set();
  const manager = managerFor([30, 30], excluded);
  const scene = manager.popSegment();
  manager.returnSegment(scene);
  assert.deepEqual(manager.popSegment(), scene);
  excluded.add(scene.videoIndex);
  manager.rebuild();
  manager.returnSegment(scene);
  assert.notEqual(manager.popSegment().videoIndex, scene.videoIndex);
});
