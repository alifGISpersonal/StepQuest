import {
  addStep,
  addTrackingSeconds,
  loadState
} from "./storage.js";

import { Pedometer } from "./pedometer.js";

import {
  initializeDashboard,
  renderDashboard,
  renderHistory,
  setStatus
} from "./dashboard.js";

import {
  applyTheme,
  initializeSettings,
  populateSettings
} from "./settings.js";

let state;
let pedometer;
let tracking = false;
let weekOffset = 0;
let sessionStartedAt = 0;
let durationTimer = null;
let toastTimer = null;

const trackingButton = document.querySelector("#tracking-button");
const trackingLabel = trackingButton.querySelector(".button-label");
const trackingIcon = trackingButton.querySelector(".button-icon");
const views = [...document.querySelectorAll(".view")];
const navButtons = [...document.querySelectorAll(".nav-button")];
const toast = document.querySelector("#toast");

initialize();

function initialize() {
  state = loadState();

  initializeDashboard();
  applyTheme(state.settings.theme);
  renderAll();

  pedometer = new Pedometer({
    getSettings: () => state.settings,
    onStep: handleStep,
    onStatus: ({ message, type }) => setStatus(message, type)
  });

  initializeNavigation();
  initializeTracking();
  initializeHistoryNavigation();
  initializeSettingsUI();
  initializeLifecycle();
  initializeThemeListener();
  registerServiceWorker();

  if (!pedometer.isSupported()) {
    trackingButton.disabled = true;
    setStatus(
      "This browser does not provide DeviceMotion sensor access. Try Android Chrome on a device with motion sensors.",
      "error"
    );
  }
}

function initializeNavigation() {
  navButtons.forEach((button) => {
    button.addEventListener("click", () => {
      showView(button.dataset.target);
    });
  });

  document
    .querySelector("#header-settings-button")
    .addEventListener("click", () => showView("settings"));
}

function showView(target) {
  views.forEach((view) => {
    const active = view.dataset.view === target;
    view.hidden = !active;
    view.classList.toggle("active", active);
  });

  navButtons.forEach((button) => {
    const active = button.dataset.target === target;
    button.classList.toggle("active", active);

    if (active) {
      button.setAttribute("aria-current", "page");
    } else {
      button.removeAttribute("aria-current");
    }
  });

  if (target === "activity") {
    state = loadState();
    renderHistory(state, weekOffset);
  }

  if (target === "settings") {
    populateSettings(state.settings);
  }

  window.scrollTo({ top: 0, behavior: "smooth" });
}

function initializeTracking() {
  trackingButton.addEventListener("click", async () => {
    if (tracking) {
      stopTracking("Tracking is paused. Press Start to continue.");
      return;
    }

    trackingButton.disabled = true;
    trackingLabel.textContent = "Starting…";

    try {
      state = loadState();
      renderAll();

      await pedometer.start();

      tracking = true;
      sessionStartedAt = Date.now();
      updateTrackingButton();
      startDurationTimer();
    } catch (error) {
      tracking = false;
      updateTrackingButton();

      setStatus(
        error.message ||
          "Motion tracking could not be started on this device.",
        "error"
      );
    } finally {
      trackingButton.disabled = false;
    }
  });
}

function handleStep() {
  if (!tracking || document.hidden) {
    return;
  }

  try {
    state = addStep(1);
    renderDashboard(state);

    if (weekOffset === 0) {
      renderHistory(state, weekOffset);
    }
  } catch (error) {
    stopTracking("Tracking stopped because activity could not be saved.");
    showToast(error.message);
  }
}

function startDurationTimer() {
  clearInterval(durationTimer);

  durationTimer = setInterval(() => {
    if (!tracking || document.hidden) {
      return;
    }

    try {
      state = addTrackingSeconds(15);
      sessionStartedAt = Date.now();
      renderDashboard(state);
    } catch {
      stopTracking("Tracking stopped because activity could not be saved.");
    }
  }, 15000);
}

function persistPartialDuration() {
  if (!tracking || !sessionStartedAt) {
    return;
  }

  const elapsed = Math.floor((Date.now() - sessionStartedAt) / 1000);

  if (elapsed > 0) {
    try {
      state = addTrackingSeconds(Math.min(elapsed, 60));
      sessionStartedAt = Date.now();
    } catch {
      // The existing state remains displayed if storage is unavailable.
    }
  }
}

function stopTracking(message = "Tracking is paused.") {
  persistPartialDuration();
  tracking = false;
  sessionStartedAt = 0;

  clearInterval(durationTimer);
  durationTimer = null;

  pedometer?.stop(message);
  updateTrackingButton();
  renderAll();
}

function updateTrackingButton() {
  trackingButton.classList.toggle("is-active", tracking);
  trackingLabel.textContent = tracking
    ? "Pause tracking"
    : "Start walking";
  trackingIcon.textContent = tracking ? "Ⅱ" : "▶";
  trackingButton.setAttribute("aria-pressed", String(tracking));
}

function initializeHistoryNavigation() {
  const previous = document.querySelector("#history-previous");
  const next = document.querySelector("#history-next");

  previous.addEventListener("click", () => {
    weekOffset -= 1;
    renderHistory(state, weekOffset);
    updateHistoryButtons();
  });

  next.addEventListener("click", () => {
    if (weekOffset >= 0) {
      return;
    }

    weekOffset += 1;
    renderHistory(state, weekOffset);
    updateHistoryButtons();
  });

  updateHistoryButtons();
}

function updateHistoryButtons() {
  document.querySelector("#history-next").disabled = weekOffset >= 0;
}

function initializeSettingsUI() {
  initializeSettings({
    getState: () => state,

    setState: (nextState) => {
      state = nextState;
    },

    onStateChanged: () => {
      renderAll();
    },

    showToast,

    stopTracking: () => {
      if (tracking) {
        stopTracking();
      }
    }
  });
}

function initializeLifecycle() {
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && tracking) {
      stopTracking(
        "Tracking paused because the app moved to the background. Press Start to resume."
      );
    } else if (!document.hidden) {
      reconcileState();
    }
  });

  window.addEventListener("pagehide", () => {
    if (tracking) {
      persistPartialDuration();
      pedometer.stop();
    }
  });

  window.addEventListener("focus", reconcileState);

  window.addEventListener("storage", (event) => {
    if (event.key === "walk-counter-state-v1") {
      stopTracking(
        "Data changed in another tab. Tracking was paused to prevent duplicate counting."
      );
      reconcileState();
    }
  });

  setInterval(reconcileState, 60000);
}

function reconcileState() {
  const previousDate = state.activeDate;
  state = loadState();

  if (state.activeDate !== previousDate && tracking) {
    stopTracking(
      "A new local day has started. Press Start to track today's activity."
    );
  }

  renderAll();
}

function initializeThemeListener() {
  const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");

  mediaQuery.addEventListener?.("change", () => {
    if (state.settings.theme === "system") {
      applyTheme("system");
    }
  });
}

function renderAll() {
  renderDashboard(state);
  renderHistory(state, weekOffset);
  applyTheme(state.settings.theme);
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("visible");

  clearTimeout(toastTimer);

  toastTimer = setTimeout(() => {
    toast.classList.remove("visible");
  }, 3200);
}

async function registerServiceWorker() {
  if (
    !("serviceWorker" in navigator) ||
    window.location.protocol === "file:"
  ) {
    return;
  }

  try {
    await navigator.serviceWorker.register("./service-worker.js");
  } catch (error) {
    console.warn("Service worker registration failed.", error);
    showToast(
      "Offline support could not be enabled. The app can still be used while online."
    );
  }
}