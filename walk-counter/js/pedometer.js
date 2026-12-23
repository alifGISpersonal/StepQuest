const GRAVITY_FILTER_ALPHA = 0.82;
const MAX_STEP_INTERVAL = 2000;
const MIN_VALID_SAMPLE_INTERVAL = 5;
const MAX_VALID_SAMPLE_INTERVAL = 1000;

export class Pedometer {
  constructor({ onStep, onStatus, getSettings }) {
    this.onStep = onStep;
    this.onStatus = onStatus;
    this.getSettings = getSettings;

    this.running = false;
    this.listenerAttached = false;
    this.boundMotionHandler = this.handleMotion.bind(this);

    this.resetDetector();
  }

  isSupported() {
    return "DeviceMotionEvent" in window;
  }

  async requestPermission() {
    if (!this.isSupported()) {
      throw new Error(
        "Motion sensors are not available in this browser or device."
      );
    }

    if (
      typeof DeviceMotionEvent.requestPermission === "function"
    ) {
      let result;

      try {
        result = await DeviceMotionEvent.requestPermission();
      } catch {
        throw new Error(
          "Motion permission could not be requested. Try again from the Start button."
        );
      }

      if (result !== "granted") {
        throw new Error(
          "Motion permission was denied. Enable motion access in your browser settings and try again."
        );
      }
    }

    return true;
  }

  async start() {
    if (this.running) {
      return;
    }

    await this.requestPermission();

    this.resetDetector();
    this.running = true;

    if (!this.listenerAttached) {
      window.addEventListener("devicemotion", this.boundMotionHandler, {
        passive: true
      });
      this.listenerAttached = true;
    }

    this.onStatus?.({
      type: "success",
      message: "Tracking is active. Keep Walk Counter visible while walking."
    });
  }

  stop(message = "Tracking is paused.") {
    this.running = false;

    if (this.listenerAttached) {
      window.removeEventListener("devicemotion", this.boundMotionHandler);
      this.listenerAttached = false;
    }

    this.resetDetector();

    this.onStatus?.({
      type: "info",
      message
    });
  }

  destroy() {
    this.stop();
    this.onStep = null;
    this.onStatus = null;
  }

  resetDetector() {
    this.gravity = { x: 0, y: 0, z: 0 };
    this.gravityInitialized = false;
    this.samples = [];
    this.previousValues = [0, 0];
    this.lastStepAt = 0;
    this.lastSampleAt = 0;
    this.awaitingReset = false;
    this.sampleCount = 0;
    this.validSampleReceived = false;
  }

  handleMotion(event) {
    if (!this.running) {
      return;
    }

    const now = performance.now();

    if (this.lastSampleAt > 0) {
      const sampleInterval = now - this.lastSampleAt;

      if (
        sampleInterval < MIN_VALID_SAMPLE_INTERVAL ||
        sampleInterval > MAX_VALID_SAMPLE_INTERVAL
      ) {
        this.lastSampleAt = now;

        if (sampleInterval > MAX_VALID_SAMPLE_INTERVAL) {
          this.resetSignalState();
        }

        return;
      }
    }

    this.lastSampleAt = now;

    const vector = this.readLinearAcceleration(event);

    if (!vector) {
      if (!this.validSampleReceived && this.sampleCount > 30) {
        this.onStatus?.({
          type: "warning",
          message:
            "No usable accelerometer data is being received. Check browser and device motion permissions."
        });
      }

      this.sampleCount += 1;
      return;
    }

    this.validSampleReceived = true;
    this.sampleCount += 1;

    const magnitude = Math.hypot(vector.x, vector.y, vector.z);

    if (!Number.isFinite(magnitude) || magnitude > 40) {
      return;
    }

    const settings = this.getSettings();
    const smoothed = this.smooth(
      magnitude,
      settings.smoothingWindow
    );

    this.detectPeak(smoothed, now, settings);
  }

  readLinearAcceleration(event) {
    const acceleration = event.acceleration;

    if (this.isFiniteVector(acceleration)) {
      return {
        x: acceleration.x,
        y: acceleration.y,
        z: acceleration.z
      };
    }

    const includingGravity = event.accelerationIncludingGravity;

    if (!this.isFiniteVector(includingGravity)) {
      return null;
    }

    if (!this.gravityInitialized) {
      this.gravity = {
        x: includingGravity.x,
        y: includingGravity.y,
        z: includingGravity.z
      };
      this.gravityInitialized = true;
      return { x: 0, y: 0, z: 0 };
    }

    this.gravity.x =
      GRAVITY_FILTER_ALPHA * this.gravity.x +
      (1 - GRAVITY_FILTER_ALPHA) * includingGravity.x;

    this.gravity.y =
      GRAVITY_FILTER_ALPHA * this.gravity.y +
      (1 - GRAVITY_FILTER_ALPHA) * includingGravity.y;

    this.gravity.z =
      GRAVITY_FILTER_ALPHA * this.gravity.z +
      (1 - GRAVITY_FILTER_ALPHA) * includingGravity.z;

    return {
      x: includingGravity.x - this.gravity.x,
      y: includingGravity.y - this.gravity.y,
      z: includingGravity.z - this.gravity.z
    };
  }

  isFiniteVector(vector) {
    return Boolean(
      vector &&
      Number.isFinite(vector.x) &&
      Number.isFinite(vector.y) &&
      Number.isFinite(vector.z)
    );
  }

  smooth(value, requestedWindow) {
    const windowSize = Math.max(
      2,
      Math.min(20, Math.round(Number(requestedWindow) || 6))
    );

    this.samples.push(value);

    while (this.samples.length > windowSize) {
      this.samples.shift();
    }

    return (
      this.samples.reduce((total, sample) => total + sample, 0) /
      this.samples.length
    );
  }

  detectPeak(value, now, settings) {
    this.previousValues.push(value);

    if (this.previousValues.length < 3) {
      return;
    }

    const [before, candidate, after] = this.previousValues;
    this.previousValues.shift();

    const threshold = Number(settings.detectionThreshold) || 1.8;
    const sensitivity = Number(settings.peakSensitivity) || 0.8;
    const resetThreshold = Math.max(0.2, threshold * 0.45);
    const minInterval = Number(settings.minimumStepInterval) || 280;
    const timeSinceStep = now - this.lastStepAt;

    if (candidate < resetThreshold) {
      this.awaitingReset = false;
    }

    const localPeak = candidate > before && candidate >= after;
    const sufficientProminence =
      candidate - Math.min(before, after) >= sensitivity * 0.15;
    const cadenceValid =
      this.lastStepAt === 0 ||
      (
        timeSinceStep >= minInterval &&
        timeSinceStep <= MAX_STEP_INTERVAL
      );

    const firstStepValid =
      this.lastStepAt === 0 && now > 500;

    if (
      localPeak &&
      sufficientProminence &&
      candidate >= threshold &&
      !this.awaitingReset &&
      (cadenceValid || firstStepValid)
    ) {
      this.lastStepAt = now;
      this.awaitingReset = true;
      this.onStep?.({
        timestamp: Date.now(),
        magnitude: candidate
      });
    }
  }

  resetSignalState() {
    this.samples = [];
    this.previousValues = [0, 0];
    this.awaitingReset = false;
    this.lastStepAt = 0;
  }
}