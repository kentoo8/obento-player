const test = require('node:test');
const assert = require('node:assert/strict');

const { calculateTargetGain, createAudioManager } = require('../audio-manager.js');

test('無音に近い入力はゲインを維持する', () => {
  assert.equal(calculateTargetGain(0), 1);
});

test('目標より大きい入力のゲインを抑える', () => {
  assert.equal(calculateTargetGain(0.24), 0.5);
});

test('入力が大きくても最小ゲインを下回らない', () => {
  assert.equal(calculateTargetGain(10), 0.18);
});

test('stopは自動レベリングのフレームを解除する', () => {
  const cancelled = [];
  const manager = createAudioManager({
    getVolume: () => 1,
    getActiveVideos: () => [],
    requestFrame: () => 7,
    cancelFrame: id => cancelled.push(id),
  });
  manager.start();
  manager.stop();

  assert.deepEqual(cancelled, [7]);
});

function audioFixture() {
  let frame = null;
  let scans = 0;
  const videos = [];
  const context = {
    currentTime: 0,
    createMediaElementSource: () => ({ connect() {} }),
    createDynamicsCompressor: () => ({
      threshold: {}, knee: {}, ratio: {}, attack: {}, release: {}, connect() {},
    }),
    createAnalyser: () => ({
      connect() {},
      getByteTimeDomainData(buffer) { buffer.fill(192); },
    }),
    createGain: () => ({
      connect() {},
      gain: {
        ramps: [],
        cancelScheduledValues(time) { this.cancelledAt = time; },
        setValueAtTime(value) { this.value = value; },
        linearRampToValueAtTime(value, end) { this.ramps.push({ value, end }); },
      },
    }),
  };
  const manager = createAudioManager({
    audioContextFactory: () => context,
    getVolume: () => 1,
    getActiveVideos: () => { scans++; return videos; },
    requestFrame: callback => { frame = callback; return 0; },
    cancelFrame: () => { frame = null; },
  });
  return {
    manager,
    add(muted = false, paused = false) {
      const video = { muted, paused };
      videos.push(video);
      manager.initialize(video);
      return video;
    },
    tick(ms) {
      context.currentTime = ms / 1000;
      frame?.(ms);
    },
    scans: () => scans,
  };
}

test('120Hz・9画面でも候補の検索と各動画の音量調整は毎秒20回に抑える', () => {
  const fixture = audioFixture();
  const videos = Array.from({ length: 9 }, () => fixture.add());
  const muted = fixture.add(true);
  const paused = fixture.add(false, true);
  for (let i = 0; i < 120; i++) fixture.tick(i * 1000 / 120);

  assert.equal(fixture.scans(), 20);
  for (const video of videos) assert.equal(video._gainNode.gain.ramps.length, 20);
  assert.equal(muted._gainNode.gain.ramps.length, 0);
  assert.equal(paused._gainNode.gain.ramps.length, 0);
});

test('50msで従来の60Hzの3回分まで音量を変化させ、ミュートは即時に反映する', () => {
  const fixture = audioFixture();
  const video = fixture.add();
  fixture.tick(0);
  const gain = video._gainNode.gain;
  const expected = 0.24 + (1 - 0.24) * 0.65 ** 3;
  assert.ok(Math.abs(gain.ramps[0].value - expected) < 1e-10);
  assert.equal(gain.ramps[0].end, 0.05);
  fixture.tick(25);
  fixture.manager.apply(video, true);
  assert.equal(gain.cancelledAt, 0.025);
  assert.equal(gain.value, 0);
});

test('音声OFF中は動画を初期化しても解析を再開せず、ONに戻すとすぐに解析する', () => {
  const fixture = audioFixture();
  fixture.manager.start();
  fixture.tick(0);
  fixture.manager.stop();
  const video = fixture.add(true);
  fixture.tick(100);
  assert.equal(fixture.scans(), 1);
  fixture.manager.apply(video, false);
  fixture.manager.start();
  fixture.tick(110);
  assert.equal(fixture.scans(), 2);
});

test('セル削除時は対象の音声だけを切断し、全リセットで残りを解放する', () => {
  const fixture = audioFixture();
  const removed = fixture.add();
  const retained = fixture.add();
  const disconnected = [];
  for (const [name, video] of Object.entries({ removed, retained })) {
    for (const node of video._audioNodes) {
      node.disconnect = () => disconnected.push(name);
    }
  }

  fixture.manager.release(removed);
  fixture.manager.release(removed);
  assert.deepEqual(disconnected, Array(4).fill('removed'));
  assert.equal(removed._audioSetup, undefined);
  assert.equal(removed._gainNode, undefined);
  fixture.tick(0);
  assert.equal(retained._gainNode.gain.ramps.length, 1);

  fixture.manager.reset();
  assert.deepEqual(disconnected, [...Array(4).fill('removed'), ...Array(4).fill('retained')]);
  assert.equal(retained._audioSetup, undefined);
});
