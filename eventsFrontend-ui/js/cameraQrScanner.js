export function supportsCameraQrScanning(browser = globalThis) {
  return browser.isSecureContext !== false &&
    typeof browser.BarcodeDetector === 'function' &&
    typeof browser.navigator?.mediaDevices?.getUserMedia === 'function' &&
    typeof browser.requestAnimationFrame === 'function' &&
    typeof browser.cancelAnimationFrame === 'function';
}

export function createCameraQrScanner({ video, onCode, onError, browser = globalThis }) {
  if (!video || typeof video !== 'object') {
    throw new TypeError('A video element is required.');
  }
  if (typeof onCode !== 'function' || typeof onError !== 'function') {
    throw new TypeError('Code and error handlers are required.');
  }

  let stream = null;
  let detector = null;
  let frameId = null;
  let session = 0;
  let scanning = false;
  let starting = false;
  let detecting = false;

  function stopTracks(mediaStream) {
    for (const track of mediaStream?.getTracks() ?? []) {
      track.stop();
    }
  }

  function stop() {
    session += 1;
    scanning = false;
    detector = null;
    if (frameId !== null) {
      browser.cancelAnimationFrame(frameId);
      frameId = null;
    }
    if (stream) {
      stopTracks(stream);
      stream = null;
    }
    video.srcObject = null;
  }

  function scheduleFrame(activeSession) {
    frameId = browser.requestAnimationFrame(() => scanFrame(activeSession));
  }

  async function scanFrame(activeSession) {
    frameId = null;
    if (!scanning || activeSession !== session) return;

    if (video.readyState >= 2 && !detecting) {
      detecting = true;
      let results;
      try {
        results = await detector.detect(video);
      } catch (error) {
        if (scanning && activeSession === session) {
          stop();
          onError(error);
        }
        return;
      } finally {
        detecting = false;
      }

      if (!scanning || activeSession !== session) return;

      const code = results.find((result) =>
        typeof result?.rawValue === 'string' && result.rawValue.trim()
      )?.rawValue.trim();

      if (code) {
        stop();
        onCode(code);
        return;
      }
    }

    if (scanning && activeSession === session) {
      scheduleFrame(activeSession);
    }
  }

  async function start() {
    if (!supportsCameraQrScanning(browser)) {
      throw new Error('Camera QR scanning is not supported in this browser or context.');
    }
    if (starting || scanning) return false;

    starting = true;
    const activeSession = ++session;
    try {
      const nextDetector = new browser.BarcodeDetector({ formats: ['qr_code'] });
      const nextStream = await browser.navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' } }
      });

      if (activeSession !== session) {
        stopTracks(nextStream);
        return false;
      }

      stream = nextStream;
      detector = nextDetector;
      video.srcObject = stream;
      await video.play();

      if (activeSession !== session) {
        stop();
        return false;
      }

      scanning = true;
      scheduleFrame(activeSession);
      return true;
    } catch (error) {
      if (activeSession !== session) return false;
      stop();
      throw error;
    } finally {
      starting = false;
    }
  }

  return Object.freeze({
    start,
    stop,
    get scanning() {
      return scanning;
    }
  });
}
