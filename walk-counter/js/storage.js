const STORAGE_KEY = "walk-counter-state-v1";
const SCHEMA_VERSION = 1;
const MAX_HISTORY_DAYS = 730;

export const DEFAULT_SETTINGS = Object.freeze({
  dailyGoal: 10000,
  weightKg: 70,
  strideLengthM: 0.75,
  calorieFactor: 0.5,
  theme: "system",
  detectionThreshold: 1.8,
  minimumStepInterval: 280,
  smoothingWindow: 6,
  peakSensitivity: 0.8
});

function clamp(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, value));
}

function finiteNumber(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function integer(value, fallback) {
  return Math.round(finiteNumber(value, fallback));
}

export function localDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function dateFromKey(key) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(key))) {
    return null;
  }

  const [year, month, day] = key.split("-").map(Number);
  const date = new Date(year, month - 1, day, 12, 0, 0, 0);

  return Number.isNaN(date.getTime()) ? null : date;
}

function sanitizeSettings(settings = {}) {
  const theme = ["system", "light", "dark"].includes(settings.theme)
    ? settings.theme
    : DEFAULT_SETTINGS.theme;

  return {
    dailyGoal: clamp(
      integer(settings.dailyGoal, DEFAULT_SETTINGS.dailyGoal),
      100,
      100000
    ),
    weightKg: clamp(
      finiteNumber(settings.weightKg, DEFAULT_SETTINGS.weightKg),
      20,
      350
    ),
    strideLengthM: clamp(
      finiteNumber(settings.strideLengthM, DEFAULT_SETTINGS.strideLengthM),
      0.2,
      2
    ),
    calorieFactor: clamp(
      finiteNumber(settings.calorieFactor, DEFAULT_SETTINGS.calorieFactor),
      0.1,
      2
    ),
    theme,
    detectionThreshold: clamp(
      finiteNumber(
        settings.detectionThreshold,
        DEFAULT_SETTINGS.detectionThreshold
      ),
      0.5,
      8
    ),
    minimumStepInterval: clamp(
      integer(
        settings.minimumStepInterval,
        DEFAULT_SETTINGS.minimumStepInterval
      ),
      200,
      1000
    ),
    smoothingWindow: clamp(
      integer(settings.smoothingWindow, DEFAULT_SETTINGS.smoothingWindow),
      2,
      20
    ),
    peakSensitivity: clamp(
      finiteNumber(settings.peakSensitivity, DEFAULT_SETTINGS.peakSensitivity),
      0.1,
      4
    )
  };
}

function sanitizeHistory(history) {
  if (!history || typeof history !== "object" || Array.isArray(history)) {
    return {};
  }

  const result = {};

  Object.entries(history).forEach(([key, value]) => {
    if (dateFromKey(key)) {
      result[key] = clamp(integer(value, 0), 0, 10000000);
    }
  });

  return trimHistory(result);
}

function trimHistory(history) {
  const keys = Object.keys(history).sort();

  if (keys.length <= MAX_HISTORY_DAYS) {
    return history;
  }

  const retained = {};

  keys.slice(-MAX_HISTORY_DAYS).forEach((key) => {
    retained[key] = history[key];
  });

  return retained;
}

function createDefaultState() {
  const today = localDateKey();

  return {
    version: SCHEMA_VERSION,
    activeDate: today,
    todaySteps: 0,
    trackingSeconds: 0,
    history: {},
    durationHistory: {},
    settings: { ...DEFAULT_SETTINGS },
    lastActiveAt: Date.now()
  };
}

function sanitizeDurationHistory(history) {
  if (!history || typeof history !== "object" || Array.isArray(history)) {
    return {};
  }

  const result = {};

  Object.entries(history).forEach(([key, value]) => {
    if (dateFromKey(key)) {
      result[key] = clamp(integer(value, 0), 0, 86400);
    }
  });

  return result;
}

function sanitizeState(candidate) {
  if (!candidate || typeof candidate !== "object") {
    return createDefaultState();
  }

  const activeDate = dateFromKey(candidate.activeDate)
    ? candidate.activeDate
    : localDateKey();

  return {
    version: SCHEMA_VERSION,
    activeDate,
    todaySteps: clamp(integer(candidate.todaySteps, 0), 0, 10000000),
    trackingSeconds: clamp(integer(candidate.trackingSeconds, 0), 0, 86400),
    history: sanitizeHistory(candidate.history),
    durationHistory: sanitizeDurationHistory(candidate.durationHistory),
    settings: sanitizeSettings(candidate.settings),
    lastActiveAt: finiteNumber(candidate.lastActiveAt, Date.now())
  };
}

