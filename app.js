"use strict";

const LEGACY_STORAGE_KEY = "study-ledger.tasks.v1";
const LEGACY_SUBJECTS_KEY = "study-ledger.subjects.v1";
const LEGACY_MIGRATION_KEY = "study-ledger.legacy-migration.v1";
let STORAGE_KEY = LEGACY_STORAGE_KEY;
let SUBJECTS_KEY = LEGACY_SUBJECTS_KEY;
let activeUserId = null;
const CSV_HEADERS = [
  "id", "task", "subject", "exam_track", "chapter_id", "chapter_name",
  "started_at", "ended_at", "elapsed_ms", "exported_at", "events",
];
const LEGACY_CSV_HEADERS = [
  ["id", "task", "subject", "started_at", "ended_at", "elapsed_ms", "exported_at", "events"],
  ["id", "task", "started_at", "ended_at", "elapsed_ms", "exported_at", "events"],
  ["id", "task", "started_at", "ended_at", "elapsed_ms", "events"],
];
const EVENT_TYPES = new Set(["start", "pause", "resume", "stop"]);
const DATE_FORMAT = new Intl.DateTimeFormat(undefined, {
  year: "numeric",
  month: "short",
  day: "numeric",
});
const TIME_FORMAT = new Intl.DateTimeFormat(undefined, {
  hour: "numeric",
  minute: "2-digit",
  second: "2-digit",
});
const DATE_TIME_FORMAT = new Intl.DateTimeFormat(undefined, {
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  second: "2-digit",
});

const form = document.querySelector("#task-form");
const taskNameInput = document.querySelector("#task-name");
const taskExamInput = document.querySelector("#task-exam");
const taskSubjectInput = document.querySelector("#task-subject");
const taskSubjectCustomInput = document.querySelector("#task-subject-custom");
const taskChapterInput = document.querySelector("#task-chapter");
const taskChapterCustomInput = document.querySelector("#task-chapter-custom");
const taskRows = document.querySelector("#task-rows");
const emptyState = document.querySelector("#empty-state");
const notice = document.querySelector("#notice");
const taskCount = document.querySelector("#task-count");
const todayTotal = document.querySelector("#today-total");
const todayDate = document.querySelector("#today-date");
const summaryOutput = document.querySelector("#summary-output");
const importButton = document.querySelector("#import-button");
const csvFileInput = document.querySelector("#csv-file");
const exportButton = document.querySelector("#export-button");
const resetButton = document.querySelector("#reset-button");
const copySummaryButton = document.querySelector("#copy-summary-button");
const themeToggle = document.querySelector("#theme-toggle");
const themeIcon = themeToggle.querySelector(".theme-icon");
const themeLabel = themeToggle.querySelector(".theme-label");
const themeMeta = document.querySelector('meta[name="theme-color"]');
const THEME_KEY = "study-circle.theme.v2";

function applyTheme(theme) {
  const isDark = theme === "dark";
  document.documentElement.dataset.theme = theme;
  themeToggle.setAttribute("aria-label", isDark ? "Switch to light mode" : "Switch to dark mode");
  themeToggle.title = isDark ? "Switch to light mode" : "Switch to dark mode";
  themeIcon.textContent = isDark ? "☀" : "☾";
  themeLabel.textContent = isDark ? "Light" : "Dark";
  themeMeta.setAttribute("content", isDark ? "#04112c" : "#f4f6f3");
}

let savedTheme = "dark";
try {
  savedTheme = window.localStorage.getItem(THEME_KEY) || "dark";
} catch {}
applyTheme(savedTheme === "light" ? "light" : "dark");

themeToggle.addEventListener("click", () => {
  const nextTheme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  applyTheme(nextTheme);
  try {
    window.localStorage.setItem(THEME_KEY, nextTheme);
  } catch {}
});

let tasks = [];
let subjects = ["Uncategorized"];
let storageAvailable = true;
let savedDataNeedsRecovery = false;
let noticeTimeout;

