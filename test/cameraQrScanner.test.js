import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createCameraQrScanner,
  supportsCameraQrScanning
} from '../eventsFrontend-ui/js/cameraQrScanner.js';

function createHarness(results = []) {
  let nextFrameId = 0;
  const frames = new Map();
  let getUserMediaConstraints;
  let detectorOptions;

  const tracks = [{
    stopped: false,
    stop() {
      this.stopped = true;
    }
  }];
  const stream = {
    getTracks() {
      return tracks;
    }
  };
  class FakeBarcodeDetector {
    constructor(options) {
      detectorOptions = options;
    }

    async detect() {
      const result = results.shift();
      if (result instanceof Error) throw result;
      return result ?? [];
    }
  }

  const browser = {
    isSecureContext: true,
    BarcodeDetector: FakeBarcodeDetector,
    navigator: {
      mediaDevices: {
        async getUserMedia(constraints) {
          getUserMediaConstraints = constraints;
          return stream;
        }
      }
    },
    requestAnimationFrame(callback) {
      const id = ++nextFrameId;
      frames.set(id, callback);
      return id;
    },
    cancelAnimationFrame(id) {
      frames.delete(id);
    }
  };
  const video = {
    readyState: 2,
    srcObject: null,
    async play() {}
  };

  return {
    browser,
    video,
    stream,
    tracks,
    get detectorOptions() {
      return detectorOptions;
    },
    get getUserMediaConstraints() {
      return getUserMediaConstraints;
    },
    async runFrame() {
      const [id, callback] = frames.entries().next().value ?? [];
      assert.ok(callback, 'expected a scheduled camera frame');
      frames.delete(id);
      await callback();
    },
    get scheduledFrameCount() {
      return frames.size;
    }
  };
}

test('camera QR scanning requires secure context, camera access, and BarcodeDetector', () => {
  const harness = createHarness();
  assert.equal(supportsCameraQrScanning(harness.browser), true);
  assert.equal(supportsCameraQrScanning({ ...harness.browser, isSecureContext: false }), false);
  assert.equal(supportsCameraQrScanning({}), false);
});

test('camera scanner decodes one QR code and releases the camera before callback', async () => {
  const harness = createHarness([
    [{ rawValue: '  signed-ticket-code  ' }],
    [{ rawValue: 'another-code' }]
  ]);
  const decoded = [];
  const scanner = createCameraQrScanner({
    video: harness.video,
    browser: harness.browser,
    onCode(code) {
      decoded.push(code);
      assert.equal(harness.video.srcObject, null);
      assert.equal(harness.tracks[0].stopped, true);
    },
    onError(error) {
      throw error;
    }
  });

  assert.equal(await scanner.start(), true);
  assert.deepEqual(harness.detectorOptions, { formats: ['qr_code'] });
  assert.deepEqual(harness.getUserMediaConstraints, {
    audio: false,
    video: { facingMode: { ideal: 'environment' } }
  });

  await harness.runFrame();

  assert.deepEqual(decoded, ['signed-ticket-code']);
  assert.equal(scanner.scanning, false);
  assert.equal(harness.scheduledFrameCount, 0);
});

test('stopping the scanner cancels pending frames and stops all camera tracks', async () => {
  const harness = createHarness();
  const scanner = createCameraQrScanner({
    video: harness.video,
    browser: harness.browser,
    onCode() {
      assert.fail('No QR code should be decoded.');
    },
    onError(error) {
      throw error;
    }
  });

  await scanner.start();
  scanner.stop();

  assert.equal(scanner.scanning, false);
  assert.equal(harness.video.srcObject, null);
  assert.equal(harness.scheduledFrameCount, 0);
  assert.equal(harness.tracks[0].stopped, true);
});

test('camera detector failures stop the stream and surface the error', async () => {
  const harness = createHarness([new Error('Frame decoding failed.')]);
  let reportedError;
  const scanner = createCameraQrScanner({
    video: harness.video,
    browser: harness.browser,
    onCode() {
      assert.fail('No QR code should be decoded.');
    },
    onError(error) {
      reportedError = error;
    }
  });

  await scanner.start();
  await harness.runFrame();

  assert.equal(reportedError.message, 'Frame decoding failed.');
  assert.equal(scanner.scanning, false);
  assert.equal(harness.video.srcObject, null);
  assert.equal(harness.tracks[0].stopped, true);
  assert.equal(harness.scheduledFrameCount, 0);
});
