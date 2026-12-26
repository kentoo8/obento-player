(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.ObentoAudio = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const TARGET_RMS = 0.12;
  const MIN_GAIN = 0.18;
  const SILENCE_RMS = 0.01;
  const LEVEL_INTERVAL_MS = 50;
  // 従来の60Hzでの減衰・復帰速度を解析間隔に合わせる。
  const ATTACK = 1 - (1 - 0.35) ** (60 * LEVEL_INTERVAL_MS / 1000);
  const RELEASE = 1 - (1 - 0.04) ** (60 * LEVEL_INTERVAL_MS / 1000);

  function calculateTargetGain(rms) {
    return rms < SILENCE_RMS
      ? 1
      : Math.min(1, Math.max(MIN_GAIN, TARGET_RMS / rms));
  }

  function createAudioManager(options) {
    const getVolume = options.getVolume;
    const getActiveVideos = options.getActiveVideos;
    const audioContextFactory = options.audioContextFactory
      || (() => new (window.AudioContext || window.webkitAudioContext)());
    const requestFrame = options.requestFrame || requestAnimationFrame;
    const cancelFrame = options.cancelFrame || cancelAnimationFrame;
    let audioContext = null;
    let autoLevelFrameId = null;
    const initializedVideos = new Set();

    function getAudioContext() {
      if (!audioContext) audioContext = audioContextFactory();
      return audioContext;
    }

    function effectiveGain(video, shouldMute) {
      if (shouldMute) return 0;
      return getVolume() * (video._autoGain === undefined ? 1 : video._autoGain);
    }

    function apply(video, shouldMute) {
      video.muted = shouldMute;
      if (video._gainNode) {
        const gain = video._gainNode.gain;
        const now = audioContext.currentTime;
        gain.cancelScheduledValues(now);
        gain.setValueAtTime(effectiveGain(video, shouldMute), now);
      } else {
        video.volume = Math.min(1, Math.max(0, getVolume()));
      }
    }

    function resume() {
      if (audioContext && audioContext.state === 'suspended') {
        audioContext.resume().catch(() => {});
      }
    }

    function measureRms(video) {
      if (!video._analyser || !video._levelBuffer) return 0;
      video._analyser.getByteTimeDomainData(video._levelBuffer);
      let sum = 0;
      for (const sample of video._levelBuffer) {
        const centered = (sample - 128) / 128;
        sum += centered * centered;
      }
      return Math.sqrt(sum / video._levelBuffer.length);
    }

    function updateAutoGain(video) {
      const targetGain = calculateTargetGain(measureRms(video));
      const currentGain = video._autoGain === undefined ? 1 : video._autoGain;
      const smoothing = targetGain < currentGain ? ATTACK : RELEASE;
      video._autoGain = currentGain + (targetGain - currentGain) * smoothing;
      const gain = video._gainNode.gain;
      const now = audioContext.currentTime;
      const value = gain.value;
      gain.cancelScheduledValues(now);
      gain.setValueAtTime(value, now);
      gain.linearRampToValueAtTime(effectiveGain(video, false), now + LEVEL_INTERVAL_MS / 1000);
    }

    function start() {
      if (autoLevelFrameId !== null) return;
      let nextLevelTime = 0;
      const tick = timestamp => {
        autoLevelFrameId = requestFrame(tick);
        if (timestamp < nextLevelTime) return;
        nextLevelTime = timestamp + LEVEL_INTERVAL_MS;
        for (const video of getActiveVideos()) {
          if (!video.muted && !video.paused && video._audioSetup) updateAutoGain(video);
        }
      };
      autoLevelFrameId = requestFrame(tick);
    }

    function stop() {
      if (autoLevelFrameId !== null) cancelFrame(autoLevelFrameId);
      autoLevelFrameId = null;
    }

    function initialize(video) {
      if (video._audioSetup) return;
      try {
        const context = getAudioContext();
        const source = context.createMediaElementSource(video);
        const compressor = context.createDynamicsCompressor();
        compressor.threshold.value = -24;
        compressor.knee.value = 18;
        compressor.ratio.value = 8;
        compressor.attack.value = 0.003;
        compressor.release.value = 0.25;
        const analyser = context.createAnalyser();
        analyser.fftSize = 1024;
        analyser.smoothingTimeConstant = 0.5;
        const gainNode = context.createGain();
        source.connect(compressor);
        compressor.connect(analyser);
        analyser.connect(gainNode);
        gainNode.connect(context.destination);
        video._analyser = analyser;
        video._levelBuffer = new Uint8Array(analyser.fftSize);
        video._gainNode = gainNode;
        video._autoGain = 1;
        video._audioSetup = true;
        video._audioNodes = [source, compressor, analyser, gainNode];
        initializedVideos.add(video);
        apply(video, video.muted);
        if (!video.muted) start();
      } catch (error) {
        console.warn('Web Audio API init failed', error);
      }
    }

    function release(video) {
      if (!initializedVideos.delete(video)) return;
      for (const node of video._audioNodes) node.disconnect?.();
      delete video._audioNodes;
      delete video._analyser;
      delete video._levelBuffer;
      delete video._gainNode;
      delete video._audioSetup;
    }

    function reset() {
      stop();
      initializedVideos.forEach(release);
      if (audioContext) audioContext.close?.().catch?.(() => {});
      audioContext = null;
    }

    return { apply, initialize, release, reset, resume, start, stop };
  }

  return { calculateTargetGain, createAudioManager };
});