function isValidDate(value) {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

function taskStatus(task) {
  const lastEvent = task.events[task.events.length - 1];
  if (!lastEvent) return "not-started";
  if (lastEvent.type === "stop") return "finished";
  if (lastEvent.type === "pause") return "paused";
  return "running";
}

function validateTask(task) {
  if (!task || typeof task.id !== "string" || !task.id.trim()) {
    throw new Error("A task is missing its ID.");
  }
  if (typeof task.name !== "string" || !task.name.trim() || task.name.length > 120) {
    throw new Error(`Task "${task.id}" has an invalid name.`);
  }
  if (typeof task.subject !== "string" || !task.subject.trim() || task.subject.length > 60) {
    throw new Error(`Task "${task.name}" has an invalid subject.`);
  }
  if (task.examTrack !== undefined) {
    if (!["general", "board", "mains", "advanced"].includes(task.examTrack)) {
      throw new Error(`Task "${task.name}" has an invalid exam.`);
    }
    if (typeof task.chapterId !== "string" || !task.chapterId.trim() || task.chapterId.length > 140) {
      throw new Error(`Task "${task.name}" has an invalid chapter ID.`);
    }
    if (typeof task.chapterName !== "string" || !task.chapterName.trim() || task.chapterName.length > 120) {
      throw new Error(`Task "${task.name}" has an invalid chapter name.`);
    }
  } else if (task.chapterId !== undefined || task.chapterName !== undefined) {
    throw new Error(`Task "${task.name}" has incomplete exam and chapter details.`);
  }
  if (!Array.isArray(task.events)) {
    throw new Error(`Task "${task.name}" has an invalid event list.`);
  }

  let state = "not-started";
  let previousTime = -Infinity;
  for (const event of task.events) {
    if (!event || !EVENT_TYPES.has(event.type) || !isValidDate(event.at)) {
      throw new Error(`Task "${task.name}" contains an invalid timer event.`);
    }
    const eventTime = Date.parse(event.at);
    if (eventTime < previousTime) {
      throw new Error(`Task "${task.name}" has events out of chronological order.`);
    }
    previousTime = eventTime;

    if (event.type === "start" && state === "not-started") {
      state = "running";
    } else if (event.type === "pause" && state === "running") {
      state = "paused";
    } else if (event.type === "resume" && state === "paused") {
      state = "running";
    } else if (event.type === "stop" && (state === "running" || state === "paused")) {
      state = "finished";
    } else {
      throw new Error(`Task "${task.name}" has an invalid ${event.type} transition.`);
    }
  }
}

function loadTasks() {
  let saved;
  try {
    saved = window.localStorage.getItem(STORAGE_KEY);
  } catch (error) {
    storageAvailable = false;
    const detail = error instanceof Error ? error.message : "Unknown storage error";
    throw new Error(`Browser storage is unavailable: ${detail}`);
  }
  if (saved === null) return [];

  let parsed;
  try {
    parsed = JSON.parse(saved);
  } catch {
    throw new Error("Saved task data could not be read. Import a valid CSV or reset the table.");
  }
  if (!Array.isArray(parsed)) {
    throw new Error("Saved task data has an invalid format. Import a valid CSV or reset the table.");
  }

  parsed = parsed.map((task) => ({
    ...task,
    subject: typeof task.subject === "string" && task.subject.trim() ? task.subject.trim() : "Uncategorized",
  }));
  parsed.forEach(validateTask);
  const ids = new Set(parsed.map((task) => task.id));
  if (ids.size !== parsed.length) {
    throw new Error("Saved task data contains duplicate IDs. Import a valid CSV or reset the table.");
  }
  if (parsed.filter((task) => taskStatus(task) === "running").length > 1) {
    throw new Error("Saved data has multiple active timers. Import a valid CSV or reset the table.");
  }
  return parsed;
}

function uniqueSubjects(values) {
  const result = ["Uncategorized"];
  const seen = new Set(["uncategorized"]);
  for (const value of values) {
    if (typeof value !== "string") continue;
    const subject = value.trim();
    const key = subject.toLowerCase();
    if (!subject || subject.length > 60 || seen.has(key)) continue;
    seen.add(key);
    result.push(subject);
  }
  return result;
}

function loadSubjects(currentTasks) {
  let saved;
  try {
    saved = window.localStorage.getItem(SUBJECTS_KEY);
  } catch (error) {
    storageAvailable = false;
    const detail = error instanceof Error ? error.message : "Unknown storage error";
    throw new Error(`Subject choices could not be loaded from browser storage: ${detail}`);
  }

  let storedSubjects = [];
  if (saved !== null) {
    try {
      const parsed = JSON.parse(saved);
      if (!Array.isArray(parsed) || parsed.some((subject) => typeof subject !== "string")) {
        throw new Error("Saved subject choices have an invalid format.");
      }
      storedSubjects = parsed;
    } catch (error) {
      const detail = error instanceof Error ? error.message : "Unknown data error";
      throw new Error(`Saved subject choices could not be read: ${detail}`);
    }
  }

  return uniqueSubjects([...storedSubjects, ...currentTasks.map((task) => task.subject)]);
}

function saveSubjects(nextSubjects) {
  try {
    window.localStorage.setItem(SUBJECTS_KEY, JSON.stringify(nextSubjects));
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Unknown storage error";
    showNotice(`Could not save your subject choices in this browser: ${detail}`, true);
    return false;
  }
  subjects = nextSubjects;
  dispatchLedgerChange();
  return true;
}

function dispatchLedgerChange() {
  window.studyLedgerTasks = tasks;
  window.studyLedgerSubjects = subjects;
  window.dispatchEvent(new CustomEvent("study-ledger-change", {
    detail: { uid: activeUserId, tasks, subjects },
  }));
}

function showNotice(message, isError = false) {
  window.clearTimeout(noticeTimeout);
  notice.textContent = message;
  notice.classList.toggle("notice-error", isError);
  notice.hidden = false;
  noticeTimeout = window.setTimeout(() => {
    notice.hidden = true;
  }, 7000);
}

function commitTasks(nextTasks, successMessage, allowRecovery = false) {
  if (!storageAvailable) {
    showNotice("Browser storage is unavailable. Your changes cannot be saved.", true);
    return false;
  }
  if (savedDataNeedsRecovery && !allowRecovery) {
    showNotice("Saved data could not be read. Import a valid CSV or reset the table before making changes.", true);
    return false;
  }

  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextTasks));
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Unknown storage error";
    showNotice(`Could not save your change in this browser: ${detail}`, true);
    return false;
  }

  tasks = nextTasks;
  savedDataNeedsRecovery = false;
  render();
  dispatchLedgerChange();
  if (successMessage) showNotice(successMessage);
  return true;
}

