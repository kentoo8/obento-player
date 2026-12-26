const test = require('node:test');
const { createCellStateStore } = require('../video-cell.js');
const { createPlaybackHistory } = require('../playback-history.js');
const getCellState = createCellStateStore(createPlaybackHistory);
const assert = require('node:assert/strict');

const { createPlaybackManager } = require('../playback-manager.js');

function createCell({ pinned = false, focused = false } = {}) {
  return {
    dataset: { pinned: String(pinned) },
    classList: { contains: name => name === 'focused' && focused },
  };
}

test('再生中のセル切替を指定間隔で予約する', () => {
  const calls = [];
  const cell = createCell();
  const manager = createPlaybackManager({
    getCellState,
    isPlaying: () => true,
    getInterval: () => 10,
    random: () => 0.5,
    switchCell: selected => calls.push(selected),
    setTimer: (callback, delay) => { calls.push(delay); callback(); return 1; },
    clearTimer: () => {},
  });

  manager.schedule(cell);
  assert.equal(calls[0], 10000);
  assert.equal(calls[1], cell);
});

test('ピン留めとフォーカス中のセルは予約しない', () => {
  let scheduled = 0;
  const manager = createPlaybackManager({
    getCellState,
    isPlaying: () => true,
    getInterval: () => 10,
    random: () => 0,
    switchCell: () => {},
    setTimer: () => { scheduled++; },
    clearTimer: () => {},
  });

  manager.schedule(createCell({ pinned: true }));
  manager.schedule(createCell({ focused: true }));
  assert.equal(scheduled, 0);
});

test('cancelは予約を解除してセルからタイマーIDを除く', () => {
  const cleared = [];
  const cell = createCell();
  getCellState(cell).switchTimer = 42;
  const manager = createPlaybackManager({
    getCellState,
    cells: () => [cell],
    clearTimer: id => cleared.push(id),
  });

  manager.cancelAll();
  assert.deepEqual(cleared, [42]);
  assert.equal(getCellState(cell).switchTimer, null);
});

function scheduledCells(count) {
  const cells = Array.from({ length: count }, () => createCell());
  const timers = new Map();
  const switches = [];
  const manager = createPlaybackManager({
    getCellState,
    cells: () => cells,
    isPlaying: () => true,
    getInterval: () => 5,
    random: () => 0,
    setTimer: (callback, delay) => { timers.set(callback, delay); return callback; },
    clearTimer: callback => timers.delete(callback),
    prepareCell: cell => {
      getCellState(cell).preparedSwitch = { cancel() { getCellState(cell).preparedSwitch = null; } };
    },
    switchCell: cell => switches.push(cell),
  });
  function runAt(ms) {
    for (const [callback, delay] of timers) {
      if (ms !== delay) continue;
      timers.delete(callback);
      callback();
    }
  }
  return { manager, cells, timers, switches, runAt };
}

test('1.5秒前に最大2セルを先読みし、全セルの切替時刻は維持する', () => {
  const { manager, cells, switches, runAt } = scheduledCells(4);
  getCellState(cells[0]).pendingSwitch = new AbortController();
  for (const cell of cells) manager.schedule(cell);
  runAt(3500);
  assert.deepEqual(cells.map(c => !!getCellState(c).preparedSwitch), [false, true, true, false]);
  assert.equal(switches.length, 0);
  runAt(5000);
  assert.deepEqual(switches, cells);
});

test('再予約で先読みを破棄し、短い初回間隔では先読みを省く', () => {
  const { manager, cells, timers, runAt } = scheduledCells(2);
  manager.schedule(cells[0]);
  runAt(3500);
  assert.ok(getCellState(cells[0]).preparedSwitch);
  manager.schedule(cells[0], true);
  assert.equal(getCellState(cells[0]).preparedSwitch, null);
  assert.deepEqual([...timers.values()], [1000]);
  manager.schedule(cells[1]);
  manager.cancelAll();
  assert.equal(timers.size, 0);
});
