(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.ObentoPlayback = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const PREPARE_MS = 1500;
  const FADE_MS = 800; // style.css の動画レイヤーの切替時間

  function createPlaybackManager(options) {
    const setTimer = options.setTimer || setTimeout;
    const clearTimer = options.clearTimer || clearTimeout;

    function schedule(cell, stagger = false) {
      cancel(cell);
      if (!options.isPlaying()) return;
      if (cell.dataset.pinned === 'true' || cell.classList.contains('focused') || cell.classList.contains('focus-hidden')) return;
      const interval = options.getInterval();
      const delay = stagger ? interval * (0.2 + options.random()) : interval;
      const delayMs = delay * 1000;
      if (options.prepareCell && delayMs > PREPARE_MS + FADE_MS) {
        cell._prepareTimer = setTimer(() => {
          cell._prepareTimer = null;
          if (cell._pendingSwitch) return;
          const preparing = Array.from(options.cells()).filter(c => c._preparedSwitch);
          if (preparing.length < 2) options.prepareCell(cell);
        }, delayMs - PREPARE_MS);
      }
      cell._switchTimer = setTimer(() => options.switchCell(cell), delayMs);
    }

    function cancel(cell) {
      if (cell._prepareTimer != null) clearTimer(cell._prepareTimer);
      cell._prepareTimer = null;
      cell._preparedSwitch?.cancel();
      if (cell._switchTimer == null) return;
      clearTimer(cell._switchTimer);
      cell._switchTimer = null;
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