function getTaskElapsed(task, now = Date.now()) {
  let total = 0;
  let activeSince = null;
  for (const event of task.events) {
    const timestamp = Date.parse(event.at);
    if (event.type === "start" || event.type === "resume") {
      activeSince = timestamp;
    } else if (event.type === "pause" || event.type === "stop") {
      if (activeSince !== null) total += Math.max(0, timestamp - activeSince);
      activeSince = null;
    }
  }
  if (activeSince !== null) total += Math.max(0, now - activeSince);
  return total;
}

function formatDuration(milliseconds) {
  const totalSeconds = Math.floor(Math.max(0, milliseconds) / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return [hours, minutes, seconds].map((part) => String(part).padStart(2, "0")).join(":");
}

function formatDate(value) {
  return value ? DATE_FORMAT.format(new Date(value)) : "—";
}

function formatTime(value) {
  return value ? TIME_FORMAT.format(new Date(value)) : "—";
}

function getFirstEvent(task) {
  return task.events[0] || null;
}

function getLastEvent(task, type) {
  for (let index = task.events.length - 1; index >= 0; index -= 1) {
    if (task.events[index].type === type) return task.events[index];
  }
  return null;
}

function appendCell(row, className, value) {
  const cell = document.createElement("td");
  if (className) cell.className = className;
  cell.textContent = value;
  row.append(cell);
  return cell;
}

function appendButton(container, label, className, onClick) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `button ${className}`;
  button.textContent = label;
  button.addEventListener("click", onClick);
  container.append(button);
}

