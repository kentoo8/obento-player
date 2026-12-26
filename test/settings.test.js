const test = require('node:test');
const assert = require('node:assert/strict');

const { DEFAULTS, loadSettings, saveSetting } = require('../settings.js');

function createStorage(initialValues = {}) {
  const values = new Map(Object.entries(initialValues));
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    value: key => values.get(key),
  };
}

test('保存値がない場合は既定値を返す', () => {
  assert.deepEqual(loadSettings(createStorage()), DEFAULTS);
});

test('許可された保存値を復元する', () => {
  const storage = createStorage({
    mvp_gridCount: '8',
    mvp_interval: '45',
    mvp_autoRotateDegree: '270',
    mvp_playbackSpeed: '1.25',
  });

  assert.deepEqual(loadSettings(storage), {
    minResolution: 0,
    gridCount: 8,
    interval: 45,
    autoRotateDegree: 270,
    playbackSpeed: 1.25,
  });
});

test('不正な保存値は既定値へ戻す', () => {
  const storage = createStorage({
    mvp_minResolution: '900',
    mvp_gridCount: '3',
    mvp_interval: '12',
    mvp_autoRotateDegree: '180',
    mvp_playbackSpeed: '1.25x',
  });

  assert.deepEqual(loadSettings(storage), DEFAULTS);
});

test('設定名に対応するキーへ文字列として保存する', () => {
  const storage = createStorage();
  saveSetting(storage, 'interval', 30);
  saveSetting(storage, 'playbackSpeed', 1.25);
  assert.equal(storage.value('mvp_interval'), '30');
  assert.equal(storage.value('mvp_playbackSpeed'), '1.25');
});

test('未知の設定名は保存しない', () => {
  assert.throws(() => saveSetting(createStorage(), 'unknown', 1), /Unknown setting/);
});

test('動画の追加前に保存した最低解像度と制限解除を次回も復元する', () => {
  const storage = createStorage();
  for (const minimum of [720, 1080, 1440, 2160, 0]) {
    saveSetting(storage, 'minResolution', minimum);
    assert.equal(loadSettings(storage).minResolution, minimum);
  }
});
