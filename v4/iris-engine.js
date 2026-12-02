(function (root) {
  'use strict';

  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 });
  const distance = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
  const dot = (a, b) => a.reduce((sum, value, i) => sum + value * b[i], 0);
  const eyeIds = [[33, 133, 159, 145, 468], [263, 362, 386, 374, 473]];
  const scaleFloors = [1, 0.04, 0.015, 0.12, 0.10];
  const featureCount = scaleFloors.length;

  function softClamp(value, extent) {
    if (!(Number.isFinite(extent) && extent > 0)) return value;
    // Preserve in-viewport accuracy and smoothly saturate in the margins.
    const margin = 0.15 * extent;
    const compress = overshoot => margin * (1 - 1 / (1 + overshoot / margin));
    if (value < 0) return -compress(-value);
    if (value > extent) return extent + compress(value - extent);
    return value;
  }

  // MediaPipe's bundled detector returns pixel-scaled keypoints, including z.
  function extractFeatures(points) {
    if (!points || points.length < 478) return null;
    const ids = [...eyeIds.flat(), 1, 152, 10, 234, 454];
    if (ids.some(i => !points[i] || ![points[i].x, points[i].y, points[i].z ?? 0].every(Number.isFinite))) return null;
    const get = i => ({ ...points[i], z: points[i].z ?? 0 });
    const a = mid(get(33), get(133));
    const b = mid(get(263), get(362));
    const iod = distance(a, b);
    if (iod <= 0) return null;
    const ux = (b.x - a.x) / iod;
    const uy = (b.y - a.y) / iod;
    const horizontal = (p, q) => (p.x - q.x) * ux + (p.y - q.y) * uy;
    const vertical = (p, q) => (p.y - q.y) * ux - (p.x - q.x) * uy;

    const eyes = eyeIds.map(([outer, inner, upper, lower, iris]) => {
      const [o, n, u, l, p] = [outer, inner, upper, lower, iris].map(get);
      const width = distance(o, n);
      const height = vertical(l, u);
      if (!(width > 0 && height / width >= 0.14)) return null;
      const socket = mid(o, n);
      return [horizontal(p, socket) / width, vertical(p, socket) / iod];
    });
    if (eyes.some(eye => !eye)) return null;
    const [x, y] = eyes[0].map((value, i) => (value + eyes[1][i]) / 2);
    const [nose, chin, forehead, cheekA, cheekB] = [1, 152, 10, 234, 454].map(get);
    const cheekCenter = mid(cheekA, cheekB);
    const faceHeight = vertical(chin, forehead);
    const cheekWidth = distance(cheekA, cheekB);
    if (faceHeight <= 0 || cheekWidth <= 0) return null;
    const yaw = (horizontal(nose, cheekCenter) + (cheekB.z - cheekA.z) / 2) / cheekWidth;
    const pitch = vertical(nose, mid(forehead, chin)) / faceHeight;
    const features = [1, x, y, yaw, pitch];
    return features.every(Number.isFinite) ? features : null;
  }

  function train(samples, lambda, axis) {
    const size = featureCount;
    const means = Array.from({ length: size }, (_, i) =>
      i ? samples.reduce((sum, s) => sum + s.features[i], 0) / samples.length : 0);
    const scales = means.map((mean, i) => i
      ? Math.max(scaleFloors[i], Math.sqrt(samples.reduce((sum, s) => sum + (s.features[i] - mean) ** 2, 0) / samples.length))
      : 1);
    const standardize = features => means.map((mean, i) => (features[i] - mean) / scales[i]);
    const penalties = axis === 'x' ? [0, 1, 4, 4, 16] : [0, 4, 1, 16, 4];
    const rows = Array.from({ length: size }, (_, i) =>
      Array.from({ length: size + 1 }, (_, j) => i === j ? lambda * penalties[i] : 0));
    for (const sample of samples) {
      const f = standardize(sample.features);
      const targets = [...f, sample[axis]];
      rows.forEach((row, i) => targets.forEach((value, j) => { row[j] += f[i] * value; }));
    }
    for (let i = 0; i < size; i++) {
      let pivotRow = i;
      for (let j = i + 1; j < size; j++) {
        if (Math.abs(rows[j][i]) > Math.abs(rows[pivotRow][i])) pivotRow = j;
      }
      [rows[i], rows[pivotRow]] = [rows[pivotRow], rows[i]];
      const pivot = rows[i][i];
      for (let k = i; k <= size; k++) rows[i][k] /= pivot;
      for (let j = 0; j < size; j++) {
        if (j === i) continue;
        const factor = rows[j][i];
        for (let k = i; k <= size; k++) rows[j][k] -= factor * rows[i][k];
      }
    }
    const weights = rows.map(row => row[size]);
    return { weights, predict: features => dot(standardize(features), weights) };
  }

  function fitRidge(samples) {
    if (samples.length < 3 || samples.some(s => s.features?.length !== featureCount ||
      ![...s.features, s.x, s.y].every(Number.isFinite))) {
      throw new Error('Not enough valid iris calibration samples');
    }
    const groups = new Map();
    for (const sample of samples) {
      const key = sample.pointIndex ?? `${sample.x},${sample.y}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(sample);
    }
    if (groups.size < 3) throw new Error('Not enough distinct iris calibration points');
    const points = [...groups.values()];
    const folds = points.map(heldOut => ({
      heldOut,
      training: points.filter(point => point !== heldOut).flat(),
    }));
    const candidates = [0.05, 0.2, 0.5, 2, 5, 15, 40];
    let lambdaX, lambdaY, bestX = Infinity, bestY = Infinity;
    for (const lambda of candidates) {
      let lossX = 0, lossY = 0;
      // Fit normalization on training points only; give each held-out point equal weight.
      for (const { heldOut, training } of folds) {
        const xFit = train(training, lambda, 'x');
        const yFit = train(training, lambda, 'y');
        let pointLossX = 0, pointLossY = 0;
        for (const sample of heldOut) {
          pointLossX += (xFit.predict(sample.features) - sample.x) ** 2;
          pointLossY += (yFit.predict(sample.features) - sample.y) ** 2;
        }
        lossX += pointLossX / heldOut.length;
        lossY += pointLossY / heldOut.length;
      }
      if (lossX < bestX) { bestX = lossX; lambdaX = lambda; }
      if (lossY < bestY) { bestY = lossY; lambdaY = lambda; }
    }
    const xFit = train(samples, lambdaX, 'x');
    const yFit = train(samples, lambdaY, 'y');
    const predict = features => ({ x: xFit.predict(features), y: yFit.predict(features) });
    // Reject calibrations that compress either axis, rather than reporting success.
    const predictions = samples.map(sample => predict(sample.features));
    const span = (values, axis) => Math.max(...values.map(v => v[axis])) - Math.min(...values.map(v => v[axis]));
    if (['x', 'y'].some(axis => !(span(samples, axis) > 0 &&
      span(predictions, axis) >= 0.5 * span(samples, axis)))) {
      throw new Error('Insufficient gaze range in calibration');
    }
    return {
      lambdaX, lambdaY,
      cvErrorX: Math.sqrt(bestX / points.length),
      cvErrorY: Math.sqrt(bestY / points.length),
      weightsX: xFit.weights,
      weightsY: yFit.weights,
      predict(features, width = root.innerWidth, height = root.innerHeight) {
        const { x, y } = predict(features);
        return { x: softClamp(x, width), y: softClamp(y, height) };
      },
    };
  }

  class OneEuro {
    update(value, timestamp) {
      const dt = (timestamp - this.time) / 1000;
      if (!(dt > 0 && dt < 0.25)) {
        this.time = timestamp;
        this.raw = this.filtered = value;
        this.velocity = 0;
        return value;
      }
      const alpha = cutoff => 1 / (1 + 1 / (2 * Math.PI * cutoff * dt));
      this.velocity += alpha(1) * ((value - this.raw) / dt - this.velocity);
      this.filtered += alpha(1.2 + 0.025 * Math.abs(this.velocity)) * (value - this.filtered);
      this.raw = value;
      this.time = timestamp;
      return this.filtered;
    }
  }

  const stopMediaStream = stream => stream.getTracks().forEach(track => track.stop());

  // The browser and detector promises cannot be aborted directly.
  function waitForCameraStep(operation, signal, name, disposeLate = () => {}) {
    return new Promise((resolve, reject) => {
      if (signal.aborted) { reject(signal.reason); return; }
      let abandoned = false;
      const cleanup = () => {
        clearTimeout(timer);
        signal.removeEventListener('abort', abort);
      };
      const fail = error => {
        abandoned = true;
        cleanup();
        reject(error);
      };
      const abort = () => fail(signal.reason);
      const timer = setTimeout(() => fail(new DOMException(`${name} timed out after 20 seconds`, 'TimeoutError')), 20000);
      signal.addEventListener('abort', abort, { once: true });
      Promise.resolve().then(() => {
        if (!abandoned) return operation();
      }).then(value => {
        cleanup();
        if (abandoned) return value == null ? undefined : disposeLate(value);
        resolve(value);
      }, error => {
        cleanup();
        reject(error);
      }).catch(console.warn);
    });
  }

  class IrisTracker {
    constructor() {
      this.reset();
    }

    reset() {
      this.latest = this.model = null;
      this.samples = [];
      this.resetFilters();
    }

    resetFilters() {
      this.xFilter = new OneEuro();
      this.yFilter = new OneEuro();
    }

    async begin(constraints, listener, onError) {
      this.end();
      const session = { startup: new AbortController() };
      const { signal } = session.startup;
      this.session = session;
      try {
        const bundle = root.webgazer;
        bundle.params.faceMeshSolutionPath = new URL('../mediapipe/face_mesh/', document.baseURI).href;
        const stream = await waitForCameraStep(
          () => navigator.mediaDevices.getUserMedia(constraints), signal, 'Camera access', stopMediaStream);
        session.stream = stream;
        signal.throwIfAborted();
        const video = session.video = document.createElement('video');
        video.id = 'webgazerVideoFeed'; // Existing camera-adjustment preview lookup.
        video.muted = video.playsInline = true;
        video.style.cssText = 'position:fixed;left:-10000px;width:1px;height:1px;';
        document.body.append(video);
        video.srcObject = session.stream;
        await waitForCameraStep(() => video.play(), signal, 'Camera playback');
        const detector = session.detector = await waitForCameraStep(
          () => new bundle.tracker.TFFaceMesh().init(), signal, 'FaceMesh initialization', value => value.dispose());
        signal.throwIfAborted();
        detector.faceMeshSolution.setOptions({ refineLandmarks: true });
        const frame = async now => {
          if (!session.running || this.session !== session) return;
          const generation = session.generation;
          try {
            session.pending = detector.estimateFaces(video);
            const faces = await session.pending;
            if (!session.running || this.session !== session || generation !== session.generation) return;
            const features = extractFeatures(faces?.[0]?.keypoints);
            this.latest = features && { features, now };
            if (features && this.model) {
              const { x: rawX, y: rawY } = this.model.predict(features);
              listener({ x: this.xFilter.update(rawX, now), y: this.yFilter.update(rawY, now), rawX, rawY }, now - session.start);
            }
            schedule();
          } catch (error) {
            if (session.running && this.session === session && generation === session.generation) onError(error);
          }
        };
        const schedule = () => {
          session.frame = video.requestVideoFrameCallback
            ? video.requestVideoFrameCallback(frame)
            : requestAnimationFrame(now => {
              if (session.lastTime === video.currentTime) { schedule(); return; }
              session.lastTime = video.currentTime;
              void frame(now);
            });
        };
        session.start = performance.now();
        session.schedule = schedule;
        this.resume();
      } catch (error) {
        if (this.session === session) this.end();
        else this.dispose(session);
        throw error;
      }
    }

    resume() {
      const s = this.session;
      if (!s?.schedule || s.running) return;
      s.running = true;
      const generation = s.generation = (s.generation ?? 0) + 1;
      this.latest = null;
      this.resetFilters();
      const start = () => {
        if (s.running && this.session === s && generation === s.generation) s.schedule();
      };
      if (s.pending) s.pending.then(start, () => {});
      else start();
    }

    pause() {
      const s = this.session;
      if (!s) return;
      s.running = false;
      this.latest = null;
      if (s.frame == null) return;
      if (s.video?.cancelVideoFrameCallback) s.video.cancelVideoFrameCallback(s.frame);
      else cancelAnimationFrame(s.frame);
    }

    end() {
      const s = this.session;
      if (!s) return;
      s.startup.abort();
      this.pause();
      this.session = null;
      this.reset();
      this.dispose(s);
    }

    dispose(s) {
      if (s.stream) stopMediaStream(s.stream);
      s.stream = null;
      if (s.video) {
        s.video.srcObject = null;
        s.video.remove();
      }
      const detector = s.detector;
      s.detector = null;
      if (detector) Promise.resolve(s.pending).catch(() => {}).then(() => detector.dispose()).catch(console.warn);
    }
  }

  const api = { extractFeatures, fitRidge, OneEuro, IrisTracker, waitForCameraStep, stopMediaStream };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.IrisEngine = api;
})(globalThis);