function renderTaskRow(task, now) {
  const row = document.createElement("tr");
  row.dataset.taskId = task.id;
  const nameCell = document.createElement("td");
  nameCell.className = "task-name-cell";

  if (task.events.length > 0) {
    const details = document.createElement("details");
    const summary = document.createElement("summary");
    summary.textContent = task.name;
    const eventList = document.createElement("div");
    eventList.className = "event-list";
    const labels = {
      start: "Started",
      pause: "Paused",
      resume: "Resumed",
      stop: "Ended",
    };
    for (const event of task.events) {
      const eventLine = document.createElement("span");
      eventLine.textContent = `${labels[event.type]} · ${DATE_TIME_FORMAT.format(new Date(event.at))}`;
      eventList.append(eventLine);
    }
    details.append(summary, eventList);
    nameCell.append(details);
  } else {
    nameCell.textContent = task.name;
  }
  row.append(nameCell);
  appendCell(row, "", {
    general: "General",
    board: "Boards · Class 12",
    mains: "JEE Main",
    advanced: "JEE Advanced",
  }[task.examTrack] || "—");
  appendCell(row, "", task.subject);
  appendCell(row, "", task.chapterName || "—");

  const firstEvent = getFirstEvent(task);
  const endEvent = getLastEvent(task, "stop");
  appendCell(row, "", firstEvent ? formatDate(firstEvent.at) : "—");
  appendCell(row, "", firstEvent ? formatTime(firstEvent.at) : "—");
  appendCell(row, "", endEvent ? formatTime(endEvent.at) : "—");
  appendCell(row, "duration-cell", formatDuration(getTaskElapsed(task, now)));

  const status = taskStatus(task);
  const statusCell = document.createElement("td");
  const statusPill = document.createElement("span");
  statusPill.className = `status-pill status-${status}`;
  statusPill.textContent = {
    "not-started": "Not started",
    running: "Running",
    paused: "Paused",
    finished: "Finished",
  }[status];
  statusCell.append(statusPill);
  row.append(statusCell);

  const actionCell = document.createElement("td");
  const actions = document.createElement("div");
  actions.className = "row-actions";
  if (status === "running") {
    appendButton(actions, "Pause", "button-pause", () => pauseTask(task.id));
    appendButton(actions, "Finish", "button-finish", () => finishTask(task.id));
  } else if (status === "not-started" || status === "paused") {
    appendButton(actions, status === "paused" ? "Resume" : "Start", "button-start", () => startTask(task.id));
    if (status === "paused") appendButton(actions, "Finish", "button-finish", () => finishTask(task.id));
  } else {
    actions.textContent = "—";
  }
  actionCell.append(actions);
  row.append(actionCell);
  return row;
}

function getLocalDayBounds(date = new Date()) {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const end = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime();
  return { start, end };
}

function getTodayElapsed(now = Date.now()) {
  const { start, end } = getLocalDayBounds(new Date(now));
  let total = 0;

  for (const task of tasks) {
    let activeSince = null;
    for (const event of task.events) {
      const timestamp = Date.parse(event.at);
      if (event.type === "start" || event.type === "resume") {
        activeSince = timestamp;
      } else if ((event.type === "pause" || event.type === "stop") && activeSince !== null) {
        total += Math.max(0, Math.min(timestamp, end) - Math.max(activeSince, start));
        activeSince = null;
      }
    }
    if (activeSince !== null) {
      total += Math.max(0, Math.min(now, end) - Math.max(activeSince, start));
    }
  }
  return total;
}

function getTimeOfDayLabel(date) {
  const minutesAfterMidnight = date.getHours() * 60 + date.getMinutes();
  return minutesAfterMidnight >= 175 && minutesAfterMidnight < 900 ? "Morning" : "Evening / night";
}

function getSummaryText(now = Date.now()) {
  const today = new Date(now);
  const totalsBySubject = new Map();
  for (const task of tasks) {
    const elapsed = getTaskElapsed(task, now);
    if (elapsed <= 0) continue;
    if (!totalsBySubject.has(task.subject)) totalsBySubject.set(task.subject, []);
    totalsBySubject.get(task.subject).push({ name: task.name, elapsed });
  }

  const subjectTotals = [...totalsBySubject.entries()]
    .map(([subject, entries]) => ({
      subject,
      entries: entries.sort((left, right) => right.elapsed - left.elapsed),
      elapsed: entries.reduce((total, entry) => total + entry.elapsed, 0),
    }))
    .sort((left, right) => right.elapsed - left.elapsed);
  const totalElapsed = subjectTotals.reduce((total, subject) => total + subject.elapsed, 0);
  const dateLabel = DATE_FORMAT.format(today);
  const periodLabel = getTimeOfDayLabel(today);
  const lines = [`Study summary · ${dateLabel} · ${periodLabel}`, `Total focused: ${formatDuration(totalElapsed)}`];
  if (subjectTotals.length === 0) {
    lines.push("No focused time recorded yet.");
  } else {
    lines.push("");
    for (const subject of subjectTotals) {
      lines.push(`${subject.subject}: ${formatDuration(subject.elapsed)}`);
      for (const task of subject.entries) {
        lines.push(`    ${task.name}: ${formatDuration(task.elapsed)}`);
      }
    }
  }
  return lines.join("\n");
}

