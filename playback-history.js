(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.ObentoPlaybackHistory = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const HISTORY_LIMIT = 50;

  function createPlaybackHistory(isExcluded = () => false) {
    const segments = [];
    let index = -1;

    function record(segment) {
      segments.length = index + 1;
      segments.push(segment);
      if (segments.length > HISTORY_LIMIT) segments.shift();
      index = segments.length - 1;
    }

    function move(direction) {
      for (let i = index + direction; i >= 0 && i < segments.length; i += direction) {
        if (isExcluded(segments[i].videoIndex)) continue;
        index = i;
        return segments[i];
      }
    }

    return { record, previous: () => move(-1), next: () => move(1) };
  }

  return { createPlaybackHistory };
});
