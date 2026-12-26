(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.ObentoPlaybackHistory = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const HISTORY_LIMIT = 50;

  function createPlaybackHistory() {
    const segments = [];
    let index = -1;

    function record(segment) {
      segments.length = index + 1;
      segments.push(segment);
      if (segments.length > HISTORY_LIMIT) segments.shift();
      index = segments.length - 1;
    }

    function previous() {
      if (index <= 0) return;
      return segments[--index];
    }

    function next() {
      if (index >= segments.length - 1) return;
      return segments[++index];
    }

    return { record, previous, next };
  }

  return { createPlaybackHistory };
});