function updateLiveDisplays() {
  const now = Date.now();
  for (const row of taskRows.querySelectorAll("tr")) {
    const task = tasks.find((entry) => entry.id === row.dataset.taskId);
    const duration = row.querySelector(".duration-cell");
    if (task && duration) duration.textContent = formatDuration(getTaskElapsed(task, now));
  }
  todayTotal.textContent = formatDuration(getTodayElapsed(now));
  todayDate.textContent = DATE_FORMAT.format(new Date(now));
  summaryOutput.textContent = getSummaryText(now);
}

function render() {
  const now = Date.now();
  taskRows.replaceChildren(...tasks.map((task) => renderTaskRow(task, now)));
  emptyState.hidden = tasks.length > 0;
  taskCount.textContent = String(tasks.length);
  updateLiveDisplays();
}

function pauseRunningTask(nextTasks, exceptId = null, at = new Date().toISOString()) {
  const active = nextTasks.find((task) => task.id !== exceptId && taskStatus(task) === "running");
  if (!active) return;
  active.events.push({ type: "pause", at });
}

function startTask(taskId) {
  const nextTasks = structuredClone(tasks);
  const task = nextTasks.find((entry) => entry.id === taskId);
  if (!task) return;

  const at = new Date().toISOString();
  pauseRunningTask(nextTasks, taskId, at);
  task.events.push({ type: taskStatus(task) === "paused" ? "resume" : "start", at });
  commitTasks(nextTasks, `${task.name} timer started.`);
}

function pauseTask(taskId) {
  const nextTasks = structuredClone(tasks);
  const task = nextTasks.find((entry) => entry.id === taskId);
  if (!task || taskStatus(task) !== "running") return;
  task.events.push({ type: "pause", at: new Date().toISOString() });
  commitTasks(nextTasks, `${task.name} timer paused.`);
}

function finishTask(taskId) {
  const nextTasks = structuredClone(tasks);
  const task = nextTasks.find((entry) => entry.id === taskId);
  if (!task || taskStatus(task) === "finished" || taskStatus(task) === "not-started") return;
  task.events.push({ type: "stop", at: new Date().toISOString() });
  commitTasks(nextTasks, `${task.name} timer finished.`);
}

window.addEventListener("study-ledger-command", (event) => {
  const { action, taskId } = event.detail || {};
  if (typeof taskId !== "string") return;
  if (action === "start") startTask(taskId);
  else if (action === "pause") pauseTask(taskId);
  else if (action === "finish") finishTask(taskId);
});

function createTaskId() {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function addTask(name) {
  const subject = (taskSubjectInput.value === "__custom__"
    ? taskSubjectCustomInput.value
    : taskSubjectInput.value).trim();
  if (subject.length > 60) {
    showNotice("Subject names must be 60 characters or fewer.", true);
    return false;
  }
  const examTrack = taskExamInput.value;
  const selectedChapter = taskChapterInput.selectedOptions[0];
  let chapterId = selectedChapter?.dataset.chapterId;
  let chapterName = selectedChapter?.dataset.chapterName;
  if (taskChapterInput.value === "__custom__") {
    chapterName = taskChapterCustomInput.value.trim();
    const slug = `${examTrack}-${subject}-${chapterName}`
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLocaleLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 130);
    chapterId = `custom-${slug || "chapter"}`;
  }
  if (!subject) {
    showNotice("Choose a subject or enter a custom subject.", true);
    return false;
  }
  if (!["general", "board", "mains", "advanced"].includes(examTrack)) {
    showNotice("Choose a valid exam.", true);
    return false;
  }
  if (!chapterId || !chapterName) {
    showNotice("Choose a chapter for this study task.", true);
    return false;
  }
  const nextSubjects = uniqueSubjects([...subjects, subject]);
  if (nextSubjects.length !== subjects.length && !saveSubjects(nextSubjects)) return false;
  const savedSubject = nextSubjects.find((entry) => entry.toLowerCase() === subject.toLowerCase()) || subject;
  const nextTasks = [...tasks, {
    id: createTaskId(),
    name,
    subject: savedSubject,
    examTrack,
    chapterId,
    chapterName,
    events: [],
  }];
  taskSubjectInput.value = savedSubject;
  taskSubjectCustomInput.value = "";
  taskSubjectCustomInput.hidden = true;
  const saved = commitTasks(nextTasks, "Task added. Start the timer when you're ready.");
  if (saved) {
    taskChapterInput.value = chapterId;
    taskChapterCustomInput.value = "";
    taskChapterCustomInput.hidden = true;
  }
  return saved;
}

