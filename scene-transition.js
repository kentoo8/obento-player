(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.ObentoSceneTransition = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function createSceneTransition({
    getCellState, state, videoLibrary, shuffleManager, applyAudioState, updateVideoOrientation,
    applyRotationToLayer, onError, fadeMs, setTimer = setTimeout, clearTimer = clearTimeout,
    requestFrame = callback => requestAnimationFrame(callback),
  }) {
    function switchLayers(cell, activeLayer, nextLayer, immediate) {
      if (immediate) cell.classList.add('immediate-switch');
      activeLayer?.classList.remove('active');
      nextLayer.classList.add('active');

      if (activeLayer) {
        const stopPrevious = () => {
          activeLayer.pause();
          activeLayer._segKey = null;
        };
        if (immediate) stopPrevious();
        else activeLayer._fadeOutTimer = setTimer(stopPrevious, fadeMs);
      }
      if (immediate) {
        requestFrame(() => requestFrame(() => cell.classList.remove('immediate-switch')));
      }
    }

    function applySegmentToCell(cell, seg, { storeInHistory = true, immediate = false, playIndividually = false, prepare = false } = {}) {
      if (state.blacklistedVideos.has(seg.videoIndex)) return;
      const cellState = getCellState(cell);
      cellState.preparedSwitch?.cancel();
      const layers = cell.querySelectorAll('.video-layer');
      const activeLayer = cell.querySelector('.video-layer.active');
      const nextLayer = Array.from(layers).find(v => v !== activeLayer) || layers[0];

      const chosen = videoLibrary.get(seg.videoIndex);
      if (!chosen) return;

      cellState.pendingSwitch?.abort();
      const pendingSwitch = new AbortController();
      let activated = !prepare;
      let seekStarted = false;
      if (prepare) {
        cellState.preparedSwitch = {
          layer: nextLayer,
          activate() {
            if (activated || signal.aborted) return;
            cellState.preparedSwitch = null;
            cellState.pendingSwitch = pendingSwitch;
            activated = true;
            showReadySegment();
          },
          cancel() {
            if (activated || signal.aborted) return;
            cellState.preparedSwitch = null;
            pendingSwitch.abort();
            nextLayer.removeAttribute('src');
            nextLayer.load();
            nextLayer._segKey = null;
            shuffleManager.returnSegment(seg);
          },
        };
      } else {
        cellState.pendingSwitch = pendingSwitch;
      }
      const { signal } = pendingSwitch;
      clearTimer(nextLayer._fadeOutTimer);
      nextLayer.pause();
      nextLayer._vi = seg.videoIndex;
      nextLayer._segKey = seg.key;
      nextLayer._autoGain = 1;
      applyAudioState(nextLayer, nextLayer.muted);

      function finishLoading() {
        pendingSwitch.abort();
        cellState.pendingSwitch = null;
        cellState.preparedSwitch = null;
      }

      function seekToSegment() {
        seekStarted = true;
        let targetTime = seg.startTime;
        if (seg.isUnknown && nextLayer.duration > 0) {
          targetTime = Math.random() * Math.max(0, nextLayer.duration - 2);
          seg.startTime = targetTime;
          seg.isUnknown = false;
        }

        targetTime = Math.min(targetTime, Math.max(0, (nextLayer.duration || 0) - 1));
        if (Number.isFinite(targetTime) && nextLayer.currentTime !== targetTime) {
          nextLayer.currentTime = targetTime;
        }
        nextLayer.addEventListener('canplay', showReadySegment, { signal });
        nextLayer.addEventListener('seeked', showReadySegment, { signal });
        showReadySegment();
      }

      function showReadySegment() {
        if (!activated || !seekStarted || signal.aborted) return;
        if (nextLayer.seeking || nextLayer.readyState < nextLayer.HAVE_FUTURE_DATA) return;
        finishLoading();
        if (state.blacklistedVideos.has(seg.videoIndex)) return;

        if (storeInHistory) cellState.history.record(seg);

        nextLayer.playbackRate = state.playbackSpeed;
        updateVideoOrientation(seg.videoIndex, nextLayer.videoWidth, nextLayer.videoHeight);
        applyRotationToLayer(nextLayer);
        if ((state.isPlaying || playIndividually) && !cell.classList.contains('focus-hidden')) {
          nextLayer.play().catch(() => {});
        }

        switchLayers(cell, activeLayer, nextLayer, immediate);
        cellState.updatePlaybackControls(nextLayer, chosen.file.name);
      }

      nextLayer.addEventListener('loadedmetadata', seekToSegment, { once: true, signal });
      nextLayer.addEventListener('error', () => {
        finishLoading();
        onError(cell, seg.videoIndex, activated, playIndividually);
      }, { once: true, signal });
      nextLayer.src = chosen.url;
    }

    return applySegmentToCell;
  }

  return { createSceneTransition };
});