function readStoredState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);

    if (!raw) {
      return createDefaultState();
    }

    return sanitizeState(JSON.parse(raw));
  } catch (error) {
    console.warn("Walk Counter could not read stored data.", error);
    return createDefaultState();
  }
}

function writeStoredState(state) {
  const safeState = sanitizeState(state);

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(safeState));
    return true;
  } catch (error) {
    console.warn("Walk Counter could not save data.", error);
    return false;
  }
}

function rolloverState(state, now = new Date()) {
  const currentKey = localDateKey(now);

  if (state.activeDate === currentKey) {
    return state;
  }

  if (dateFromKey(state.activeDate)) {
    state.history[state.activeDate] = Math.max(
      state.history[state.activeDate] || 0,
      state.todaySteps
    );

    state.durationHistory[state.activeDate] = Math.max(
      state.durationHistory[state.activeDate] || 0,
      state.trackingSeconds
    );
  }

  state.activeDate = currentKey;
  state.todaySteps = 0;
  state.trackingSeconds = 0;
  state.history = trimHistory(state.history);
  state.lastActiveAt = Date.now();

  return state;
}

export function loadState() {
  const state = rolloverState(readStoredState());
  writeStoredState(state);
  return structuredCloneSafe(state);
}

export function saveState(candidate) {
  const state = rolloverState(sanitizeState(candidate));
  state.lastActiveAt = Date.now();

  if (!writeStoredState(state)) {
    throw new Error("Storage is unavailable or full.");
  }

  return structuredCloneSafe(state);
}

export function addStep(amount = 1) {
  const state = rolloverState(readStoredState());
  const increment = clamp(integer(amount, 1), 1, 100);

  state.todaySteps = clamp(
    state.todaySteps + increment,
    0,
    10000000
  );

  state.lastActiveAt = Date.now();

  if (!writeStoredState(state)) {
    throw new Error("The step could not be saved.");
  }

  return structuredCloneSafe(state);
}

export function addTrackingSeconds(seconds) {
  const state = rolloverState(readStoredState());

  state.trackingSeconds = clamp(
    state.trackingSeconds + clamp(integer(seconds, 0), 0, 3600),
    0,
    86400
  );

  state.lastActiveAt = Date.now();
  writeStoredState(state);

  return structuredCloneSafe(state);
}

export function updateSettings(patch) {
  const state = rolloverState(readStoredState());

  state.settings = sanitizeSettings({
    ...state.settings,
    ...patch
  });

  state.lastActiveAt = Date.now();

  if (!writeStoredState(state)) {
    throw new Error("Settings could not be saved.");
  }

  return structuredCloneSafe(state);
}

export function resetToday() {
  const state = rolloverState(readStoredState());

  state.todaySteps = 0;
  state.trackingSeconds = 0;
  state.lastActiveAt = Date.now();

  if (!writeStoredState(state)) {
    throw new Error("Today's activity could not be reset.");
  }

  return structuredCloneSafe(state);
}

export function clearAllActivity() {
  const previous = rolloverState(readStoredState());
  const fresh = createDefaultState();

  fresh.settings = previous.settings;

  if (!writeStoredState(fresh)) {
    throw new Error("Activity data could not be cleared.");
  }

  return structuredCloneSafe(fresh);
}

export function exportBackup() {
  const state = rolloverState(readStoredState());
  writeStoredState(state);

  return JSON.stringify(
    {
      application: "Walk Counter",
      exportedAt: new Date().toISOString(),
      schemaVersion: SCHEMA_VERSION,
      data: state
    },
    null,
    2
  );
}

export function importBackup(text) {
  let parsed;

  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("The selected file is not valid JSON.");
  }

  const candidate = parsed?.data || parsed;

  if (!candidate || typeof candidate !== "object") {
    throw new Error("This file does not contain a Walk Counter backup.");
  }

  const imported = rolloverState(sanitizeState(candidate));

  if (!writeStoredState(imported)) {
    throw new Error("The imported backup could not be saved.");
  }

  return structuredCloneSafe(imported);
}

export function getStepsForDate(state, key) {
  if (key === state.activeDate) {
    return state.todaySteps;
  }

  return state.history[key] || 0;
}

function structuredCloneSafe(value) {
  if (typeof structuredClone === "function") {
    return structuredClone(value);
  }

  return JSON.parse(JSON.stringify(value));
}