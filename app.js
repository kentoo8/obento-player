/**
 * Obento Player
 * 複数の動画をグリッド表示し、指定時間ごとにランダムなシーンへ切り替えるプレイヤー
 */

(function () {
  'use strict';

  const {
    formatTime,
    normalizeSteppedValue,
  } = window.ObentoCore;
  const { PLAYBACK_SPEEDS, loadSettings, saveSetting } = window.ObentoSettings;
  const { createShuffleManager } = window.ObentoShuffle;
  const { createVideoLibrary } = window.ObentoVideoLibrary;
  const { createAudioManager } = window.ObentoAudio;
  const { collectUi } = window.ObentoUi;
  const { createPlaybackManager, FADE_MS } = window.ObentoPlayback;
  const { createPlaybackHistory } = window.ObentoPlaybackHistory;

  // ===== State =====
  const ROTATE_MODES = [0, 270, 90];

  const savedSettings = loadSettings(localStorage);

  const state = {
    gridCount: savedSettings.gridCount,
    interval: savedSettings.interval,         // seconds
    isPlaying: false,
    volume: 0.8,
    isAudioOn: false,     // 全体音声フラグ（ブラウザ自動再生ポリシーに従いデフォルトmuted）
    playbackSpeed: savedSettings.playbackSpeed,
    isAutoRotateOn: savedSettings.autoRotateDegree !== 0,
    autoRotateDegree: savedSettings.autoRotateDegree,
    blacklistedVideos: new Set(),
    soloCellIndex: null,  // ソロモード（特定のセルのみ音声ON）のセルインデックス
  };

  let videoLibrary;
  const shuffleManager = createShuffleManager({
    getVideoCount: () => videoLibrary.count(),
    getDuration: index => videoLibrary.durationAt(index),
    getInterval: () => state.interval,
    isExcluded: index => state.blacklistedVideos.has(index),
  });
  videoLibrary = createVideoLibrary({
    onMetadata: (index, metadata) => {
      if (metadata.duration <= 0) {
        state.blacklistedVideos.add(index);
        shuffleManager.rebuild();
        return;
      }
      updateVideoOrientation(index, metadata.width, metadata.height);
      shuffleManager.updateScenes(index);
    },
  });

  // ===== UI =====
  const {
    addFilesBtn, appLogo, audioOffIcon, audioOnIcon, audioToggleBtn,
    autoRotateBtn, dropOverlay, emptyAddBtn, emptyState, fileInput,
    focusModeReturnBtn, gridCountLabel, gridDropdown, gridDropdownBtn,
    gridDropdownContent, gridDropdownOptions, gridIconContainer, intervalDown,
    intervalInput, intervalUp, moreMenu, moreMenuBtn, pauseIcon, playAllBtn,
    playIcon, shuffleBtn, sidebarCollapseBtn, speedDropdown, speedDropdownBtn,
    speedDropdownOptions, speedLabel, speedToast, theaterModeBtn, videoGrid,
    volumeSlider, volumeTooltip,
  } = collectUi(document);

  const audioManager = createAudioManager({
    getVolume: () => state.volume,
    getActiveVideos: () => videoGrid.querySelectorAll('.video-layer.active'),
  });
  const {
    apply: applyAudioState,
    resume: resumeAudioContext,
    start: startAutoLeveling,
  } = audioManager;

  const { createCellStateStore, createVideoCells } = window.ObentoVideoCell;
  const getCellState = createCellStateStore(createPlaybackHistory);
  const playbackManager = createPlaybackManager({
    getCellState,
    activeVideos: () => videoGrid.querySelectorAll('.video-layer.active'),
    allVideos: () => videoGrid.querySelectorAll('.video-layer'),
    cells: () => videoGrid.querySelectorAll('.video-cell'),
    getInterval: () => state.interval,
    isPlaying: () => state.isPlaying,
    random: Math.random,
    renderPlaying: isPlaying => {
      playIcon.classList.toggle('u-hidden', isPlaying);
      pauseIcon.classList.toggle('u-hidden', !isPlaying);
      playAllBtn.setAttribute('aria-pressed', String(isPlaying));
      playAllBtn.setAttribute('aria-label', isPlaying ? 'すべて一時停止' : 'すべて再生');
    },
    setPlaying: isPlaying => { state.isPlaying = isPlaying; },
    prepareCell: cell => prepareCell(cell),
    switchCell: cell => assignRandomSceneToCell(cell),
  });
  const scheduleCellSwitch = playbackManager.schedule;
  const togglePlay = playbackManager.toggle;

  const applySegmentToCell = window.ObentoSceneTransition.createSceneTransition({
    getCellState,
    state, videoLibrary, shuffleManager, applyAudioState, updateVideoOrientation,
    applyRotationToLayer, fadeMs: FADE_MS,
    onError(cell, index, activated, playIndividually) {
      state.blacklistedVideos.add(index);
      shuffleManager.rebuild();
      if (!activated) return;
      if (cell.classList.contains('focused')) {
        switchFocusedVideo(cell, 1, { playIndividually });
      } else {
        assignRandomSceneToCell(cell, true);
      }
    },
  });

  const { assignRandomScenes, assignRandomSceneToCell, prepareCell } = window.ObentoSceneAssignment.createSceneAssignment({
    getCellState,
    cells: () => videoGrid.querySelectorAll('.video-cell'),
    videoLibrary,
    shuffleManager,
    isExcluded: index => state.blacklistedVideos.has(index),
    applySegmentToCell,
    scheduleCellSwitch,
  });

  const desktop = window.obentoDesktop;
  const { createVideoCell, disposeCell, seekCellBy, updateMuteButtons } = createVideoCells({
    document, desktop, videoGrid, state, getCellState, formatTime,
    audioManager, playbackManager, videoLibrary, shuffleManager,
    switchFocusedVideo, assignRandomSceneToCell, applySegmentToCell,
    setAudioState, syncAudio, showFeedbackToast,
  });

  // ===== Video File Management =====

  function addVideoFiles(files) {
    const { addedIndices, unsupported } = videoLibrary.add(files);
    shuffleManager.addVideos(addedIndices);
    if (unsupported.length > 0) {
      console.warn('再生できないファイル (ブラウザ非対応):', unsupported.join(', '));
      showFeedbackToast(`非対応の動画を${unsupported.length}件スキップしました`, 3000);
    }
    if (videoLibrary.count() > 0) {
      emptyState.classList.add('hidden');
      document.body.classList.remove('is-app-empty');
      renderGrid();
      if (!state.isPlaying) {
        setAudioState(true); // 自動で音声ONにする
        togglePlay();
      }
    }
  }

  function updateVideoOrientation(index, width, height) {
    const videoFile = videoLibrary.get(index);
    if (!videoFile || !width || !height) return;

    videoFile.isPortrait = height > width;
    applyRotationToVideo(index);
  }

  // ===== Grid Rendering =====

  function renderGrid() {
    videoGrid.className = `video-grid grid-${state.gridCount}`;

    if (videoLibrary.count() === 0) return;

    const currentCells = Array.from(videoGrid.querySelectorAll('.video-cell'));
    const currentCount = currentCells.length;

    if (currentCount < state.gridCount) {
      // 必要な分だけセルを追加
      const newCells = [];
      for (let i = currentCount; i < state.gridCount; i++) {
        const cell = createVideoCell(i);
        videoGrid.appendChild(cell);
        newCells.push(cell);
      }
      if (newCells.length > 0) {
        assignRandomScenes(newCells);
      }
    } else if (currentCount > state.gridCount) {
      currentCells.slice(state.gridCount).forEach(disposeCell);
    } else if (currentCount === 0) {
      // 初回レンダリング
      for (let i = 0; i < state.gridCount; i++) {
        const cell = createVideoCell(i);
        videoGrid.appendChild(cell);
      }
      assignRandomScenes();
    }
  }

  const gridLayouts = [1, 2, 4, 6, 8, 9];
  const gridIcons = {
    1: `<svg width="20" height="20" viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2" fill="currentColor"/></svg>`,
    2: `<svg width="20" height="20" viewBox="0 0 24 24"><rect x="3" y="3" width="8.5" height="18" rx="1" fill="currentColor"/><rect x="12.5" y="3" width="8.5" height="18" rx="1" fill="currentColor"/></svg>`,
    4: `<svg width="20" height="20" viewBox="0 0 24 24"><rect x="3" y="3" width="8.5" height="8.5" rx="1" fill="currentColor"/><rect x="12.5" y="3" width="8.5" height="8.5" rx="1" fill="currentColor"/><rect x="3" y="12.5" width="8.5" height="8.5" rx="1" fill="currentColor"/><rect x="12.5" y="12.5" width="8.5" height="8.5" rx="1" fill="currentColor"/></svg>`,
    6: `<svg width="20" height="20" viewBox="0 0 24 24"><rect x="3" y="3" width="5.5" height="8.5" rx="1" fill="currentColor"/><rect x="9.5" y="3" width="5.5" height="8.5" rx="1" fill="currentColor"/><rect x="16" y="3" width="5.5" height="8.5" rx="1" fill="currentColor"/><rect x="3" y="12.5" width="5.5" height="8.5" rx="1" fill="currentColor"/><rect x="9.5" y="12.5" width="5.5" height="8.5" rx="1" fill="currentColor"/><rect x="16" y="12.5" width="5.5" height="8.5" rx="1" fill="currentColor"/></svg>`,
    8: `<svg width="20" height="20" viewBox="0 0 24 24"><rect x="3" y="3" width="4" height="8.5" rx="0.5" fill="currentColor"/><rect x="8" y="3" width="4" height="8.5" rx="0.5" fill="currentColor"/><rect x="13" y="3" width="4" height="8.5" rx="0.5" fill="currentColor"/><rect x="18" y="3" width="4" height="8.5" rx="0.5" fill="currentColor"/><rect x="3" y="12.5" width="4" height="8.5" rx="0.5" fill="currentColor"/><rect x="8" y="12.5" width="4" height="8.5" rx="0.5" fill="currentColor"/><rect x="13" y="12.5" width="4" height="8.5" rx="0.5" fill="currentColor"/><rect x="18" y="12.5" width="4" height="8.5" rx="0.5" fill="currentColor"/></svg>`,
    9: `<svg width="20" height="20" viewBox="0 0 24 24"><rect x="3" y="3" width="5" height="5" rx="0.5" fill="currentColor"/><rect x="9.5" y="3" width="5" height="5" rx="0.5" fill="currentColor"/><rect x="16" y="3" width="5" height="5" rx="0.5" fill="currentColor"/><rect x="3" y="9.5" width="5" height="5" rx="0.5" fill="currentColor"/><rect x="9.5" y="9.5" width="5" height="5" rx="0.5" fill="currentColor"/><rect x="16" y="9.5" width="5" height="5" rx="0.5" fill="currentColor"/><rect x="3" y="16" width="5" height="5" rx="0.5" fill="currentColor"/><rect x="9.5" y="16" width="5" height="5" rx="0.5" fill="currentColor"/><rect x="16" y="16" width="5" height="5" rx="0.5" fill="currentColor"/></svg>`
  };

  function updateGridUI() {
    gridIconContainer.innerHTML = gridIcons[state.gridCount];
    gridCountLabel.textContent = state.gridCount;
  }

  function rotationDegreeForVideo(videoIndex) {
    if (state.autoRotateDegree === 0) return 0;
    const videoFile = videoLibrary.get(videoIndex);
    return videoFile && videoFile.isPortrait ? state.autoRotateDegree : 0;
  }

  function applyRotationToLayer(layer) {
    layer.classList.remove('rotated-270', 'rotated-90');

    const videoIndex = layer._vi;
    if (videoIndex === undefined) return;

    const degree = rotationDegreeForVideo(videoIndex);
    if (degree !== 0) {
      layer.classList.add(`rotated-${degree}`);
    }
  }

  function applyRotationToVideo(videoIndex) {
    videoGrid.querySelectorAll('.video-layer').forEach(layer => {
      if (layer._vi === videoIndex) {
        applyRotationToLayer(layer);
      }
    });
  }

  function updateAutoRotateButton() {
    state.isAutoRotateOn = state.autoRotateDegree !== 0;
    autoRotateBtn.classList.toggle('active', state.isAutoRotateOn);
    autoRotateBtn.classList.toggle('is-90', state.autoRotateDegree === 90);
    autoRotateBtn.title = `縦動画の回転: ${state.autoRotateDegree}度`;
    autoRotateBtn.setAttribute('aria-pressed', String(state.isAutoRotateOn));

    const label = autoRotateBtn.querySelector('span');
    if (label) {
      label.textContent = `縦動画を回転: ${state.autoRotateDegree}°`;
    }
  }

  let speedToastTimeout;
  function showFeedbackToast(text, duration = 900) {
    if (!speedToast) return;

    speedToast.textContent = text;
    speedToast.classList.add('show');
    clearTimeout(speedToastTimeout);
    speedToastTimeout = setTimeout(() => {
      speedToast.classList.remove('show');
    }, duration);
  }

  function showSpeedToast(speed) {
    showFeedbackToast(`${speed}x`);
  }

  function showVolumeToast() {
    showFeedbackToast(Math.round(state.volume * 100) + '%');
  }

  // 全セルの音声状態を現在の state に同期する
  function syncAudio() {
    const cells = videoGrid.querySelectorAll('.video-cell');
    cells.forEach(cell => {
      const idx = parseInt(cell.dataset.index, 10);
      let shouldMute = !state.isAudioOn;
      
      if (state.soloCellIndex !== null) {
        shouldMute = (state.soloCellIndex !== idx);
      }
      
      cell.dataset.muted = shouldMute ? "true" : "false";
      cell.querySelectorAll('.video-layer').forEach(v => {
        applyAudioState(v, shouldMute);
      });
    });
    updateMuteButtons();
  }

  // 全体音声の ON/OFF を設定する
  function setAudioState(on) {
    state.isAudioOn = on;
    state.soloCellIndex = null; // 全体切り替え時はソロ解除
    audioToggleBtn.setAttribute('aria-pressed', String(on));
    audioToggleBtn.setAttribute('aria-label', on ? '音声をオフにする' : '音声をオンにする');
    if (on) {
      resumeAudioContext();
      startAutoLeveling();
    } else {
      audioManager.stop();
    }
    syncAudio();

    if (on) {
      audioOffIcon.classList.add('u-hidden');
      audioOnIcon.classList.remove('u-hidden');
      audioToggleBtn.classList.remove('audio-off');
      audioToggleBtn.classList.add('audio-on');
    } else {
      audioOffIcon.classList.remove('u-hidden');
      audioOnIcon.classList.add('u-hidden');
      audioToggleBtn.classList.add('audio-off');
      audioToggleBtn.classList.remove('audio-on');
    }
    updateVolumeSliderBackground();
  }

  let volumeTooltipTimeout;
  function updateVolumeSliderBackground(showTooltip = false) {
    if (!volumeSlider) return;
    const val = (volumeSlider.value - volumeSlider.min) / (volumeSlider.max - volumeSlider.min) * 100;
    // 水平スライダーを-90度回転させているため、to right が見た目上の「下から上」になる
    volumeSlider.style.setProperty('--volume-percent', `${val}%`);
    
    if (showTooltip && volumeTooltip) {
      volumeTooltip.textContent = Math.round(state.volume * 100) + '%';
      volumeTooltip.classList.add('show');
      clearTimeout(volumeTooltipTimeout);
      volumeTooltipTimeout = setTimeout(() => {
        volumeTooltip.classList.remove('show');
      }, 1000);
    }
  }

  // ===== Scene Assignment =====

  function findFocusedVideoIndex(cell, direction) {
    const count = videoLibrary.count();
    const currentIndex = cell.querySelector('.video-layer.active')?._vi;
    if (currentIndex === undefined) return;

    for (let offset = 1; offset < count; offset++) {
      const videoIndex = (currentIndex + direction * offset + count) % count;
      if (!state.blacklistedVideos.has(videoIndex)) return videoIndex;
    }
  }

  function switchFocusedVideo(cell, direction, options) {
    const videoIndex = findFocusedVideoIndex(cell, direction);
    if (videoIndex === undefined) return;
    applySegmentToCell(cell, { videoIndex, startTime: 0, key: `${videoIndex}:0` }, options);
  }

  // ===== Event Listeners =====

  // ショートカットでは表示を戻さず、キーでフォーカスを移動したときだけ戻す。
  const hideButtonFocus = () => document.body.classList.add('pointer-input');
  const showButtonFocus = () => document.body.classList.remove('pointer-input');
  document.addEventListener('pointerdown', hideButtonFocus, true);
  document.addEventListener('dragstart', hideButtonFocus, true);
  document.addEventListener('dragenter', hideButtonFocus, true);
  document.addEventListener('keydown', event => {
    if (event.key === 'Tab') {
      showButtonFocus();
    } else if (
      !event.target.closest('input, select, textarea, [contenteditable="true"]')
      && ['Space', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.code)
    ) {
      hideButtonFocus();
    }
  }, true);

  const dropdowns = [
    { container: gridDropdown, trigger: gridDropdownBtn, options: gridDropdownOptions },
    { container: speedDropdown, trigger: speedDropdownBtn, options: speedDropdownOptions },
    {
      container: moreMenu,
      trigger: moreMenuBtn,
      options: Array.from(moreMenu.querySelectorAll('button, input')),
    },
  ];

  function setDropdownOpen(dropdown, open, focusOption = false) {
    dropdown.container.classList.toggle('open', open);
    dropdown.trigger.setAttribute('aria-expanded', String(open));
    if (open && focusOption) {
      const selected = dropdown.options.find(option => option.classList.contains('active'));
      (selected || dropdown.options[0])?.focus();
    }
  }

  function closeDropdowns(except = null) {
    dropdowns.forEach(dropdown => {
      if (dropdown !== except) setDropdownOpen(dropdown, false);
    });
  }

  dropdowns.forEach(dropdown => {
    dropdown.trigger.addEventListener('keydown', event => {
      if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        showButtonFocus();
        closeDropdowns(dropdown);
        setDropdownOpen(dropdown, true, true);
      }
    });
    dropdown.container.addEventListener('keydown', event => {
      const currentIndex = dropdown.options.indexOf(document.activeElement);
      if (event.key === 'Escape') {
        event.preventDefault();
        showButtonFocus();
        setDropdownOpen(dropdown, false);
        dropdown.trigger.focus();
      } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        showButtonFocus();
        const direction = event.key === 'ArrowDown' ? 1 : -1;
        const nextIndex = (Math.max(0, currentIndex) + direction + dropdown.options.length)
          % dropdown.options.length;
        dropdown.options[nextIndex].focus();
      } else if (
        (event.key === 'Enter' || event.key === ' ')
        && document.activeElement?.getAttribute('role') === 'option'
      ) {
        event.preventDefault();
        document.activeElement.click();
      }
    });
  });

  // Drag & Drop
  let dragCounter = 0; // track enter/leave

  document.addEventListener('dragenter', (e) => {
    e.preventDefault();
    dragCounter++;
    dropOverlay.classList.add('active');
  });

  document.addEventListener('dragleave', (e) => {
    e.preventDefault();
    dragCounter--;
    if (dragCounter <= 0) {
      dragCounter = 0;
      dropOverlay.classList.remove('active');
    }
  });

  document.addEventListener('dragover', (e) => {
    e.preventDefault();
  });

  document.addEventListener('drop', async (e) => {
    e.preventDefault();
    dragCounter = 0;
    dropOverlay.classList.remove('active');
    
    const files = [];
    
    if (e.dataTransfer.items) {
      const items = Array.from(e.dataTransfer.items);
      // await する前に、同期的に全ての項目から必要な情報（ハンドル、エントリー、ファイルオブジェクト）を取得しておく。
      // こうしないと、最初の await で DataTransfer がクリアされ、2つ目以降の項目にアクセスできなくなる。
      const itemData = items.map(item => {
        if (item.kind !== 'file') return null;
        const entry = item.webkitGetAsEntry ? item.webkitGetAsEntry() : null;
        // Electron では FileSystemHandle から得た File に元のパスが付かない。
        const useNativeEntry = desktop && entry;
        return {
          handlePromise: !useNativeEntry && item.getAsFileSystemHandle ? item.getAsFileSystemHandle() : null,
          entry,
          file: item.getAsFile()
        };
      }).filter(Boolean);

      for (const data of itemData) {
        // 現代のAPI (file://環境でもフォルダのドロップが動作する可能性が高い)
        if (data.handlePromise) {
          try {
            const handle = await data.handlePromise;
            if (handle) {
              await traverseFileSystemHandle(handle, files);
              continue;
            }
          } catch (err) {
            console.warn('FileSystemHandle error:', err);
          }
        }
        
        // フォールバック (webkitGetAsEntry)
        if (data.entry && data.entry.isDirectory) {
          await traverseFileTree(data.entry, files);
        } else if (data.file) {
          files.push(data.file);
        }
      }
    } else if (e.dataTransfer.files) {
      // フォールバック
      for (let i = 0; i < e.dataTransfer.files.length; i++) {
        files.push(e.dataTransfer.files[i]);
      }
    }
    
    if (files.length > 0) {
      addVideoFiles(files);
    } else {
      if (desktop) {
        showFeedbackToast('動画ファイルを読み込めませんでした。「追加」から動画を選び直してください。', 4500);
        return;
      }
      alert('動画ファイルを読み込めませんでした。\nブラウザのセキュリティ制限により、ローカル環境(file://)ではフォルダのドラッグ＆ドロップが制限されている可能性があります。\n「追加」ボタンから動画を選択するか、モダンブラウザ(Chrome/Edge等)をお試しください。');
    }
  });

  async function traverseFileSystemHandle(handle, files) {
    if (handle.kind === 'file') {
      const file = await handle.getFile();
      files.push(file);
    } else if (handle.kind === 'directory') {
      for await (const entry of handle.values()) {
        await traverseFileSystemHandle(entry, files);
      }
    }
  }

  function traverseFileTree(item, files) {
    return new Promise((resolve) => {
      if (item.isFile) {
        item.file(
          (file) => {
            files.push(file);
            resolve();
          },
          (err) => {
            console.warn('File entry read error (often due to file:// restriction):', err);
            resolve();
          }
        );
      } else if (item.isDirectory) {
        const dirReader = item.createReader();
        const readAllEntries = () => {
          dirReader.readEntries(
            async (entries) => {
              if (entries.length > 0) {
                for (const entry of entries) {
                  await traverseFileTree(entry, files);
                }
                readAllEntries(); // 残りのエントリを読み込む
              } else {
                resolve();
              }
            },
            (err) => {
              console.warn('Directory read error:', err);
              resolve();
            }
          );
        };
        readAllEntries();
      } else {
        resolve();
      }
    });
  }

  function toggleFocusModeFromShortcut() {
    if (document.body.classList.contains('focus-mode')) {
      const focusedCell = document.querySelector('.video-cell.focused');
      if (focusedCell) {
        const btn = focusedCell.querySelector('.cell-focus-btn');
        if (btn) btn.click();
      } else {
        document.body.classList.remove('focus-mode');
      }
      return;
    }

    const hoveredCell = document.querySelector('.video-cell:hover');
    if (hoveredCell) {
      const btn = hoveredCell.querySelector('.cell-focus-btn');
      if (btn) btn.click();
    } else {
      document.body.classList.add('focus-mode');
    }
  }

  // File input
  fileInput.addEventListener('change', () => {
    if (fileInput.files.length > 0) {
      addVideoFiles(fileInput.files);
      fileInput.value = '';
    }
  });

  addFilesBtn.addEventListener('click', () => fileInput.click());
  emptyAddBtn.addEventListener('click', () => fileInput.click());

  // Play / Pause
  playAllBtn.addEventListener('click', () => {
    if (videoLibrary.count() === 0) return;
    togglePlay();
  });

  // Shuffle
  shuffleBtn.addEventListener('click', () => {
    if (videoLibrary.count() === 0) return;
    closeDropdowns();
    assignRandomScenes();
  });

  // Grid Dropdown Toggle
  gridDropdownBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const dropdown = dropdowns[0];
    const willOpen = !gridDropdown.classList.contains('open');
    closeDropdowns(dropdown);
    setDropdownOpen(dropdown, willOpen);
  });

  // Select Grid Option
  gridDropdownOptions.forEach(opt => {
    opt.addEventListener('click', () => {
      const val = parseInt(opt.dataset.value, 10);
      state.gridCount = val;
      saveSetting(localStorage, 'gridCount', val);
      gridDropdownOptions.forEach(o => {
        o.classList.remove('active');
        o.setAttribute('aria-selected', 'false');
      });
      opt.classList.add('active');
      opt.setAttribute('aria-selected', 'true');
      
      updateGridUI();
      renderGrid();
      
      setDropdownOpen(dropdowns[0], false);
      if (state.isPlaying) {
        videoGrid.querySelectorAll('.video-layer.active').forEach(v => v.play().catch(() => {}));
      }
    });
  });

  // Speed Dropdown Toggle
  speedDropdownBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const dropdown = dropdowns[1];
    const willOpen = !speedDropdown.classList.contains('open');
    closeDropdowns(dropdown);
    setDropdownOpen(dropdown, willOpen);
  });

  function renderPlaybackSpeed() {
    speedDropdownOptions.forEach(option => {
      const selected = Number(option.dataset.value) === state.playbackSpeed;
      option.classList.toggle('active', selected);
      option.setAttribute('aria-selected', String(selected));
      if (selected) speedLabel.textContent = option.dataset.value + 'x';
    });
  }

  renderPlaybackSpeed();

  // Select Speed Option
  speedDropdownOptions.forEach(opt => {
    opt.addEventListener('click', () => {
      const val = parseFloat(opt.dataset.value);
      state.playbackSpeed = val;
      saveSetting(localStorage, 'playbackSpeed', val);
      renderPlaybackSpeed();
      showSpeedToast(val);
      
      // Apply to all active videos
      videoGrid.querySelectorAll('video').forEach(v => {
        v.playbackRate = val;
      });
      setDropdownOpen(dropdowns[1], false);
    });
  });

  // More Menu Toggle
  moreMenuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const dropdown = dropdowns[2];
    const willOpen = !moreMenu.classList.contains('open');
    closeDropdowns(dropdown);
    setDropdownOpen(dropdown, willOpen);
  });

  theaterModeBtn.addEventListener('click', () => {
    document.body.classList.add('focus-mode');
    setDropdownOpen(dropdowns[2], false);
  });

  sidebarCollapseBtn.addEventListener('click', () => {
    closeDropdowns();
    toggleFocusModeFromShortcut();
  });

  focusModeReturnBtn.addEventListener('click', () => {
    toggleFocusModeFromShortcut();
  });

  // Close dropdowns when clicking outside
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.grid-dropdown')) {
      closeDropdowns();
    }
  });

  // Initial UI Setup
  intervalInput.value = state.interval;
  gridDropdownOptions.forEach(o => {
    const selected = parseInt(o.dataset.value, 10) === state.gridCount;
    o.classList.toggle('active', selected);
    o.setAttribute('aria-selected', String(selected));
  });
  updateGridUI();
  updateAutoRotateButton();
  updateVolumeSliderBackground();

  function setIntervalSeconds(seconds) {
    playbackManager.cancelAll();
    state.interval = seconds;
    intervalInput.value = state.interval;
    saveSetting(localStorage, 'interval', state.interval);
    shuffleManager.rebuild();
    if (state.isPlaying) {
      videoGrid.querySelectorAll('.video-cell').forEach(cell => scheduleCellSwitch(cell, true));
    }
  }

  intervalInput.addEventListener('change', () => {
    setIntervalSeconds(normalizeSteppedValue(intervalInput.value, 10, 5, 300, 5));
  });
  intervalDown.addEventListener('click', () => setIntervalSeconds(Math.max(5, state.interval - 5)));
  intervalUp.addEventListener('click', () => setIntervalSeconds(Math.min(300, state.interval + 5)));

  // Reset All Logic
  appLogo.addEventListener('click', () => {
    if (videoLibrary.count() === 0) return;
    
    if (confirm('すべての動画をクリアして初期状態に戻しますか？')) {
      // Stop and clean up
      if (state.isPlaying) togglePlay();
      
      videoGrid.querySelectorAll('.video-cell').forEach(disposeCell);
      audioManager.reset();
      videoLibrary.reset();
      shuffleManager.reset();
      state.blacklistedVideos.clear();
      
      // Reset UI
      emptyState.classList.remove('hidden'); // Use class instead of inline style
      document.body.classList.add('is-app-empty');
      
      showFeedbackToast('すべての動画をリセットしました', 2000);
    }
  });

  appLogo.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      appLogo.click();
    }
  });

  // Auto Rotate mode
  autoRotateBtn.addEventListener('click', (e) => {
    const currentIndex = ROTATE_MODES.indexOf(state.autoRotateDegree);
    const direction = e.altKey ? -1 : 1;
    const nextIndex = (currentIndex + direction + ROTATE_MODES.length) % ROTATE_MODES.length;
    state.autoRotateDegree = ROTATE_MODES[nextIndex];
    saveSetting(localStorage, 'autoRotateDegree', state.autoRotateDegree);

    updateAutoRotateButton();
    
    // Apply to all active video layers immediately
    videoGrid.querySelectorAll('.video-cell').forEach(cell => {
      const activeLayer = cell.querySelector('.video-layer.active');
      if (activeLayer) {
        applyRotationToLayer(activeLayer);
      }
    });
  });

  // Audio toggle
  audioToggleBtn.addEventListener('click', () => {
    setAudioState(!state.isAudioOn);
  });

  // Volume — スライダー操作で自動的に音声ON
  volumeSlider.addEventListener('input', () => {
    state.volume = parseFloat(volumeSlider.value);
    if (!state.isAudioOn) {
      setAudioState(true); // 音量を動かしたら自動でON
    } else {
      syncAudio(); // 現在のミュート状態を維持しつつ音量だけ更新
    }
    updateVolumeSliderBackground(true);
    showVolumeToast();
  });

  // Keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Alt') {
      document.body.classList.add('alt-pressed');
    }

    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
    if (e.code === 'Space' && e.target.closest('.video-cell-reveal')) return;

    switch (e.code) {
      case 'Space':
        e.preventDefault();
        if (videoLibrary.count() > 0) {
          if (document.body.classList.contains('focus-mode')) {
            const focusedCell = document.querySelector('.video-cell.focused');
            if (focusedCell) {
              const btn = focusedCell.querySelector('.cell-play-pause-btn');
              if (btn) btn.click();
            }
          } else {
            togglePlay();
          }
        }
        break;
      case 'KeyS':
        if (videoLibrary.count() > 0 && !document.body.classList.contains('focus-mode')) {
          assignRandomScenes();
        }
        break;

      case 'KeyF':
        toggleFocusModeFromShortcut();
        break;

      case 'KeyM':
        setAudioState(!state.isAudioOn);
        break;

      case 'Escape':
        if (document.body.classList.contains('focus-mode')) {
          const focusedCell = document.querySelector('.video-cell.focused');
          if (focusedCell) {
            const btn = focusedCell.querySelector('.cell-focus-btn');
            if (btn) btn.click();
          }
        }
        break;
      case 'ArrowUp':
        e.preventDefault();
        state.volume = Math.min(2, state.volume + 0.05);
        volumeSlider.value = state.volume;
        videoGrid.querySelectorAll('.video-layer').forEach(v => {
          applyAudioState(v, v.muted);
        });
        updateVolumeSliderBackground(true);
        showVolumeToast();
        break;
      case 'ArrowDown':
        e.preventDefault();
        state.volume = Math.max(0, state.volume - 0.05);
        volumeSlider.value = state.volume;
        videoGrid.querySelectorAll('.video-layer').forEach(v => {
          applyAudioState(v, v.muted);
        });
        updateVolumeSliderBackground(true);
        showVolumeToast();
        break;
      case 'ArrowLeft':
      case 'ArrowRight': {
        const hoveredCell = Array.from(videoGrid.querySelectorAll('.video-cell')).find(cell => cell.matches(':hover'));
        if (hoveredCell) {
          e.preventDefault();
          seekCellBy(hoveredCell, e.code === 'ArrowLeft' ? -10 : 10);
        }
        break;
      }
      case 'KeyP':
        {
          const hoveredCellP = Array.from(videoGrid.querySelectorAll('.video-cell')).find(c => c.matches(':hover'));
          if (hoveredCellP) {
            e.preventDefault();
            const pinBtn = hoveredCellP.querySelector('.cell-pin-btn');
            if (pinBtn) pinBtn.click();
          }
        }
        break;
      case 'BracketLeft': // Fallthrough to support physical location on US keyboards
      case 'BracketRight': // Fallthrough
      default:
        if (e.key === '[' || e.key === '［') {
          e.preventDefault();
          const curIdx = PLAYBACK_SPEEDS.indexOf(state.playbackSpeed);
          if (curIdx > 0) {
            const nextSpeed = PLAYBACK_SPEEDS[curIdx - 1];
            const opt = speedDropdownOptions.find(o => parseFloat(o.dataset.value) === nextSpeed);
            if (opt) opt.click();
          }
        } else if (e.key === ']' || e.key === '］') {
          e.preventDefault();
          const curIdx = PLAYBACK_SPEEDS.indexOf(state.playbackSpeed);
          if (curIdx < PLAYBACK_SPEEDS.length - 1) {
            const nextSpeed = PLAYBACK_SPEEDS[curIdx + 1];
            const opt = speedDropdownOptions.find(o => parseFloat(o.dataset.value) === nextSpeed);
            if (opt) opt.click();
          }
        }
        break;
    }
  });

  // Ensure Alt key state is accurately tracked even if key events are missed
  document.addEventListener('keyup', (e) => {
    if (e.key === 'Alt') {
      document.body.classList.remove('alt-pressed');
    }
  });

  window.addEventListener('blur', () => {
    document.body.classList.remove('alt-pressed');
  });

  document.addEventListener('mousemove', (e) => {
    if (e.altKey) {
      document.body.classList.add('alt-pressed');
    } else {
      document.body.classList.remove('alt-pressed');
    }
  });


  // ===== Custom Tooltips =====
  function initCustomTooltips() {
    const tooltip = document.createElement('div');
    tooltip.className = 'custom-tooltip';
    document.body.appendChild(tooltip);

    let tooltipTimeout;

    document.addEventListener('mouseover', (e) => {
      const target = e.target.closest('[title], [data-tooltip]');
      if (!target) return;

      // 既存のtitleを退避してブラウザのデフォルトを抑制
      if (target.hasAttribute('title')) {
        target.dataset.tooltip = target.getAttribute('title');
        target.removeAttribute('title');
      }

      clearTimeout(tooltipTimeout);
      tooltipTimeout = setTimeout(() => {
        const text = target.dataset.tooltip;
        if (!text) return;

        tooltip.textContent = text;
        tooltip.classList.add('visible');

        const rect = target.getBoundingClientRect();
        // ここで再計算（visibleにした後でないとwidth/heightが取れない場合がある）
        const tw = tooltip.offsetWidth;
        const th = tooltip.offsetHeight;

        // 基本は要素の下に表示（ヘッダー用）
        let top = rect.bottom + 8;
        let left = rect.left + (rect.width / 2) - (tw / 2);

        // 画面の下半分にある要素（セルコントロール用）は上に表示
        if (rect.top > window.innerHeight / 2) {
          top = rect.top - th - 8;
        }

        // 画面端の調整
        if (left < 10) left = 10;
        if (left + tw > window.innerWidth - 10) {
          left = window.innerWidth - tw - 10;
        }
        
        // 画面外（上）に出る場合の最終調整
        if (top < 10) top = rect.bottom + 8;

        tooltip.style.top = `${top}px`;
        tooltip.style.left = `${left}px`;
      }, 500); // 0.5s delay
    });

    document.addEventListener('mouseout', (e) => {
      clearTimeout(tooltipTimeout);
      tooltip.classList.remove('visible');
    });

    // 追加のケア：クリックやキー入力で隠す
    document.addEventListener('mousedown', () => {
      clearTimeout(tooltipTimeout);
      tooltip.classList.remove('visible');
    });
    window.addEventListener('keydown', () => {
      clearTimeout(tooltipTimeout);
      tooltip.classList.remove('visible');
    });
  }

  initCustomTooltips();
})();
