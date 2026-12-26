const test = require('node:test');
const { createCellStateStore } = require('../video-cell.js');
const { createPlaybackHistory } = require('../playback-history.js');
const getCellState = createCellStateStore(createPlaybackHistory);
const assert = require('node:assert/strict');
const { createSceneAssignment } = require('../scene-assignment.js');

function fixture() {
  const cells = [0, 1, 2, 3].map(index => ({
    dataset: { pinned: String(index === 0) },
    querySelector: selector => selector.includes(':not')
      ? { paused: true }
      : { _vi: index, _segKey: index + ':0' },
  }));
  const selections = [];
  const applied = [];
  const assignment = createSceneAssignment({
    getCellState,
    cells: () => cells,
    videoLibrary: { count: () => 10 },
    shuffleManager: {
      popSegment(keys, videos) {
        selections.push([[...keys], [...videos]]);
        const videoIndex = 5 + selections.length;
        return { videoIndex, key: videoIndex + ':0' };
      },
    },
    isExcluded: index => index === 4,
    applySegmentToCell: (...args) => applied.push(args),
    scheduleCellSwitch() {},
  });
  return { cells, selections, applied, ...assignment };
}

test('一括更新はピン留め、対象外の再生・先読み、同時に選んだシーンを予約する', () => {
  const { cells, selections, applied, assignRandomScenes } = fixture();
  getCellState(cells[3]).preparedSwitch = { layer: { _vi: 5, _segKey: '5:0' } };
  assignRandomScenes(cells.slice(0, 3));
  assert.deepEqual(applied.map(args => args[0]), cells.slice(1, 3));
  assert.deepEqual(selections, [
    [['0:0', '3:0', '5:0'], [0, 3, 5]],
    [['0:0', '3:0', '5:0', '6:0'], [0, 3, 5, 6]],
  ]);
});

test('先読みと個別切替で同じ予約を使い、除外済みの先読みは破棄する', () => {
  const { cells, selections, applied, prepareCell, assignRandomSceneToCell } = fixture();
  prepareCell(cells[1]);
  assert.equal(applied[0][2].prepare, true);
  let cancelled = false;
  getCellState(cells[1]).preparedSwitch = { layer: { _vi: 4 }, cancel() { cancelled = true; } };
  assignRandomSceneToCell(cells[1]);
  assert.equal(cancelled, true);
  assert.deepEqual(selections[0], [['0:0', '2:0', '3:0'], [0, 2, 3]]);
  assert.deepEqual(selections[1], selections[0]);
});
