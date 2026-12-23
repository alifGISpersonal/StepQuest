import {
  dateFromKey,
  getStepsForDate,
  localDateKey
} from "./storage.js";

const elements = {};

export function initializeDashboard() {
  elements.currentDate = document.querySelector("#current-date");
  elements.stepCount = document.querySelector("#step-count");
  elements.goalLabel = document.querySelector("#goal-label");
  elements.percentageLabel = document.querySelector("#percentage-label");
  elements.remainingLabel = document.querySelector("#remaining-label");
  elements.progressRing = document.querySelector("#progress-ring");

  elements.distance = document.querySelector("#distance-value");
  elements.calories = document.querySelector("#calories-value");
  elements.duration = document.querySelector("#duration-value");
  elements.pace = document.querySelector("#pace-value");

  elements.motivationTitle = document.querySelector("#motivation-title");
  elements.motivationMessage = document.querySelector("#motivation-message");

  elements.statusBanner = document.querySelector("#status-banner");
  elements.weekRange = document.querySelector("#week-range");
  elements.weeklyAverage = document.querySelector("#weekly-average");
  elements.weeklyChart = document.querySelector("#weekly-chart");
  elements.historyList = document.querySelector("#history-list");

  renderCurrentDate();
}

export function renderDashboard(state) {
  const steps = state.todaySteps;
  const settings = state.settings;
  const goal = Math.max(1, settings.dailyGoal);
  const percentage = (steps / goal) * 100;
  const progress = Math.min(percentage, 100);
  const remaining = Math.max(goal - steps, 0);

  const distanceKm =
    (steps * settings.strideLengthM) / 1000;

  const calories =
    distanceKm * settings.weightKg * settings.calorieFactor;

  const estimatedMinutes =
    steps > 0 ? Math.round(steps / 100) : 0;

  const trackingMinutes = state.trackingSeconds / 60;
  const averagePace =
    trackingMinutes >= 0.25
      ? Math.round(steps / trackingMinutes)
      : 0;

  elements.stepCount.textContent = formatNumber(steps);
  elements.goalLabel.textContent = `of ${formatNumber(goal)} steps`;
  elements.percentageLabel.textContent = `${Math.round(percentage)}%`;

  elements.remainingLabel.textContent =
    remaining > 0
      ? `${formatNumber(remaining)} steps remaining`
      : "Daily goal completed";

  elements.progressRing.style.setProperty("--progress", progress.toFixed(2));
  elements.progressRing.setAttribute(
    "aria-valuenow",
    String(Math.round(progress))
  );

  elements.distance.textContent = `${distanceKm.toFixed(2)} km`;
  elements.calories.textContent = `${Math.round(calories)} kcal`;
  elements.duration.textContent = `${estimatedMinutes} min`;
  elements.pace.textContent = `${averagePace} spm`;

  renderMotivation(percentage);
  renderCurrentDate();
}

export function renderHistory(state, weekOffset = 0) {
  const days = getWeekDays(weekOffset);
  const todayKey = localDateKey();
  const goal = state.settings.dailyGoal;

  const values = days.map((date) => {
    const key = localDateKey(date);

    return {
      date,
      key,
      steps: getStepsForDate(state, key)
    };
  });

  const maximum = Math.max(
    goal,
    ...values.map((item) => item.steps),
    1
  );

  const average = Math.round(
    values.reduce((total, item) => total + item.steps, 0) /
    values.length
  );

  const start = values[0].date;
  const end = values[values.length - 1].date;

  elements.weekRange.textContent =
    `${formatShortDate(start)} – ${formatShortDate(end)}`;

  elements.weeklyAverage.textContent =
    `${formatNumber(average)} steps`;

  elements.weeklyChart.innerHTML = values
    .map((item) => {
      const height = Math.max(2, (item.steps / maximum) * 100);
      const today = item.key === todayKey;
      const goalReached = item.steps >= goal;

      return `
        <div
          class="chart-column${today ? " today" : ""}${goalReached ? " goal-reached" : ""}"
          title="${escapeHtml(formatLongDate(item.date))}: ${formatNumber(item.steps)} steps"
        >
          <div class="chart-track" aria-hidden="true">
            <div class="chart-bar" style="height:${height.toFixed(2)}%"></div>
          </div>
          <span class="chart-day">
            ${item.date.toLocaleDateString(undefined, { weekday: "narrow" })}
          </span>
        </div>
      `;
    })
    .join("");

  elements.historyList.innerHTML = [...values]
    .reverse()
    .map((item) => {
      const percentage = Math.min(
        100,
        Math.round((item.steps / goal) * 100)
      );

      return `
        <article class="history-row${item.key === todayKey ? " today" : ""}">
          <div class="history-date">
            <strong>${escapeHtml(formatLongDate(item.date))}</strong>
            <span>${item.key === todayKey ? "Today" : percentage + "% of goal"}</span>
          </div>
          <div class="history-steps">
            <strong>${formatNumber(item.steps)}</strong>
            <span>steps</span>
          </div>
        </article>
      `;
    })
    .join("");
}

export function setStatus(message, type = "info") {
  elements.statusBanner.textContent = message;
  elements.statusBanner.className = `status-banner ${type}`;
}

function renderMotivation(percentage) {
  let title;
  let message;

  if (percentage >= 100) {
    title = "Goal completed!";
    message = "Excellent work. You reached today's walking goal.";
  } else if (percentage >= 75) {
    title = "Almost there";
    message = "A little more movement will complete your daily goal.";
  } else if (percentage >= 50) {
    title = "Halfway and moving";
    message = "You are building strong momentum. Keep going.";
  } else if (percentage >= 25) {
    title = "Good progress";
    message = "A short walk can move you closer to your goal.";
  } else if (percentage > 0) {
    title = "A positive start";
    message = "Every step adds up. Keep Walk Counter visible.";
  } else {
    title = "Ready for a walk?";
    message = "Every step counts. Press Start when you are ready.";
  }

  elements.motivationTitle.textContent = title;
  elements.motivationMessage.textContent = message;
}

function getWeekDays(offset) {
  const today = new Date();
  today.setHours(12, 0, 0, 0);

  const end = new Date(today);
  end.setDate(end.getDate() + offset * 7);

  const days = [];

  for (let index = 6; index >= 0; index -= 1) {
    const date = new Date(end);
    date.setDate(end.getDate() - index);
    days.push(date);
  }

  return days;
}

function renderCurrentDate() {
  elements.currentDate.textContent = new Date().toLocaleDateString(
    undefined,
    {
      weekday: "long",
      month: "short",
      day: "numeric"
    }
  );
}

function formatNumber(value) {
  return Math.round(Number(value) || 0).toLocaleString();
}

function formatShortDate(date) {
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric"
  });
}

function formatLongDate(date) {
  return date.toLocaleDateString(undefined, {
    weekday: "long",
    month: "short",
    day: "numeric"
  });
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}