function csvEscape(value) {
  const text = String(value ?? "");
  return `"${text.replaceAll('"', '""')}"`;
}

function createCsv() {
  const exportedAt = new Date().toISOString();
  const rows = [CSV_HEADERS.map(csvEscape).join(",")];
  for (const task of tasks) {
    const firstEvent = getFirstEvent(task);
    const endEvent = getLastEvent(task, "stop");
    rows.push([
      task.id,
      protectSpreadsheetFormula(task.name),
      protectSpreadsheetFormula(task.subject),
      task.examTrack || "",
      task.chapterId || "",
      task.chapterName ? protectSpreadsheetFormula(task.chapterName) : "",
      firstEvent ? firstEvent.at : "",
      endEvent ? endEvent.at : "",
      getTaskElapsed(task, Date.parse(exportedAt)),
      exportedAt,
      JSON.stringify(task.events),
    ].map(csvEscape).join(","));
  }
  return `\uFEFF${rows.join("\r\n")}\r\n`;
}

function protectSpreadsheetFormula(value) {
  return /^'*[\s]*[=+\-@]/.test(value) ? `'${value}` : value;
}

function restoreSpreadsheetFormula(value) {
  return /^''*[\s]*[=+\-@]/.test(value) ? value.slice(1) : value;
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quoted) {
      if (character === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        field += character;
      }
    } else if (character === '"' && field.length === 0) {
      quoted = true;
    } else if (character === ",") {
      row.push(field);
      field = "";
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && text[index + 1] === "\n") index += 1;
      row.push(field);
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = "";
    } else {
      field += character;
    }
  }

  if (quoted) throw new Error("The CSV file contains an unclosed quoted field.");
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    if (row.some((cell) => cell.length > 0)) rows.push(row);
  }
  return rows;
}

function validateImportedTask(row, rowNumber, headers) {
  if (row.length !== headers.length) {
    throw new Error(`CSV row ${rowNumber} has ${row.length} columns; expected ${headers.length}.`);
  }
  const values = Object.fromEntries(headers.map((header, index) => [header, row[index]]));
  const {
    id,
    task: rawName,
    started_at: startedAt,
    ended_at: endedAt,
    elapsed_ms: elapsedMs,
    exported_at: exportedAt,
    events: rawEvents,
  } = values;
  const name = restoreSpreadsheetFormula(rawName);
  const subject = values.subject ? restoreSpreadsheetFormula(values.subject) : "Uncategorized";
  let events;
  try {
    events = JSON.parse(rawEvents);
  } catch {
    throw new Error(`CSV row ${rowNumber} has invalid event data.`);
  }

  const task = { id, name, subject, events };
  if (values.exam_track || values.chapter_id || values.chapter_name) {
    task.examTrack = values.exam_track;
    task.chapterId = values.chapter_id;
    task.chapterName = restoreSpreadsheetFormula(values.chapter_name);
  }
  validateTask(task);

  const firstEvent = getFirstEvent(task);
  const endEvent = getLastEvent(task, "stop");
  const expectedStart = firstEvent ? firstEvent.at : "";
  const expectedEnd = endEvent ? endEvent.at : "";
  if (startedAt !== expectedStart || endedAt !== expectedEnd) {
    throw new Error(`CSV row ${rowNumber} has dates that do not match its event history.`);
  }
  const exportedTime = exportedAt ? Date.parse(exportedAt) : null;
  const elapsedMatches = exportedTime !== null
    ? Number.isFinite(exportedTime) && Number(elapsedMs) === getTaskElapsed(task, exportedTime)
    : taskStatus(task) === "running"
      ? Number(elapsedMs) >= getTaskElapsed(task, Date.parse(task.events[task.events.length - 1].at))
      : Number(elapsedMs) === getTaskElapsed(task, Date.parse(task.events[task.events.length - 1]?.at || 0));
  if (!/^\d+$/.test(elapsedMs) || !elapsedMatches) {
    throw new Error(`CSV row ${rowNumber} has an invalid export time or duration.`);
  }
  return task;
}

async function importCsv(file) {
  const text = (await file.text()).replace(/^\uFEFF/, "");
  const rows = parseCsv(text);
  if (rows.length === 0) throw new Error("The selected CSV file is empty.");
  const headers = rows[0];
  const supportedHeaders = [CSV_HEADERS, ...LEGACY_CSV_HEADERS];
  if (!supportedHeaders.some((supported) =>
    headers.length === supported.length && headers.every((header, index) => header === supported[index]))) {
    throw new Error(`This file is not a supported Study Ledger CSV. Expected columns: ${CSV_HEADERS.join(", ")}.`);
  }

  const imported = rows.slice(1).map((row, index) => validateImportedTask(row, index + 2, headers));
  const allIds = new Set();
  for (const task of imported) {
    if (allIds.has(task.id)) throw new Error(`The CSV contains duplicate task ID "${task.id}".`);
    allIds.add(task.id);
  }

  const existingIds = new Set(tasks.map((task) => task.id));
  const additions = imported.filter((task) => !existingIds.has(task.id));
  if (tasks.filter((task) => taskStatus(task) === "running").length + additions.filter((task) => taskStatus(task) === "running").length > 1) {
    throw new Error("Import would result in multiple running timers. Pause one timer or import after resetting the table.");
  }
  if (additions.length === 0) {
    if (savedDataNeedsRecovery) {
      commitTasks([], "Unreadable saved data cleared from this browser.", true);
      return;
    }
    showNotice("No new tasks imported; matching task IDs already exist.");
    return;
  }

  const duplicates = imported.length - additions.length;
  const message = `${additions.length} task${additions.length === 1 ? "" : "s"} imported${duplicates ? `; ${duplicates} duplicate${duplicates === 1 ? "" : "s"} skipped` : ""}.`;
  const nextSubjects = uniqueSubjects([...subjects, ...additions.map((task) => task.subject)]);
  if (nextSubjects.length !== subjects.length && !saveSubjects(nextSubjects)) return;
  commitTasks([...tasks, ...additions], message, true);
}

function downloadCsv() {
  const blob = new Blob([createCsv()], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `study-ledger-${new Date().toLocaleDateString("sv-SE")}.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  showNotice("CSV exported. Keep it somewhere safe as a backup.");
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const name = taskNameInput.value.trim();
  if (!name) {
    taskNameInput.focus();
    return;
  }
  if (addTask(name)) {
    taskNameInput.value = "";
    taskNameInput.focus();
  }
});

