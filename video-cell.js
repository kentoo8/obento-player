(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.ObentoVideoCell = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function createCellStateStore(createPlaybackHistory) {
    const states = new WeakMap();
    return function getCellState(cell) {
      if (!states.has(cell)) {
        states.set(cell, {
          history: createPlaybackHistory(),
          preparedSwitch: null,
          pendingSwitch: null,
          prepareTimer: null,
          switchTimer: null,
          updatePlaybackControls: null,
        });
      }
      return states.get(cell);
    };
  }

  function createVideoCells({
    document, desktop, videoGrid, state, getCellState, formatTime,
    audioManager, playbackManager, videoLibrary, shuffleManager,
    switchFocusedVideo, assignRandomSceneToCell, applySegmentToCell,
    setAudioState, syncAudio, showFeedbackToast,
  }) {
    const scheduleCellSwitch = playbackManager.schedule;
    const { apply: applyAudioState, initialize: initWebAudioForVideo,
      resume: resumeAudioContext, start: startAutoLeveling } = audioManager;

    function disposeCell(cell) {
      playbackManager.cancel(cell);
      getCellState(cell).pendingSwitch?.abort();
      cell.querySelectorAll('.video-layer').forEach(video => {
        clearTimeout(video._fadeOutTimer);
        video.pause();
        audioManager.release(video);
        if (video.hasAttribute('src')) {
          video.removeAttribute('src');
          video.load();
        }
      });
      cell.remove();
    }

    function seekCellBy(cell, seconds) {
      const activeLayer = cell.querySelector('.video-layer.active');
      if (!activeLayer) return;

      const targetTime = activeLayer.currentTime + seconds;
      activeLayer.currentTime = seconds < 0
        ? Math.max(0, targetTime)
        : Math.min(activeLayer.duration || 0, targetTime);
      if (state.isPlaying) scheduleCellSwitch(cell, false);
    }

    function createVideoCell(index) {
      const cell = document.createElement('div');
      cell.className = 'video-cell';
      cell.dataset.index = index;
      cell.dataset.muted = state.isAudioOn ? "false" : "true";
      cell.dataset.pinned = "false";

      const cellState = getCellState(cell);
      const seekBar = document.createElement('input');
      seekBar.type = 'range';
      seekBar.className = 'video-cell-seek';
      seekBar.min = '0';
      seekBar.max = '0';
      seekBar.step = 'any';
      seekBar.disabled = true;
      seekBar.setAttribute('aria-label', `動画 ${index + 1} の再生位置`);

      function updatePosition(video) {
        const canSeek = Number.isFinite(video.duration) && video.duration > 0 && !video.error;
        const duration = canSeek ? video.duration : 0;
        const position = canSeek ? video.currentTime : 0;
        const time = formatTime(position) + ' / ' + formatTime(duration);
        const disabled = !canSeek;
        if (seekBar.disabled !== disabled) seekBar.disabled = disabled;
        if (seekBar.max !== String(duration)) seekBar.max = String(duration);
        seekBar.value = String(position);
        if (timeElement.textContent !== time) {
          seekBar.setAttribute('aria-valuetext', time);
          timeElement.textContent = time;
        }
      }

      function setupLayer(isActive) {
        const video = document.createElement('video');
        video.className = isActive ? 'video-layer active' : 'video-layer';

        // 初期ミュート状態の決定
        const cellIndex = parseInt(cell.dataset.index, 10);
        let shouldMute = !state.isAudioOn;
        if (state.soloCellIndex !== null) {
          shouldMute = (state.soloCellIndex !== cellIndex);
        }

        video.loop = false;
        video.playsInline = true;
        video.preload = 'auto';
        applyAudioState(video, shouldMute);
        cell.appendChild(video);

        video.addEventListener('play', () => {
          if (cell.isConnected) initWebAudioForVideo(video);
        }, { once: true });

        video.addEventListener('click', () => {
          if (document.defaultView.matchMedia('(hover: none)').matches) {
            cell.classList.toggle('show-touch-controls');
          }
        });

        ['timeupdate', 'durationchange', 'emptied', 'error'].forEach(event => {
          video.addEventListener(event, () => {
            if (video.classList.contains('active')) updatePosition(video);
          });
        });

        video.addEventListener('ended', () => {
          if (!cell.isConnected || !video.classList.contains('active') || cellState.pendingSwitch) return;
          if (cell.classList.contains('focused')) {
            switchFocusedVideo(cell, 1, { playIndividually: !state.isPlaying });
          } else if (cell.dataset.pinned === "true") {
            video.currentTime = 0;
            video.play().catch(() => {});
          } else {
            assignRandomSceneToCell(cell);
          }
        });

        video.addEventListener('play', () => {
          const activeLayer = cell.querySelector('.video-layer.active');
          if (activeLayer === video) updateCellPlayPauseIcon();
        });

        video.addEventListener('pause', () => {
          const activeLayer = cell.querySelector('.video-layer.active');
          if (activeLayer === video) updateCellPlayPauseIcon();
        });

        video.addEventListener('error', () => {
          if (!cell.isConnected || !video.classList.contains('active') || video._vi === undefined) return;
          const failedIndex = video._vi;
          state.blacklistedVideos.add(failedIndex);
          shuffleManager.rebuild();
          if (state.blacklistedVideos.size < videoLibrary.count()) {
            if (cell.classList.contains('focused')) {
              switchFocusedVideo(cell, 1);
            } else {
              assignRandomSceneToCell(cell, true);
            }
          } else {
            video.pause();
          }
        });

        return video;
      }

      function updateCellPlayPauseIcon() {
        const btn = cell.querySelector('.cell-play-pause-btn');
        if (!btn) return;
        const activeLayer = cell.querySelector('.video-layer.active');
        if (activeLayer) {
          const isPaused = activeLayer.paused;
          btn.setAttribute('aria-label', isPaused ? 'このセルを再生' : 'このセルを一時停止');
          btn.setAttribute('aria-pressed', String(!isPaused));
          if (activeLayer.paused) {
            btn.innerHTML = `<svg viewBox="0 0 24 24" fill="currentColor"><polygon points="5,3 19,12 5,21"/></svg>`;
          } else {
            btn.innerHTML = `<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>`;
          }
        }
      }

      cellState.updatePlaybackControls = (video, fileName) => {
        const videoName = cell.querySelector('.video-cell-name');
        videoName.textContent = fileName;
        const revealButton = videoName.closest('.video-cell-reveal');
        if (revealButton) {
          revealButton.hidden = false;
          revealButton.title = fileName;
          revealButton.setAttribute('aria-label', `${fileName} をFinderで表示`);
        }
        updateCellPlayPauseIcon();
        updatePosition(video);
      };

      setupLayer(true);
      setupLayer(false);

      // Overlay
      const overlay = document.createElement('div');
      overlay.className = 'video-cell-overlay';
      overlay.innerHTML = `
        <div class="video-cell-top-bar">
          <div class="video-cell-header">
            ${desktop ? `
              <button type="button" class="video-cell-reveal" hidden>
                <span class="video-cell-name"></span>
              </button>` : '<span class="video-cell-name"></span>'}
          </div>
        </div>
        <div class="video-cell-controls-panel">
          <div class="inline-seek-controls">
            <button class="small-seek-btn prev-vid-btn" title="前の動画"><svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="19 20 9 12 19 4 19 20"></polygon><line x1="5" y1="19" x2="5" y2="5"></line></svg></button>
            <button class="small-seek-btn rew-btn" title="10秒戻る"><svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><polygon points="11 19 2 12 11 5 11 19"></polygon><polygon points="22 19 13 12 22 5 22 19"></polygon></svg></button>
            <button class="small-seek-btn cell-play-pause-btn" title="再生 / 一時停止">${state.isPlaying ? '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>' : '<svg viewBox="0 0 24 24" fill="currentColor"><polygon points="5,3 19,12 5,21"/></svg>'}</button>
            <button class="small-seek-btn fwd-btn" title="10秒進む"><svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><polygon points="13 19 22 12 13 5 13 19"></polygon><polygon points="2 19 11 12 2 5 2 19"></polygon></svg></button>
            <button class="small-seek-btn next-vid-btn" title="次の動画"><svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="5 4 15 12 5 20 5 4"></polygon><line x1="19" y1="5" x2="19" y2="19"></line></svg></button>

            <button class="small-seek-btn cell-mute-btn control-group-spacer" title="ソロ再生（この動画のみ音を出す）">${state.isAudioOn ? unmuteIconSVG() : muteIconSVG()}</button>
            <button class="small-seek-btn cell-focus-btn" title="単体フォーカス">${focusIconSVG()}</button>

            <div class="alt-only-wrapper">
              <button class="small-seek-btn cell-pin-btn" title="ピン留め (Alt+ホバーで表示)">${pinIconSVG()}</button>
            </div>
            <div class="alt-only-wrapper control-group-spacer">
              <button class="small-seek-btn cell-skip-btn" title="この動画をリストから除外する (Alt+ホバーで表示)">${skipIconSVG()}</button>
            </div>
          </div>
          <span class="video-cell-time"></span>
        </div>
      `;
      cell.appendChild(overlay);
      const revealButton = overlay.querySelector('.video-cell-reveal');
      revealButton?.addEventListener('click', async () => {
        const activeLayer = cell.querySelector('.video-layer.active');
        const video = videoLibrary.get(activeLayer?._vi);
        if (!video) return;

        try {
          if (await desktop.revealFile(video.file)) return;
        } catch (error) {
          console.warn('Finder reveal failed:', error);
        }
        showFeedbackToast('Finderで表示できません。動画の場所を確認して、追加し直してください。', 4500);
      });
      const timeElement = overlay.querySelector('.video-cell-time');
      overlay.querySelector('.video-cell-controls-panel').prepend(seekBar);

      seekBar.addEventListener('input', () => {
        const video = cell.querySelector('.video-layer.active');
        video.currentTime = seekBar.valueAsNumber;
        updatePosition(video);
        if (!video.paused) scheduleCellSwitch(cell);
      });

      function moveScene(direction) {
        if (cell.classList.contains('focused')) {
          switchFocusedVideo(cell, direction);
          return;
        }
        const segment = direction < 0 ? cellState.history.previous() : cellState.history.next();
        if (segment) {
          applySegmentToCell(cell, segment, { storeInHistory: false });
          if (state.isPlaying) scheduleCellSwitch(cell);
        } else if (direction > 0) {
          assignRandomSceneToCell(cell);
        }
      }

      function bindButton(selector, action) {
        overlay.querySelector(selector).addEventListener('click', event => {
          event.stopPropagation();
          action();
        });
      }

      bindButton('.prev-vid-btn', () => moveScene(-1));
      bindButton('.next-vid-btn', () => moveScene(1));
      bindButton('.rew-btn', () => seekCellBy(cell, -10));
      bindButton('.fwd-btn', () => seekCellBy(cell, 10));

      // Pin toggle
      const pinBtn = overlay.querySelector('.cell-pin-btn');
      pinBtn.setAttribute('aria-pressed', 'false');
      pinBtn.setAttribute('aria-label', 'このセルをピン留め');
      pinBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const isPinned = cell.dataset.pinned === "true";
        if (!isPinned) {
          cell.dataset.pinned = "true";
          cell.classList.add('is-pinned');
          pinBtn.classList.add('pinned');
          pinBtn.setAttribute('aria-pressed', 'true');
          pinBtn.setAttribute('aria-label', 'このセルのピン留めを解除');
          playbackManager.cancel(cell);
        } else {
          cell.dataset.pinned = "false";
          cell.classList.remove('is-pinned');
          pinBtn.classList.remove('pinned');
          pinBtn.setAttribute('aria-pressed', 'false');
          pinBtn.setAttribute('aria-label', 'このセルをピン留め');
          if (state.isPlaying) scheduleCellSwitch(cell, true);
        }
      });

      // Solo toggle (Changed from individual mute)
      const muteBtn = overlay.querySelector('.cell-mute-btn');
      muteBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const cellIndex = parseInt(cell.dataset.index, 10);

        if (state.soloCellIndex === cellIndex) {
          state.soloCellIndex = null; // Solo OFF
        } else {
          state.soloCellIndex = cellIndex; // Solo this cell
          resumeAudioContext();
          startAutoLeveling();
          if (!state.isAudioOn) {
            // ソロにした時は全体設定がOFFでも音が出るように、内部的にはON扱いにするか検討
            // ユーザーの意図としては「この音を出したい」なので、全体をONにする
            setAudioState(true);
            state.soloCellIndex = cellIndex; // setAudioStateでnullになるので再度セット
          }
        }
        syncAudio();
      });

      // Individual Play / Pause toggle
      const playPauseBtn = overlay.querySelector('.cell-play-pause-btn');
      playPauseBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const activeLayer = cell.querySelector('.video-layer.active');
        if (activeLayer) {
          if (activeLayer.paused) {
            activeLayer.play().catch(() => {});
            // 再開時に切り替えタイマーをリセットして再スケジュール
            scheduleCellSwitch(cell, false);
          } else {
            activeLayer.pause();
            // 停止中は切り替えタイマーを止める
            playbackManager.cancel(cell);
          }
        }
      });

      // Skip (Discard) toggle
      const skipBtn = overlay.querySelector('.cell-skip-btn');
      skipBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const activeLayer = cell.querySelector('.video-layer.active');
        if (activeLayer && activeLayer._segKey) {
          const vi = parseInt(activeLayer._segKey.split(':')[0], 10);
          state.blacklistedVideos.add(vi);
          shuffleManager.rebuild();

          // 除外された動画を表示しているすべてのセルを新しいシーンへ切り替える
          const cells = videoGrid.querySelectorAll('.video-cell');
          cells.forEach(c => {
            const layer = c.querySelector('.video-layer.active');
            if (layer && layer._segKey && parseInt(layer._segKey.split(':')[0], 10) === vi) {
              // アニメーション適用
              c.classList.remove('exclude-anim');
              void c.offsetWidth; // trigger reflow
              c.classList.add('exclude-anim');
              setTimeout(() => c.classList.remove('exclude-anim'), 400);

              // 除外時は即時切り替え
              assignRandomSceneToCell(c, true);
            }
          });
        }
      });

      // Focus toggle
      const focusBtn = overlay.querySelector('.cell-focus-btn');
      focusBtn.setAttribute('aria-pressed', 'false');
      focusBtn.setAttribute('aria-label', 'このセルをフォーカス表示');
      focusBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const isFocused = cell.classList.contains('focused');
        if (isFocused) {
          // Unfocus
          document.body.classList.remove('focus-mode');
          cell.classList.remove('focused');
          focusBtn.innerHTML = focusIconSVG();
          focusBtn.setAttribute('aria-pressed', 'false');
          focusBtn.setAttribute('aria-label', 'このセルをフォーカス表示');
          if (state.isPlaying) scheduleCellSwitch(cell, true);
          videoGrid.querySelectorAll('.video-cell').forEach(c => {
            if (c !== cell) {
              c.classList.remove('focus-hidden');
              const activeLayer = c.querySelector('.video-layer.active');
              if (activeLayer && state.isPlaying && !c.dataset.wasPausedByFocus) {
                activeLayer.play().catch(()=>{});
              }
              if (state.isPlaying) {
                scheduleCellSwitch(c, true);
              }
            }
          });
        } else {
          // Focus this cell
          document.body.classList.add('focus-mode');
          cell.classList.add('focused');
          focusBtn.innerHTML = unfocusIconSVG();
          focusBtn.setAttribute('aria-pressed', 'true');
          focusBtn.setAttribute('aria-label', 'フォーカス表示を終了');
          playbackManager.cancel(cell);
          videoGrid.querySelectorAll('.video-cell').forEach(c => {
            if (c !== cell) {
              c.classList.add('focus-hidden');
              const activeLayer = c.querySelector('.video-layer.active');
              if (activeLayer) {
                c.dataset.wasPausedByFocus = activeLayer.paused ? "true" : "";
                activeLayer.pause();
              }
              playbackManager.cancel(c);
            }
          });
          const activeLayer = cell.querySelector('.video-layer.active');
          if (activeLayer && activeLayer.paused && state.isPlaying) {
              activeLayer.play().catch(()=>{});
          }
        }
      });

      return cell;
    }

    function pinIconSVG() {
      return `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76v-7a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v7z"/>
      </svg>`;
    }

    function muteIconSVG() {
      return `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/>
        <line x1="23" y1="9" x2="17" y2="15"/>
        <line x1="17" y1="9" x2="23" y2="15"/>
      </svg>`;
    }

    function unmuteIconSVG() {
      return `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/>
        <path d="M19.07 4.93a10 10 0 0 1 0 14.14"/>
        <path d="M15.54 8.46a5 5 0 010 7.07"/>
      </svg>`;
    }

    function skipIconSVG() {
      return `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="12" cy="12" r="10"></circle>
        <line x1="4.93" y1="4.93" x2="19.07" y2="19.07"></line>
      </svg>`;
    }

    function focusIconSVG() {
      return `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"></polyline><polyline points="9 21 3 21 3 15"></polyline><line x1="21" y1="3" x2="14" y2="10"></line><line x1="3" y1="21" x2="10" y2="14"></line></svg>`;
    }

    function unfocusIconSVG() {
      return `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 14 10 14 10 20"></polyline><polyline points="20 10 14 10 14 4"></polyline><line x1="10" y1="14" x2="3" y2="21"></line><line x1="21" y1="3" x2="14" y2="10"></line></svg>`;
    }

    function updateMuteButtons() {
      const cells = videoGrid.querySelectorAll('.video-cell');
      cells.forEach(cell => {
        const btn = cell.querySelector('.cell-mute-btn');
        if (btn) {
          const isMuted = cell.dataset.muted === "true";
          const isSolo = state.soloCellIndex === parseInt(cell.dataset.index, 10);
          btn.innerHTML = isMuted ? muteIconSVG() : unmuteIconSVG();
          btn.classList.toggle('is-solo', isSolo);
          btn.setAttribute('aria-pressed', String(isSolo));
        }
      });
    }

    return { createVideoCell, disposeCell, seekCellBy, updateMuteButtons };
  }

  return { createCellStateStore, createVideoCells };
});
