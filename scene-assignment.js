(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.ObentoSceneAssignment = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function createSceneAssignment({ getCellState, cells, videoLibrary, shuffleManager, isExcluded, applySegmentToCell, scheduleCellSwitch }) {
    function selectFor(targets) {
      const keys = new Set();
      const videos = new Set();

      function reserve(layer) {
        if (!layer?._segKey) return;
        keys.add(layer._segKey);
        videos.add(layer._vi);
      }

      for (const cell of cells()) {
        if (targets.has(cell)) continue;
        reserve(cell.querySelector('.video-layer.active'));
        reserve(getCellState(cell).preparedSwitch?.layer);
      }

      return function select() {
        const segment = shuffleManager.popSegment(keys, videos);
        if (segment) {
          keys.add(segment.key);
          videos.add(segment.videoIndex);
        }
        return segment;
      };
    }

    function assignRandomScenes(targetCells = cells()) {
      if (!videoLibrary.count()) return;
      const targets = new Set();
      for (const cell of targetCells) {
        if (cell.dataset.pinned === 'true') continue;
        getCellState(cell).preparedSwitch?.cancel();
        targets.add(cell);
      }
      const select = selectFor(targets);
      for (const cell of targets) {
        const segment = select();
        if (!segment) continue;
        applySegmentToCell(cell, segment);
        scheduleCellSwitch(cell, true);
      }
    }

    function selectRandomScene(cell) {
      if (videoLibrary.count()) return selectFor(new Set([cell]))();
    }

    function prepareCell(cell) {
      const standby = cell.querySelector('.video-layer:not(.active)');
      if (!standby?.paused) return;
      const seg = selectRandomScene(cell);
      if (seg) applySegmentToCell(cell, seg, { prepare: true });
    }

    function assignRandomSceneToCell(cell, immediate = false) {
      const prepared = getCellState(cell).preparedSwitch;
      if (prepared && !immediate && !isExcluded(prepared.layer._vi)) {
        prepared.activate();
        scheduleCellSwitch(cell);
        return;
      }
      prepared?.cancel();
      const seg = selectRandomScene(cell);
      if (!seg) return;
      applySegmentToCell(cell, seg, { immediate });
      scheduleCellSwitch(cell, false);
    }

    return { assignRandomScenes, assignRandomSceneToCell, prepareCell };
  }

  return { createSceneAssignment };
});