importButton.addEventListener("click", () => csvFileInput.click());

csvFileInput.addEventListener("change", async () => {
  const [file] = csvFileInput.files;
  if (!file) return;
  try {
    await importCsv(file);
  } catch (error) {
    showNotice(`CSV import failed: ${error instanceof Error ? error.message : "Unknown import error"}`, true);
  } finally {
    csvFileInput.value = "";
  }
});

exportButton.addEventListener("click", downloadCsv);

resetButton.addEventListener("click", () => {
  if (tasks.length === 0 && storageAvailable && !savedDataNeedsRecovery) {
    showNotice("The task log is already empty.");
    return;
  }
  if (!window.confirm("Reset the Study Ledger table? This permanently clears all tasks and timer events saved for this account. Chapter checkmarks will not change. Export a CSV first if you want a backup.")) {
    return;
  }
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Unknown storage error";
    showNotice(`Could not reset browser storage: ${detail}`, true);
    return;
  }
  tasks = [];
  storageAvailable = true;
  savedDataNeedsRecovery = false;
  render();
  dispatchLedgerChange();
  showNotice("The table is empty and ready for a fresh start.");
});

copySummaryButton.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(getSummaryText());
    showNotice("Study summary copied.");
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Clipboard access is unavailable";
    showNotice(`Could not copy the summary: ${detail}`, true);
  }
});

try {
  tasks = loadTasks();
} catch (error) {
  savedDataNeedsRecovery = storageAvailable;
  showNotice(error instanceof Error ? error.message : "Saved task data could not be loaded.", true);
}
try {
  subjects = loadSubjects(tasks);
  saveSubjects(subjects);
} catch (error) {
  subjects = uniqueSubjects(tasks.map((task) => task.subject));
  showNotice(error instanceof Error ? error.message : "Subject choices could not be loaded.", true);
}
render();
dispatchLedgerChange();

