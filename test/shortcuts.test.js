const test = require('node:test');
const assert = require('node:assert/strict');
const { bindShortcuts } = require('../shortcuts.js');

function fixture({ focused = false, hovered = false, videos = true } = {}) {
  const actions = [];
  const events = {};
  const classes = new Set(focused ? ['focus-mode'] : []);
  const button = name => ({ click: () => actions.push(name) });
  const document = {
    body: { classList: {
      contains: name => classes.has(name),
      add: name => classes.add(name),
      remove: name => classes.delete(name),
      toggle: (name, on) => on ? classes.add(name) : classes.delete(name),
    } },
    addEventListener(type, callback) { events[type] = callback; },
    querySelector(selector) {
      if (selector === '.video-cell:hover') return hovered ? { querySelector: button } : null;
      return button(selector);
    },
  };
  document.defaultView = { addEventListener: document.addEventListener };
  bindShortcuts({
    document, hasVideos: () => videos,
    togglePlay: () => actions.push('play'), shuffle: () => actions.push('shuffle'),
    toggleFocus: () => actions.push('focus'), toggleAudio: () => actions.push('audio'),
    seekCellBy: (_, seconds) => actions.push(seconds),
    adjustVolume: delta => actions.push(delta), adjustSpeed: direction => actions.push(direction),
  });
  function press(code, key = code, tagName = 'BODY', reveal = false) {
    let prevented = false;
    events.keydown({ code, key, target: { tagName, closest: () => reveal }, preventDefault() { prevented = true; } });
    return prevented;
  }
  return { actions, events, classes, press };
}

test('入力欄とFinder表示ボタンの標準操作を維持する', () => {
  const { actions, press } = fixture();
  assert.equal(press('ArrowLeft', 'ArrowLeft', 'INPUT'), false);
  assert.equal(press('Space', ' ', 'SELECT'), false);
  assert.equal(press('Space', ' ', 'BUTTON', true), false);
  assert.deepEqual(actions, []);
});

test('単体フォーカス時は対象セルだけを操作し、全体シャッフルを抑止する', () => {
  const { actions, press } = fixture({ focused: true });
  press('Space');
  press('KeyS');
  press('Escape');
  assert.deepEqual(actions, ['.video-cell.focused .cell-play-pause-btn', '.video-cell.focused .cell-focus-btn']);
});

test('全体操作、音量と速度の増減、ホバー時のシークとピン留めを振り分ける', () => {
  const { actions, press } = fixture({ hovered: true });
  for (const code of ['Space', 'KeyS', 'KeyF', 'KeyM', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyP']) press(code);
  press('BracketLeft', '［');
  press('BracketRight', ']');
  assert.deepEqual(actions, ['play', 'shuffle', 'focus', 'audio', 0.05, -0.05, -10, 10, '.cell-pin-btn', -1, 1]);
});

test('動画がない時は再生せず、ウィンドウを離れたらAlt表示を解除する', () => {
  const { actions, events, classes, press } = fixture({ videos: false });
  press('Space');
  press('KeyS');
  assert.equal(press('ArrowRight'), false);
  assert.deepEqual(actions, []);
  press('AltLeft', 'Alt');
  assert.ok(classes.has('alt-pressed'));
  events.blur();
  assert.ok(!classes.has('alt-pressed'));
});
