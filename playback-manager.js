(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.ObentoPlayback = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const PREPARE_MS = 1500;
  const FADE_MS = 800; // style.css の動画レイヤーの切替時間

  function createPlaybackManager(options) {
    const { getCellState } = options;
    const setTimer = options.setTimer || setTimeout;
    const clearTimer = options.clearTimer || clearTimeout;

    function schedule(cell, stagger = false) {
      cancel(cell);
      if (!options.isPlaying()) return;
      if (cell.dataset.pinned === 'true' || cell.classList.contains('focused') || cell.classList.contains('focus-hidden')) return;
      const cellState = getCellState(cell);
      const interval = options.getInterval();
      const delay = stagger ? interval * (0.2 + options.random()) : interval;
      const delayMs = delay * 1000;
      if (options.prepareCell && delayMs > PREPARE_MS + FADE_MS) {
        cellState.prepareTimer = setTimer(() => {
          cellState.prepareTimer = null;
          if (cellState.pendingSwitch) return;
          const preparing = Array.from(options.cells()).filter(c => getCellState(c).preparedSwitch);
          if (preparing.length < 2) options.prepareCell(cell);
        }, delayMs - PREPARE_MS);
      }
      cellState.switchTimer = setTimer(() => options.switchCell(cell), delayMs);
    }

    function cancel(cell) {
      const cellState = getCellState(cell);
      if (cellState.prepareTimer != null) clearTimer(cellState.prepareTimer);
      cellState.prepareTimer = null;
      cellState.preparedSwitch?.cancel();
      if (cellState.switchTimer == null) return;
      clearTimer(cellState.switchTimer);
      cellState.switchTimer = null;
    }

    function cancelAll() {
      options.cells().forEach(cancel);
    }

    function toggle() {
      const nextPlaying = !options.isPlaying();
      options.setPlaying(nextPlaying);
      if (nextPlaying) {
        options.activeVideos().forEach(video => video.play().catch(() => {}));
        options.cells().forEach(cell => schedule(cell, true));
      } else {
        options.allVideos().forEach(video => video.pause());
        cancelAll();
      }
      options.renderPlaying(nextPlaying);
    }

    return { cancel, cancelAll, schedule, toggle };
  }

  return { createPlaybackManager, FADE_MS };
});