function switchStudyLedgerUser(userId, cloudData) {
  activeUserId = typeof userId === "string" && userId ? userId : null;
  STORAGE_KEY = activeUserId ? `${LEGACY_STORAGE_KEY}.${activeUserId}` : `${LEGACY_STORAGE_KEY}.guest`;
  SUBJECTS_KEY = activeUserId ? `${LEGACY_SUBJECTS_KEY}.${activeUserId}` : `${LEGACY_SUBJECTS_KEY}.guest`;
  storageAvailable = true;
  savedDataNeedsRecovery = false;

  if (activeUserId) {
    try {
      if (window.localStorage.getItem(STORAGE_KEY) === null) {
        const migratedUser = window.localStorage.getItem(LEGACY_MIGRATION_KEY);
        if (migratedUser === null) {
          const legacyTasks = window.localStorage.getItem(LEGACY_STORAGE_KEY);
          const legacySubjects = window.localStorage.getItem(LEGACY_SUBJECTS_KEY);
          if (legacyTasks !== null) window.localStorage.setItem(STORAGE_KEY, legacyTasks);
          if (legacySubjects !== null) window.localStorage.setItem(SUBJECTS_KEY, legacySubjects);
          if (legacyTasks !== null || legacySubjects !== null) {
            window.localStorage.setItem(LEGACY_MIGRATION_KEY, activeUserId);
          }
        }
      }
    } catch (error) {
      storageAvailable = false;
      showNotice(`Could not prepare account-specific Study Ledger storage: ${error.message}`, true);
    }
  }

  try {
    tasks = loadTasks();
  } catch (error) {
    savedDataNeedsRecovery = storageAvailable;
    showNotice(error instanceof Error ? error.message : "Study Ledger records could not be loaded.", true);
    tasks = [];
  }
  try {
    subjects = loadSubjects(tasks);
  } catch (error) {
    subjects = uniqueSubjects(tasks.map((task) => task.subject));
    showNotice(error instanceof Error ? error.message : "Study Ledger subjects could not be loaded.", true);
  }

  let cloudTasks = [];
  let cloudSubjects = [];
  if (cloudData) {
    if (Array.isArray(cloudData.tasks)) {
      try {
        cloudTasks = cloudData.tasks.map((task) => {
          validateTask(task);
          return {
            ...task,
            subject: typeof task.subject === "string" && task.subject.trim() ? task.subject.trim() : "Uncategorized",
          };
        });
      } catch (error) {
        showNotice(`Cloud Study Ledger data was invalid and was not loaded: ${error.message}`, true);
      }
    } else {
      showNotice("Cloud Study Ledger data has an invalid format and was not loaded.", true);
    }
    if (Array.isArray(cloudData.subjects)) {
      cloudSubjects = cloudData.subjects;
    }
  }

  const mergedTasks = new Map(cloudTasks.map((task) => [task.id, task]));
  for (const task of tasks) mergedTasks.set(task.id, task);
  tasks = [...mergedTasks.values()];
  const activeTasks = tasks
    .filter((task) => taskStatus(task) === "running")
    .sort((left, right) => Date.parse(left.events[left.events.length - 1].at) - Date.parse(right.events[right.events.length - 1].at));
  if (activeTasks.length > 1) {
    const pauseAt = new Date(Math.max(Date.now(), ...activeTasks.map((task) => Date.parse(task.events[task.events.length - 1].at))) + 1).toISOString();
    for (const task of activeTasks.slice(0, -1)) task.events.push({ type: "pause", at: pauseAt });
  }

  subjects = uniqueSubjects([...subjects, ...cloudSubjects, ...tasks.map((task) => task.subject)]);
  saveSubjects(subjects);
  render();
  commitTasks(tasks, null, true);
}

window.addEventListener("study-ledger-user", (event) => {
  switchStudyLedgerUser(event.detail?.uid || null, event.detail?.cloudData || null);
});
window.studyLedgerReady = true;
window.dispatchEvent(new CustomEvent("study-ledger-ready"));

window.setInterval(() => {
  updateLiveDisplays();
  const now = Date.now();
  window.dispatchEvent(new CustomEvent("study-ledger-tick", {
    detail: tasks.map((task) => ({ id: task.id, elapsedMs: getTaskElapsed(task, now) })),
  }));
}, 1000);
