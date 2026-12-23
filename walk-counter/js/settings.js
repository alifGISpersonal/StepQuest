import {
  clearAllActivity,
  exportBackup,
  importBackup,
  resetToday,
  updateSettings
} from "./storage.js";

let deferredInstallPrompt = null;

export function initializeSettings({
  getState,
  setState,
  onStateChanged,
  showToast,
  stopTracking
}) {
  const form = document.querySelector("#settings-form");
  const installButton = document.querySelector("#install-button");
  const installHelp = document.querySelector("#install-help");
  const exportButton = document.querySelector("#export-button");
  const importInput = document.querySelector("#import-input");
  const resetButton = document.querySelector("#reset-today-button");
  const clearButton = document.querySelector("#clear-data-button");

  populateSettings(getState().settings);

  form.addEventListener("submit", (event) => {
    event.preventDefault();

    if (!form.reportValidity()) {
      return;
    }

    const formData = new FormData(form);

    try {
      const state = updateSettings({
        dailyGoal: formData.get("dailyGoal"),
        weightKg: formData.get("weightKg"),
        strideLengthM: formData.get("strideLengthM"),
        calorieFactor: formData.get("calorieFactor"),
        detectionThreshold: formData.get("detectionThreshold"),
        minimumStepInterval: formData.get("minimumStepInterval"),
        smoothingWindow: formData.get("smoothingWindow"),
        peakSensitivity: formData.get("peakSensitivity"),
        theme: formData.get("theme")
      });

      setState(state);
      applyTheme(state.settings.theme);
      onStateChanged();
      showToast("Settings saved.");
    } catch (error) {
      showToast(error.message);
    }
  });

  resetButton.addEventListener("click", () => {
    const confirmed = window.confirm(
      "Reset today's step count and tracking duration? Historical records will not be deleted."
    );

    if (!confirmed) {
      return;
    }

    stopTracking();

    try {
      const state = resetToday();
      setState(state);
      onStateChanged();
      showToast("Today's activity was reset.");
    } catch (error) {
      showToast(error.message);
    }
  });

  clearButton.addEventListener("click", () => {
    const confirmed = window.confirm(
      "Permanently delete all step history and today's activity? Your settings will be retained."
    );

    if (!confirmed) {
      return;
    }

    stopTracking();

    try {
      const state = clearAllActivity();
      setState(state);
      onStateChanged();
      showToast("All activity data was cleared.");
    } catch (error) {
      showToast(error.message);
    }
  });

  exportButton.addEventListener("click", () => {
    try {
      const backup = exportBackup();
      const blob = new Blob([backup], {
        type: "application/json"
      });

      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      const date = new Date().toISOString().slice(0, 10);

      anchor.href = url;
      anchor.download = `walk-counter-backup-${date}.json`;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();

      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast("Backup exported.");
    } catch {
      showToast("The backup could not be exported.");
    }
  });

  importInput.addEventListener("change", async () => {
    const file = importInput.files?.[0];

    if (!file) {
      return;
    }

    const confirmed = window.confirm(
      "Importing this backup will replace the current activity and settings. Continue?"
    );

    if (!confirmed) {
      importInput.value = "";
      return;
    }

    stopTracking();

    try {
      const text = await file.text();
      const state = importBackup(text);

      setState(state);
      populateSettings(state.settings);
      applyTheme(state.settings.theme);
      onStateChanged();
      showToast("Backup imported successfully.");
    } catch (error) {
      showToast(error.message || "The backup could not be imported.");
    } finally {
      importInput.value = "";
    }
  });

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    installButton.hidden = false;
    installHelp.textContent =
      "Walk Counter can be installed on this device.";
  });

  window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    installButton.hidden = true;
    installHelp.textContent = "Walk Counter is installed.";
    showToast("Walk Counter was installed.");
  });

  installButton.addEventListener("click", async () => {
    if (isStandalone()) {
      showToast("Walk Counter is already running as an installed app.");
      return;
    }

    if (!deferredInstallPrompt) {
      installHelp.innerHTML =
        "Open Chrome's menu and choose <strong>Install app</strong> or <strong>Add to Home screen</strong>.";
      showToast("Use your browser menu to install Walk Counter.");
      return;
    }

    deferredInstallPrompt.prompt();

    try {
      await deferredInstallPrompt.userChoice;
    } finally {
      deferredInstallPrompt = null;
    }
  });

  if (isStandalone()) {
    installButton.hidden = true;
    installHelp.textContent =
      "Walk Counter is running as an installed application.";
  }
}

export function populateSettings(settings) {
  document.querySelector("#daily-goal").value = settings.dailyGoal;
  document.querySelector("#weight").value = settings.weightKg;
  document.querySelector("#stride-length").value =
    settings.strideLengthM;
  document.querySelector("#calorie-factor").value =
    settings.calorieFactor;
  document.querySelector("#detection-threshold").value =
    settings.detectionThreshold;
  document.querySelector("#minimum-interval").value =
    settings.minimumStepInterval;
  document.querySelector("#smoothing-window").value =
    settings.smoothingWindow;
  document.querySelector("#peak-sensitivity").value =
    settings.peakSensitivity;
  document.querySelector("#theme").value = settings.theme;
}

export function applyTheme(theme) {
  let effectiveTheme = theme;

  if (theme === "system") {
    effectiveTheme = window.matchMedia("(prefers-color-scheme: dark)")
      .matches
      ? "dark"
      : "light";
  }

  document.documentElement.dataset.theme = effectiveTheme;

  const themeMeta = document.querySelector('meta[name="theme-color"]');

  if (themeMeta) {
    themeMeta.content =
      effectiveTheme === "dark" ? "#10131C" : "#635BFF";
  }
}

function isStandalone() {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    window.navigator.standalone === true
  );
}