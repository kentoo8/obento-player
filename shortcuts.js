(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.ObentoShortcuts = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function bindShortcuts({
    document, hasVideos, togglePlay, shuffle, toggleFocus, toggleAudio,
    seekCellBy, adjustVolume, adjustSpeed,
  }) {
    const classes = document.body.classList;
    const clearAlt = () => classes.remove('alt-pressed');

    document.addEventListener('keydown', event => {
      if (event.key === 'Alt') classes.add('alt-pressed');
      if (event.target.tagName === 'INPUT' || event.target.tagName === 'SELECT') return;
      if (event.code === 'Space' && event.target.closest('.video-cell-reveal')) return;

      const focused = classes.contains('focus-mode');
      switch (event.code) {
        case 'Space':
          event.preventDefault();
          if (!hasVideos()) return;
          if (focused) document.querySelector('.video-cell.focused .cell-play-pause-btn')?.click();
          else togglePlay();
          break;
        case 'KeyS':
          if (hasVideos() && !focused) shuffle();
          break;
        case 'KeyF':
          toggleFocus();
          break;
        case 'KeyM':
          toggleAudio();
          break;
        case 'Escape':
          if (focused) document.querySelector('.video-cell.focused .cell-focus-btn')?.click();
          break;
        case 'ArrowUp':
        case 'ArrowDown':
          event.preventDefault();
          adjustVolume(event.code === 'ArrowUp' ? 0.05 : -0.05);
          break;
        case 'KeyP':
        case 'ArrowLeft':
        case 'ArrowRight': {
          const cell = document.querySelector('.video-cell:hover');
          if (!cell) return;
          event.preventDefault();
          if (event.code === 'KeyP') cell.querySelector('.cell-pin-btn')?.click();
          else seekCellBy(cell, event.code === 'ArrowLeft' ? -10 : 10);
          break;
        }
        default:
          if (['[', '［', ']', '］'].includes(event.key)) {
            event.preventDefault();
            adjustSpeed(event.key === '[' || event.key === '［' ? -1 : 1);
          }
      }
    });

    document.addEventListener('keyup', event => {
      if (event.key === 'Alt') clearAlt();
    });
    document.defaultView.addEventListener('blur', clearAlt);
    document.addEventListener('mousemove', event => classes.toggle('alt-pressed', event.altKey));
  }

  return { bindShortcuts };
});
