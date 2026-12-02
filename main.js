import { firebaseConfig } from "./firebase-config.js";
import { chaptersFor, SUBJECTS, TRACKS } from "./syllabus.js";
import { studyToolsConfig } from "./study-tools-config.js";
import { mountStudyTools } from "./study-tools.js";

const $ = (selector) => document.querySelector(selector);
const authStatus = $("#auth-status");
const authGateStatus = $("#auth-gate-status");
const appNotice = $("#app-notice");
const signInButton = $("#google-signin");
const gateSignInButton = $("#google-signin-gate");
const signOutButton = $("#sign-out");
const accountName = $("#account-name");
const authGate = $("#auth-gate");
const appShell = $("#app-shell");
const trackSelect = $("#track-select");
const subjectSelect = $("#subject-select");
const chapterSearch = $("#chapter-search");
const trackerOwnerSelect = $("#tracker-owner-select");
const trackerViewStatus = $("#tracker-view-status");
const ledgerExamSelect = $("#task-exam");
const ledgerSubjectSelect = $("#task-subject");
const ledgerSubjectCustomInput = $("#task-subject-custom");
const ledgerChapterSelect = $("#task-chapter");
const ledgerChapterCustomInput = $("#task-chapter-custom");
const ledgerTaskNameInput = $("#task-name");
const syllabusList = $("#syllabus-list");
const memberList = $("#member-list");
const chatSearch = $("#chat-search");
const chatMessages = $("#chat-messages");
const messageForm = $("#message-form");
const sendButton = messageForm.querySelector('button[type="submit"]');
const messageInput = $("#message-input");
const allChatButton = $("#all-chat-button");
const dashboardCheckCount = $("#dashboard-check-count");
const dashboardMemberCount = $("#dashboard-member-count");

let firebase = null;
let currentUser = null;
let ledgerAppReady = Boolean(window.studyLedgerReady);
let pendingLedgerUser = null;
let currentTrack = "board";
let currentSubject = "Physics";
let ledgerTasks = Array.isArray(window.studyLedgerTasks) ? window.studyLedgerTasks : [];
let trackerTasks = ledgerTasks;
let ledgerSubjects = Array.isArray(window.studyLedgerSubjects) ? window.studyLedgerSubjects : [];
let selectedTrackerUserId = null;
let viewedTrackerProgress = Object.fromEntries(TRACKS.map(({ id }) => [id, {}]));
let activeChat = { type: "all" };
let unsubscribeChat = null;
let unsubscribeUsers = null;
let unsubscribeProgress = [];
let unsubscribeViewedTracker = [];
let progress = Object.fromEntries(TRACKS.map(({ id }) => [id, readLocalProgress(id, "guest")]));
let members = [];
let memberListError = "";
let noticeTimer;
let ledgerSaveQueue = Promise.resolve();

function updateSendButtonState() {
  sendButton.disabled = !currentUser || !firebase || !messageInput.value.trim();
}

function showStatus(message, kind = "") {
  authStatus.textContent = message;
  authStatus.dataset.kind = kind;
  authGateStatus.textContent = message;
  authGateStatus.dataset.kind = kind;
}

function updateAuthShell(user) {
  const signedIn = Boolean(user);
  authGate.hidden = signedIn;
  appShell.hidden = !signedIn;
}

function showNotice(message, kind = "") {
  window.clearTimeout(noticeTimer);
  appNotice.textContent = message;
  appNotice.dataset.kind = kind;
  appNotice.hidden = false;
  noticeTimer = window.setTimeout(() => {
    appNotice.hidden = true;
  }, 6000);
}

const studyTools = mountStudyTools({
  getFirebase: () => firebase,
  getCurrentUser: () => currentUser,
  showNotice,
  config: studyToolsConfig,
});

function readLocalProgress(track, userId) {
  try {
    const saved = window.localStorage.getItem(`study-circle.progress.${userId}.${track}`);
    if (saved === null) return {};
    const parsed = JSON.parse(saved);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("Saved chapter progress has an invalid format.");
    }
    return sanitizeProgressItems(parsed);
  } catch (error) {
    showNotice(`Could not read saved chapter progress: ${error.message}`, "error");
    return {};
  }
}

function saveLocalProgress(track) {
  try {
    window.localStorage.setItem(
      `study-circle.progress.${currentUser?.uid || "guest"}.${track}`,
      JSON.stringify(progress[track]),
    );
  } catch (error) {
    showNotice(`Could not save chapter progress in this browser: ${error.message}`, "error");
  }
}

function completedCount() {
  return Object.values(progress).reduce((total, chapters) => {
    for (const checks of Object.values(chapters)) {
      total += Object.values(checks).filter(Boolean).length;
    }
    return total;
  }, 0);
}

function currentTrackCompletedCount() {
  return Object.values(currentTrackerProgress()[currentTrack] || {}).reduce(
    (total, checks) => total + Object.values(checks).filter(Boolean).length,
    0,
  );
}

function currentTrackerProgress() {
  return selectedTrackerUserId === currentUser?.uid ? progress : viewedTrackerProgress;
}

function sanitizeProgressItems(items) {
  if (!items || typeof items !== "object" || Array.isArray(items)) return {};
  const sanitized = Object.create(null);
  for (const [chapter, checks] of Object.entries(items)) {
    if (!checks || typeof checks !== "object" || Array.isArray(checks)) continue;
    sanitized[chapter] = Object.fromEntries(
      Object.entries(checks).map(([category, checked]) => [category, checked === true]),
    );
  }
  return sanitized;
}

function updateStudyProgressLabel() {
  $("#study-progress-label").textContent = `${currentTrackCompletedCount()} complete`;
}

function updateDashboard() {
  dashboardCheckCount.textContent = String(completedCount());
  dashboardTrackLabel.textContent = `Across ${TRACKS.length} study tracks`;
  dashboardMemberCount.textContent = firebase && currentUser ? String(members.length + 1) : "—";
}

const dashboardTrackLabel = $("#dashboard-track-label");

function getExamSubjects(exam) {
  const official = exam === "general"
    ? [...new Set(Object.values(SUBJECTS).flat())]
    : [...(SUBJECTS[exam] || [])];
  const saved = ledgerSubjects.filter((subject) =>
    subject !== "Uncategorized" && !official.some((entry) => entry.toLocaleLowerCase() === subject.toLocaleLowerCase()));
  return [...official, ...saved, "__custom__"];
}

function updateLedgerSubjectOptions() {
  const selected = ledgerSubjectSelect.value;
  const exam = ledgerExamSelect.value;
  const subjects = getExamSubjects(exam);
  ledgerSubjectSelect.replaceChildren(...subjects.map((subject) => {
    const option = document.createElement("option");
    option.value = subject;
    option.textContent = subject === "__custom__" ? "Other subject…" : subject;
    return option;
  }));
  ledgerSubjectSelect.value = subjects.includes(selected)
    ? selected
    : (subjects[0] || "__custom__");
  ledgerSubjectCustomInput.hidden = ledgerSubjectSelect.value !== "__custom__";
  updateLedgerChapterOptions();
}

function ledgerSubjectValue() {
  return ledgerSubjectSelect.value === "__custom__"
    ? ledgerSubjectCustomInput.value.trim()
    : ledgerSubjectSelect.value;
}

function customChapterId(exam, subject, name) {
  const slug = `${exam}-${subject}-${name}`
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 130);
  return `custom-${slug || "chapter"}`;
}

function makeChapterOption({ id, name }, exam) {
  const option = document.createElement("option");
  option.value = id;
  option.textContent = name;
  option.dataset.chapterId = id;
  option.dataset.chapterName = name;
  option.dataset.examTrack = exam;
  return option;
}

function updateLedgerChapterOptions() {
  const exam = ledgerExamSelect.value;
  const subject = ledgerSubjectValue();
  const existing = ledgerChapterSelect.value;
  const chapterOptions = [];
  const seenNames = new Set();
  const sourceTracks = exam === "general" ? TRACKS.map(({ id }) => id) : [exam];

  for (const track of sourceTracks) {
    for (const chapter of chaptersFor(track, subject)) {
      const key = chapter.name.toLocaleLowerCase();
      if (seenNames.has(key)) continue;
      seenNames.add(key);
      const id = exam === "general"
        ? customChapterId("general", subject, chapter.name)
        : chapter.id;
      chapterOptions.push(makeChapterOption({ id, name: chapter.name }, exam));
    }
  }

  for (const task of ledgerTasks) {
    if (task.subject !== subject || !task.chapterId || !task.chapterName) continue;
    if (exam !== "general" && task.examTrack !== exam) continue;
    const key = task.chapterName.toLocaleLowerCase();
    if (seenNames.has(key)) continue;
    seenNames.add(key);
    chapterOptions.push(makeChapterOption({
      id: exam === "general" ? customChapterId("general", subject, task.chapterName) : task.chapterId,
      name: task.chapterName,
    }, exam));
  }

  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = chapterOptions.length ? "Choose chapter" : "No chapters for this subject";
  placeholder.disabled = true;
  const customOption = document.createElement("option");
  customOption.value = "__custom__";
  customOption.textContent = "Add a custom chapter…";
  customOption.dataset.examTrack = exam;
  customOption.dataset.chapterId = "";
  customOption.dataset.chapterName = "";
  ledgerChapterSelect.replaceChildren(placeholder, ...chapterOptions, customOption);
  ledgerChapterSelect.value = existing === "__custom__"
    ? "__custom__"
    : chapterOptions.some((option) => option.value === existing) ? existing : "";
  ledgerChapterCustomInput.hidden = ledgerChapterSelect.value !== "__custom__";
}

function taskStatus(task) {
  if (["not-started", "running", "paused", "finished"].includes(task.status)) {
    return task.status;
  }
  const lastEvent = task.events[task.events.length - 1];
  if (!lastEvent) return "not-started";
  if (lastEvent.type === "stop") return "finished";
  if (lastEvent.type === "pause") return "paused";
  return "running";
}

function taskElapsed(task, now = Date.now()) {
  if (Number.isFinite(task.elapsedMs)) return task.elapsedMs;
  let total = 0;
  let activeSince = null;
  for (const event of task.events) {
    const at = Date.parse(event.at);
    if (event.type === "start" || event.type === "resume") activeSince = at;
    else if ((event.type === "pause" || event.type === "stop") && activeSince !== null) {
      total += Math.max(0, at - activeSince);
      activeSince = null;
    }
  }
  if (activeSince !== null) total += Math.max(0, now - activeSince);
  return total;
}

function formatDuration(milliseconds) {
  const seconds = Math.floor(Math.max(0, milliseconds) / 1000);
  return [Math.floor(seconds / 3600), Math.floor((seconds % 3600) / 60), seconds % 60]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");
}

function matchesChapterTask(task, chapter) {
  if (task.subject !== currentSubject || task.chapterName !== chapter.name) return false;
  return task.examTrack === "general"
    || (task.examTrack === currentTrack && (task.chapterId === chapter.id || chapter.custom));
}

function isViewingOwnTracker() {
  return Boolean(currentUser) && selectedTrackerUserId === currentUser.uid;
}

function trackerOwnerName(userId = selectedTrackerUserId) {
  if (userId === currentUser?.uid) return currentUser.displayName || currentUser.email || "My tracker";
  return members.find((member) => member.uid === userId)?.displayName || "Classmate";
}

function renderTrackerOwnerOptions() {
  if (!currentUser) return;
  const selected = selectedTrackerUserId || currentUser.uid;
  const owners = [
    { uid: currentUser.uid, displayName: "My tracker" },
    ...members.filter((member) => member.uid !== currentUser.uid),
  ];
  trackerOwnerSelect.replaceChildren(...owners.map((owner) => {
    const option = document.createElement("option");
    option.value = owner.uid;
    option.textContent = owner.displayName || "Classmate";
    return option;
  }));
  selectedTrackerUserId = owners.some((owner) => owner.uid === selected) ? selected : currentUser.uid;
  trackerOwnerSelect.value = selectedTrackerUserId;
  if (selectedTrackerUserId !== selected) showTrackerOwner(selectedTrackerUserId);
  else updateTrackerOwnerStatus();
}

function updateTrackerOwnerStatus() {
  if (isViewingOwnTracker()) {
    trackerViewStatus.hidden = true;
    trackerViewStatus.textContent = "";
    return;
  }
  trackerViewStatus.hidden = false;
  trackerViewStatus.textContent = `Viewing ${trackerOwnerName()}'s tracker · read-only`;
}

function stopViewedTrackerSubscriptions() {
  for (const unsubscribe of unsubscribeViewedTracker) unsubscribe();
  unsubscribeViewedTracker = [];
}

function sanitizeSharedTrackerTasks(tasks) {
  if (!Array.isArray(tasks)) return [];
  return tasks.filter((task) =>
    task
    && typeof task.id === "string"
    && typeof task.name === "string"
    && typeof task.subject === "string"
    && typeof task.chapterId === "string"
    && typeof task.chapterName === "string"
    && ["general", "board", "mains", "advanced"].includes(task.examTrack)
    && ["not-started", "running", "paused", "finished"].includes(task.status)
    && Number.isFinite(task.elapsedMs)
    && task.elapsedMs >= 0);
}

function sharedTrackerTask(task) {
  return {
    id: task.id,
    name: task.name,
    subject: task.subject,
    examTrack: task.examTrack,
    chapterId: task.chapterId,
    chapterName: task.chapterName,
    status: taskStatus(task),
    elapsedMs: taskElapsed(task),
  };
}

function sameSharedTrackerTask(left, right) {
  return Object.keys(right).length === Object.keys(left).length
    && Object.keys(right).every((key) => left[key] === right[key]);
}

async function syncSharedTrackerTasks(userId, tasks) {
  const collection = firebase.collection(firebase.db, "users", userId, "sharedTracker");
  const snapshot = await firebase.getDocs(collection);
  const existing = new Map(snapshot.docs.map((entry) => [entry.id, entry]));
  const desired = new Map(tasks
    .filter((task) => task.examTrack && task.chapterId && task.chapterName)
    .map(sharedTrackerTask)
    .map((task) => [encodeURIComponent(task.id), task]));
  const operations = [];

  for (const [documentId, entry] of existing) {
    if (!desired.has(documentId)) operations.push({ type: "delete", reference: entry.ref });
  }
  for (const [documentId, task] of desired) {
    const current = existing.get(documentId);
    if (!current || !sameSharedTrackerTask(current.data(), task)) {
      operations.push({
        type: "set",
        reference: firebase.doc(collection, documentId),
        data: task,
      });
    }
  }

  for (let index = 0; index < operations.length; index += 450) {
    const batch = firebase.writeBatch(firebase.db);
    for (const operation of operations.slice(index, index + 450)) {
      if (operation.type === "delete") batch.delete(operation.reference);
      else batch.set(operation.reference, operation.data);
    }
    await batch.commit();
  }
}

function showTrackerOwner(userId) {
  if (!currentUser || !firebase) return;
  selectedTrackerUserId = userId;
  trackerOwnerSelect.value = userId;
  stopViewedTrackerSubscriptions();
  if (isViewingOwnTracker()) {
    trackerTasks = ledgerTasks;
    updateTrackerOwnerStatus();
    renderChapters();
    return;
  }

  const activeUserId = currentUser.uid;
  viewedTrackerProgress = Object.fromEntries(TRACKS.map(({ id }) => [id, {}]));
  trackerTasks = [];
  updateTrackerOwnerStatus();
  renderChapters();
  const { doc, onSnapshot } = firebase;
  for (const { id: track } of TRACKS) {
    const unsubscribe = onSnapshot(
      doc(firebase.db, "users", userId, "progress", track),
      (snapshot) => {
        if (currentUser?.uid !== activeUserId || selectedTrackerUserId !== userId) return;
        const items = snapshot.exists() ? snapshot.data().items : {};
        viewedTrackerProgress[track] = sanitizeProgressItems(items);
        if (track === currentTrack) renderChapters();
        updateStudyProgressLabel();
      },
      (error) => showNotice(`Could not load ${trackerOwnerName(userId)}'s ${track} tracker: ${error.message}`, "error"),
    );
    unsubscribeViewedTracker.push(unsubscribe);
  }

  const unsubscribeTasks = onSnapshot(
    firebase.collection(firebase.db, "users", userId, "sharedTracker"),
    (snapshot) => {
      if (currentUser?.uid !== activeUserId || selectedTrackerUserId !== userId) return;
      trackerTasks = sanitizeSharedTrackerTasks(snapshot.docs.map((entry) => entry.data()));
      renderChapters();
    },
    (error) => showNotice(`Could not load ${trackerOwnerName(userId)}'s linked Ledger tasks: ${error.message}`, "error"),
  );
  unsubscribeViewedTracker.push(unsubscribeTasks);
}

function dispatchLedgerCommand(action, taskId) {
  window.dispatchEvent(new CustomEvent("study-ledger-command", {
    detail: { action, taskId },
  }));
}

function addChapterTaskButton(chapter) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "chapter-add-task";
  button.textContent = "＋ Add study task";
  button.addEventListener("click", () => {
    const hasGeneralTask = ledgerTasks.some((task) =>
      task.examTrack === "general" && task.subject === currentSubject && task.chapterName === chapter.name);
    ledgerExamSelect.value = chapter.custom && hasGeneralTask ? "general" : currentTrack;
    updateLedgerSubjectOptions();
    ledgerSubjectSelect.value = currentSubject;
    ledgerSubjectCustomInput.hidden = true;
    updateLedgerChapterOptions();
    const option = [...ledgerChapterSelect.options].find((entry) =>
      entry.dataset.chapterId === chapter.id || entry.dataset.chapterName === chapter.name);
    if (option) ledgerChapterSelect.value = option.value;
    ledgerChapterCustomInput.hidden = true;
    openView("ledger");
    ledgerTaskNameInput.focus();
  });
  return button;
}

function renderChapterTasks(chapter) {
  const linkedTasks = trackerTasks.filter((task) => matchesChapterTask(task, chapter));
  const section = document.createElement("section");
  section.className = "chapter-study-tasks";
  const heading = document.createElement("h4");
  heading.className = "chapter-study-heading";
  heading.textContent = `Study Ledger tasks · ${linkedTasks.length}`;
  section.append(heading);

  for (const task of linkedTasks) {
    const card = document.createElement("div");
    card.className = "chapter-study-task";
    const copy = document.createElement("div");
    copy.className = "chapter-study-task-copy";
    const name = document.createElement("strong");
    name.textContent = task.name;
    const meta = document.createElement("span");
    meta.className = "chapter-study-task-meta";
    const status = document.createElement("span");
    status.textContent = {
      "not-started": "Not started",
      running: "Running",
      paused: "Paused",
      finished: "Finished",
    }[taskStatus(task)];
    const duration = document.createElement("span");
    duration.className = "chapter-study-duration";
    duration.dataset.ledgerTaskDuration = task.id;
    duration.textContent = formatDuration(taskElapsed(task));
    meta.append(status, duration);
    copy.append(name, meta);
    card.append(copy);

    if (!isViewingOwnTracker()) {
      section.append(card);
      continue;
    }

    const actions = document.createElement("div");
    actions.className = "chapter-task-actions";
    const taskState = taskStatus(task);
    if (taskState === "running") {
      for (const [label, action, className] of [
        ["Pause", "pause", "button-pause"],
        ["Finish", "finish", "button-finish"],
      ]) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = `button ${className}`;
        button.textContent = label;
        button.addEventListener("click", () => dispatchLedgerCommand(action, task.id));
        actions.append(button);
      }
    } else if (taskState === "not-started" || taskState === "paused") {
      const start = document.createElement("button");
      start.type = "button";
      start.className = "button button-start";
      start.textContent = taskState === "paused" ? "Resume" : "Start";
      start.addEventListener("click", () => dispatchLedgerCommand("start", task.id));
      actions.append(start);
      if (taskState === "paused") {
        const finish = document.createElement("button");
        finish.type = "button";
        finish.className = "button button-finish";
        finish.textContent = "Finish";
        finish.addEventListener("click", () => dispatchLedgerCommand("finish", task.id));
        actions.append(finish);
      }
    }
    if (actions.childElementCount > 0) card.append(actions);
    section.append(card);
  }

  if (isViewingOwnTracker()) section.append(addChapterTaskButton(chapter));
  return section;
}

function renderChapters() {
  updateStudyProgressLabel();
  const search = chapterSearch.value.trim().toLocaleLowerCase();
  const chapters = [...chaptersFor(currentTrack, currentSubject)];
  const chapterNames = new Set(chapters.map((chapter) => chapter.name.toLocaleLowerCase()));
  for (const task of trackerTasks) {
    if (!matchesChapterTask(task, { id: task.chapterId, name: task.chapterName })) continue;
    const key = task.chapterName.toLocaleLowerCase();
    if (chapterNames.has(key)) continue;
    chapterNames.add(key);
    chapters.push({
      id: task.chapterId,
      name: task.chapterName,
      grade: 12,
      categories: [],
      custom: true,
    });
  }
  const visibleChapters = chapters
    .filter((item) => item.name.toLocaleLowerCase().includes(search));
  syllabusList.replaceChildren();

  if (visibleChapters.length === 0) {
    const empty = document.createElement("p");
    empty.className = "empty-copy";
    empty.textContent = trackerTasks.some((task) => task.examTrack === "general")
      ? "No chapters match. Add a task in Study Ledger to create a General chapter."
      : "No chapters match that search.";
    syllabusList.append(empty);
    return;
  }

  for (const item of visibleChapters) {
    const card = document.createElement("article");
    card.className = "chapter-card";
    const header = document.createElement("div");
    header.className = "chapter-header";
    const headingBlock = document.createElement("div");
    const title = document.createElement("h3");
    title.className = "chapter-title";
    title.textContent = item.name;
    const meta = document.createElement("div");
    meta.className = "chapter-meta";
    const badge = document.createElement("span");
    badge.className = "chapter-badge";
    badge.textContent = item.custom
      ? `General study · ${currentTrack === "board" ? "Boards" : currentTrack === "mains" ? "JEE Main" : "JEE Advanced"}`
      : currentTrack === "board"
        ? `Class ${item.grade} · Boards`
        : `Class ${item.grade} · ${item.jeeMain && item.jeeAdvanced ? "Main + Advanced" : item.jeeMain ? "Main only" : "Advanced only"}`;
    meta.append(badge);
    headingBlock.append(title, meta);
    header.append(headingBlock);

    const checks = document.createElement("div");
    checks.className = "chapter-checks";
    for (const category of item.categories) {
      const label = document.createElement("label");
      label.className = "chapter-check";
      const input = document.createElement("input");
      input.type = "checkbox";
      input.checked = Boolean(currentTrackerProgress()[currentTrack]?.[item.id]?.[category]);
      input.disabled = !isViewingOwnTracker();
      input.dataset.track = currentTrack;
      input.dataset.chapter = item.id;
      input.dataset.category = category;
      const text = document.createElement("span");
      text.textContent = category;
      label.append(input, text);
      checks.append(label);
    }
    card.append(header, checks, renderChapterTasks(item));
    syllabusList.append(card);
  }
}

function renderSubjectOptions() {
  const subjects = SUBJECTS[currentTrack] || [];
  if (!subjects.includes(currentSubject)) currentSubject = subjects[0] || "";
  subjectSelect.replaceChildren(...subjects.map((subject) => {
    const option = document.createElement("option");
    option.value = subject;
    option.textContent = subject;
    return option;
  }));
  subjectSelect.value = currentSubject;
  renderChapters();
  updateLedgerSubjectOptions();
}

function openView(name) {
  if (!currentUser) return;
  for (const view of document.querySelectorAll(".app-view")) {
    view.hidden = view.id !== `${name}-view`;
  }
  for (const button of document.querySelectorAll(".nav-tab")) {
    const selected = button.dataset.view === name;
    button.classList.toggle("is-active", selected);
    button.setAttribute("aria-current", selected ? "page" : "false");
  }
  if (name === "chats" && currentUser && firebase && !unsubscribeChat) {
    subscribeToChat();
  }
  studyTools.openView(name);
}

function appendAvatar(container, user, fallback = "•") {
  container.className = "chat-avatar";
  let photoURL = "";
  if (typeof user?.photoURL === "string") {
    try {
      const url = new URL(user.photoURL);
      if (url.protocol === "https:" && url.hostname.endsWith(".googleusercontent.com")) {
        photoURL = url.href;
      }
    } catch {
      photoURL = "";
    }
  }
  if (photoURL) {
    const image = document.createElement("img");
    image.src = photoURL;
    image.alt = "";
    image.referrerPolicy = "no-referrer";
    image.addEventListener("error", () => {
      container.textContent = (user.displayName || fallback).slice(0, 1).toLocaleUpperCase();
    }, { once: true });
    container.replaceChildren(image);
  } else {
    container.textContent = (user?.displayName || fallback).slice(0, 1).toLocaleUpperCase();
  }
}

function renderMembers() {
  memberList.replaceChildren();
  const search = chatSearch.value.trim().toLocaleLowerCase();
  const classmates = members.filter((member) => member.uid !== currentUser?.uid);
  const visibleMembers = classmates.filter((member) =>
    (member.displayName || "Classmate").toLocaleLowerCase().includes(search));
  $("#classmate-count").textContent = currentUser ? String(classmates.length) : "";
  dashboardMemberCount.textContent = currentUser ? String(classmates.length + 1) : "—";
  if (!currentUser) {
    const empty = document.createElement("p");
    empty.className = "empty-copy";
    empty.textContent = "Sign in to see classmates.";
    memberList.append(empty);
    return;
  }
  if (visibleMembers.length === 0) {
    const empty = document.createElement("p");
    empty.className = "empty-copy";
    empty.textContent = search
      ? "No classmates match your search."
      : memberListError || "No other classmates have signed up yet.";
    memberList.append(empty);
    return;
  }

  for (const member of visibleMembers) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `chat-list-item${activeChat.type === "private" && activeChat.uid === member.uid ? " is-selected" : ""}`;
    button.addEventListener("click", () => openPrivateChat(member));
    const avatar = document.createElement("span");
    appendAvatar(avatar, member);
    const copy = document.createElement("span");
    copy.className = "chat-list-copy";
    const name = document.createElement("strong");
    name.textContent = member.displayName || "Classmate";
    const hint = document.createElement("small");
    hint.textContent = "Private chat";
    copy.append(name, hint);
    button.append(avatar, copy);
    memberList.append(button);
  }
}

function clearChatSubscription() {
  if (unsubscribeChat) unsubscribeChat();
  unsubscribeChat = null;
}

function renderMessageList(messages) {
  const shouldScroll = chatMessages.scrollHeight - chatMessages.scrollTop - chatMessages.clientHeight < 60;
  chatMessages.replaceChildren();
  if (messages.length === 0) {
    const empty = document.createElement("p");
    empty.className = "empty-copy";
    empty.textContent = "No messages yet. Start the conversation.";
    chatMessages.append(empty);
    return;
  }
  for (const message of messages) {
    const bubble = document.createElement("article");
    bubble.className = `message${message.senderId === currentUser?.uid ? " is-own" : ""}`;
    if (activeChat.type === "all" && message.senderId !== currentUser?.uid) {
      const author = document.createElement("span");
      author.className = "message-author";
      author.textContent = message.senderName || "Classmate";
      bubble.append(author);
    }
    const text = document.createElement("div");
    text.className = "message-text";
    text.textContent = message.text;
    const time = document.createElement("time");
    time.className = "message-time";
    const date = message.createdAt?.toDate?.();
    time.textContent = date
      ? new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(date)
      : "Sending…";
    bubble.append(text, time);
    chatMessages.append(bubble);
  }
  if (shouldScroll) chatMessages.scrollTop = chatMessages.scrollHeight;
}

function showChatPlaceholder(message) {
  chatMessages.replaceChildren();
  const empty = document.createElement("div");
  empty.className = "chat-empty-state";
  const title = document.createElement("strong");
  title.textContent = firebase ? "Your class chat starts here" : "Bring your study group together";
  const description = document.createElement("span");
  description.textContent = message;
  empty.append(title, description);
  if (!firebase) {
    const setup = document.createElement("button");
    setup.type = "button";
    setup.className = "button button-primary";
    setup.textContent = "Set up Firebase chat";
    setup.addEventListener("click", () => openView("setup"));
    empty.append(setup);
  }
  chatMessages.append(empty);
}

function subscribeToChat() {
  if (!firebase || !currentUser) {
    showChatPlaceholder(firebase ? "Sign in with Google to view messages." : "Add Firebase configuration to enable chats.");
    return;
  }
  clearChatSubscription();
  showChatPlaceholder("Connecting to class chat…");
  const { collection, limit, onSnapshot, orderBy, query } = firebase;
  const userId = currentUser.uid;
  const subscribedChat = { ...activeChat };
  const chatCollection = subscribedChat.type === "all"
    ? collection(firebase.db, "allChat")
    : collection(firebase.db, "privateChats", subscribedChat.roomId, "messages");
  unsubscribeChat = onSnapshot(
    query(chatCollection, orderBy("createdAt", "desc"), limit(100)),
    (snapshot) => {
      const sameChat = activeChat.type === subscribedChat.type
        && (activeChat.type === "all" || activeChat.roomId === subscribedChat.roomId);
      if (currentUser?.uid !== userId || !sameChat) return;
      renderMessageList(snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() })).reverse());
    },
    (error) => {
      showNotice(`Could not load messages: ${error.message}`, "error");
      const message = error.code === "permission-denied"
        ? "Firestore denied access. Check that the signed-in user can read this chat and that the current Firestore rules are published."
        : `Messages could not be loaded: ${error.message}`;
      showChatPlaceholder(message);
    },
  );
}

function updateActiveChatHeader(title, subtitle, avatarUser) {
  $("#active-chat-title").textContent = title;
  $("#active-chat-subtitle").textContent = subtitle;
  const avatar = $("#active-chat-avatar");
  appendAvatar(avatar, avatarUser, "#");
  if (activeChat.type === "all") avatar.classList.add("all-avatar");
}

function selectAllChat() {
  activeChat = { type: "all" };
  allChatButton.classList.add("is-selected");
  renderMembers();
  updateActiveChatHeader("All Chat", "Class 12 · JEE study group", { displayName: "#" });
  $("#active-chat-avatar").classList.add("all-avatar");
  if (currentUser && firebase) subscribeToChat();
  else showChatPlaceholder("Sign in to load messages.");
}

async function openPrivateChat(member) {
  if (!currentUser || !firebase) {
    showNotice("Sign in with Google to start a private chat.", "error");
    return;
  }
  const memberIds = [currentUser.uid, member.uid].sort();
  const roomId = memberIds.join("__");
  activeChat = { type: "private", uid: member.uid, roomId };
  allChatButton.classList.remove("is-selected");
  renderMembers();
  updateActiveChatHeader(member.displayName || "Classmate", "Private conversation", member);
  try {
    await firebase.setDoc(firebase.doc(firebase.db, "privateChats", roomId), {
      memberIds,
      type: "private",
    }, { merge: true });
    subscribeToChat();
  } catch (error) {
    showNotice(`Could not open private chat: ${error.message}`, "error");
    showChatPlaceholder("This private chat could not be opened.");
  }
}

async function sendMessage(event) {
  event.preventDefault();
  const text = messageInput.value.trim();
  if (!text || !currentUser || !firebase) return;
  const senderId = currentUser.uid;
  const sendingChat = { ...activeChat };
  messageInput.disabled = true;
  sendButton.disabled = true;
  try {
    const collectionPath = sendingChat.type === "all"
      ? ["allChat"]
      : ["privateChats", sendingChat.roomId, "messages"];
    if (sendingChat.type === "private") {
      await firebase.setDoc(firebase.doc(firebase.db, "privateChats", sendingChat.roomId), {
        memberIds: [senderId, sendingChat.uid].sort(),
        type: "private",
      }, { merge: true });
    }
    await firebase.addDoc(firebase.collection(firebase.db, ...collectionPath), {
      senderId,
      senderName: currentUser.displayName || "Classmate",
      text,
      createdAt: firebase.serverTimestamp(),
    });
    messageInput.value = "";
  } catch (error) {
    showNotice(`Message could not be sent: ${error.message}`, "error");
  } finally {
    if (currentUser?.uid === senderId) {
      messageInput.disabled = false;
      updateSendButtonState();
      messageInput.focus();
    }
  }
}

function watchMembers() {
  if (!firebase || !currentUser) return;
  const userId = currentUser.uid;
  if (unsubscribeUsers) unsubscribeUsers();
  memberListError = "";
  const users = firebase.collection(firebase.db, "users");
  unsubscribeUsers = firebase.onSnapshot(
    firebase.query(users, firebase.orderBy("displayName")),
    (snapshot) => {
      if (currentUser?.uid !== userId) return;
      members = snapshot.docs.map((entry) => ({ uid: entry.id, ...entry.data() }));
      memberListError = "";
      renderMembers();
      renderTrackerOwnerOptions();
      updateDashboard();
    },
    (error) => {
      if (currentUser?.uid !== userId) return;
      memberListError = error.code === "permission-denied"
        ? "Firestore denied access to classmates. Publish the current firestore.rules to your Firebase project."
        : `Could not load classmates: ${error.message}`;
      renderMembers();
      showNotice(`Could not load the member list: ${error.message}`, "error");
    },
  );
}

function stopProgressSync() {
  for (const unsubscribe of unsubscribeProgress) unsubscribe();
  unsubscribeProgress = [];
}

function startProgressSync() {
  stopProgressSync();
  const userId = currentUser.uid;
  progress = Object.fromEntries(TRACKS.map(({ id }) => [id, readLocalProgress(id, userId)]));
  for (const { id: track } of TRACKS) {
    const reference = firebase.doc(firebase.db, "users", userId, "progress", track);
    const unsubscribe = firebase.onSnapshot(reference, (snapshot) => {
      if (currentUser?.uid !== userId) return;
      const cached = progress[track];
      if (snapshot.exists()) {
        const remote = sanitizeProgressItems(snapshot.data().items);
        progress[track] = remote;
        saveLocalProgress(track);
      } else if (Object.keys(cached).length > 0) {
        firebase.setDoc(reference, { items: cached, updatedAt: firebase.serverTimestamp() })
          .catch((error) => showNotice(`Could not sync saved progress: ${error.message}`, "error"));
      }
      if (track === currentTrack && isViewingOwnTracker()) renderChapters();
      updateDashboard();
    }, (error) => showNotice(`Could not sync ${track} progress: ${error.message}`, "error"));
    unsubscribeProgress.push(unsubscribe);
  }
}

async function saveRemoteProgress(track) {
  if (!firebase || !currentUser) return;
  try {
    await firebase.setDoc(
      firebase.doc(firebase.db, "users", currentUser.uid, "progress", track),
      { items: progress[track], updatedAt: firebase.serverTimestamp() },
      { merge: true },
    );
  } catch (error) {
    showNotice(`Progress could not be synced: ${error.message}`, "error");
  }
}

function onProgressChange(event) {
  const input = event.target;
  if (!(input instanceof HTMLInputElement) || input.type !== "checkbox" || !isViewingOwnTracker()) return;
  const { track, chapter, category } = input.dataset;
  if (!track || !chapter || !category) return;
  if (!progress[track][chapter]) progress[track][chapter] = {};
  progress[track][chapter][category] = input.checked;
  saveLocalProgress(track);
  saveRemoteProgress(track);
  updateDashboard();
  updateStudyProgressLabel();
}

function dispatchLedgerUser(detail) {
  if (!ledgerAppReady) {
    pendingLedgerUser = detail;
    return;
  }
  window.dispatchEvent(new CustomEvent("study-ledger-user", { detail }));
}

async function onAuthChange(user) {
  updateAuthShell(user);
  const previousUser = currentUser;
  currentUser = user;
  await studyTools.onAuthChange(user);
  stopViewedTrackerSubscriptions();
  clearChatSubscription();
  stopProgressSync();
  if (unsubscribeUsers) unsubscribeUsers();
  unsubscribeUsers = null;
  members = [];
  memberListError = "";
  activeChat = { type: "all" };
  allChatButton.classList.add("is-selected");
  updateActiveChatHeader("All Chat", "Class 12 · JEE study group", { displayName: "#" });
  if (!user) {
    selectedTrackerUserId = null;
    trackerTasks = [];
    trackerViewStatus.hidden = true;
    trackerOwnerSelect.replaceChildren();
    accountName.textContent = firebase ? "Not signed in" : "Local preview";
    signInButton.hidden = !firebase;
    signOutButton.hidden = true;
    messageInput.disabled = true;
    updateSendButtonState();
    $("#chat-status").textContent = firebase ? "Sign in to chat with your classmates." : "Firebase setup is needed for chat.";
    if (firebase && previousUser) {
      dispatchLedgerUser({ uid: null });
    }
    progress = Object.fromEntries(TRACKS.map(({ id }) => [id, readLocalProgress(id, "guest")]));
    renderMembers();
    renderChapters();
    updateDashboard();
    if (activeChat.type === "all") showChatPlaceholder(firebase ? "Sign in to load messages." : "Add Firebase configuration to enable chats.");
    return;
  }

  selectedTrackerUserId = user.uid;
  trackerTasks = ledgerTasks;
  viewedTrackerProgress = Object.fromEntries(TRACKS.map(({ id }) => [id, {}]));
  trackerOwnerSelect.replaceChildren();
  updateTrackerOwnerStatus();
  accountName.textContent = user.displayName || user.email || "Signed in";
  signInButton.hidden = true;
  signOutButton.hidden = false;
  messageInput.disabled = false;
  updateSendButtonState();
  $("#chat-status").textContent = "Choose All Chat or a classmate to message.";
  subscribeToChat();
  watchMembers();
  try {
    await firebase.setDoc(firebase.doc(firebase.db, "users", user.uid), {
      uid: user.uid,
      displayName: user.displayName || "Classmate",
      photoURL: user.photoURL || "",
      lastSeen: firebase.serverTimestamp(),
    }, { merge: true });
    if (currentUser?.uid !== user.uid) return;
    const ledgerSnapshot = await firebase.getDoc(firebase.doc(firebase.db, "users", user.uid, "ledger", "data"));
    if (currentUser?.uid !== user.uid) return;
    dispatchLedgerUser({
      uid: user.uid,
      cloudData: ledgerSnapshot.exists() ? ledgerSnapshot.data() : null,
    });
    startProgressSync();
    renderTrackerOwnerOptions();
    renderChapters();
    updateDashboard();
  } catch (error) {
    if (currentUser?.uid !== user.uid) return;
    if (error.code === "permission-denied" && members.length === 0) {
      memberListError = "Firestore denied access to account data. Publish the current firestore.rules and reload.";
      renderMembers();
    }
    showStatus(`Signed in, but Firebase data setup failed: ${error.message}`, "error");
    showNotice(`Could not finish setting up your account: ${error.message}`, "error");
  }
}

async function initializeFirebase() {
  const configured = firebaseConfig.apiKey
    && firebaseConfig.projectId
    && !Object.values(firebaseConfig).some((value) => typeof value === "string" && value.startsWith("YOUR_"));
  if (!configured) {
    signInButton.hidden = true;
    gateSignInButton.hidden = true;
    accountName.textContent = "Local preview";
    showStatus("Google sign-in is not configured yet. Add the Firebase web app config and enable Google Authentication to enter.");
    $("#chat-status").textContent = "Firebase setup is needed for chat.";
    showChatPlaceholder("Add Firebase configuration to enable chats.");
    return;
  }

  try {
    const [appSdk, authSdk, firestoreSdk] = await Promise.all([
      import("https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js"),
      import("https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js"),
      import("https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js"),
    ]);
    const app = appSdk.initializeApp(firebaseConfig);
    const auth = authSdk.getAuth(app);
    const db = firestoreSdk.getFirestore(app);
    firebase = {
      ...authSdk,
      ...firestoreSdk,
      auth,
      db,
    };
    const signInWithGoogle = async () => {
      signInButton.disabled = true;
      gateSignInButton.disabled = true;
      try {
        await firebase.signInWithPopup(firebase.auth, new firebase.GoogleAuthProvider());
      } catch (error) {
        showStatus(`Google sign-in failed: ${error.message}`, "error");
      } finally {
        signInButton.disabled = false;
        gateSignInButton.disabled = false;
      }
    };
    signInButton.addEventListener("click", signInWithGoogle);
    gateSignInButton.addEventListener("click", signInWithGoogle);
    signOutButton.addEventListener("click", async () => {
      try {
        await firebase.signOut(firebase.auth);
      } catch (error) {
        showNotice(`Could not sign out: ${error.message}`, "error");
      }
    });
    authSdk.onAuthStateChanged(auth, (user) => {
      showStatus(user ? `Signed in as ${user.displayName || user.email}.` : "Sign in with Google to find classmates and sync your chapter progress.", user ? "success" : "");
      onAuthChange(user);
    }, (error) => showStatus(`Authentication error: ${error.message}`, "error"));
  } catch (error) {
    signInButton.hidden = true;
    gateSignInButton.hidden = true;
    showStatus(`Firebase could not start: ${error.message}. Check your web config and network connection.`, "error");
    $("#chat-status").textContent = "Firebase could not start.";
    showChatPlaceholder("Firebase setup is unavailable.");
  }
}

window.addEventListener("study-ledger-ready", () => {
  ledgerAppReady = true;
  if (pendingLedgerUser) {
    window.dispatchEvent(new CustomEvent("study-ledger-user", { detail: pendingLedgerUser }));
    pendingLedgerUser = null;
  }
});

window.addEventListener("study-ledger-change", (event) => {
  const { uid, tasks, subjects } = event.detail || {};
  ledgerTasks = Array.isArray(tasks) ? tasks : [];
  ledgerSubjects = Array.isArray(subjects) ? subjects : [];
  if (isViewingOwnTracker()) trackerTasks = ledgerTasks;
  updateLedgerSubjectOptions();
  renderChapters();
  if (!firebase || !currentUser || uid !== currentUser.uid) return;
  const userId = currentUser.uid;
  const taskRecords = Array.isArray(tasks) ? tasks : [];
  const subjectRecords = Array.isArray(subjects) ? subjects : [];
  const ledgerData = { tasks: taskRecords, subjects: subjectRecords, updatedAt: firebase.serverTimestamp() };
  ledgerSaveQueue = ledgerSaveQueue
    .then(async () => {
      await firebase.setDoc(firebase.doc(firebase.db, "users", userId, "ledger", "data"), ledgerData);
      await syncSharedTrackerTasks(userId, taskRecords);
    })
    .catch((error) => {
      showNotice(`Study Ledger or shared tracker sync failed: ${error.message}`, "error");
    });
});

window.addEventListener("study-ledger-tick", (event) => {
  const elapsedById = new Map((event.detail || []).map(({ id, elapsedMs }) => [id, elapsedMs]));
  for (const element of syllabusList.querySelectorAll("[data-ledger-task-duration]")) {
    const elapsed = elapsedById.get(element.dataset.ledgerTaskDuration);
    if (elapsed !== undefined) element.textContent = formatDuration(elapsed);
  }
});

for (const button of document.querySelectorAll(".nav-tab")) {
  button.addEventListener("click", () => openView(button.dataset.view));
}
for (const button of document.querySelectorAll("[data-open-view]")) {
  button.addEventListener("click", () => openView(button.dataset.openView));
}
trackSelect.addEventListener("change", () => {
  currentTrack = trackSelect.value;
  renderSubjectOptions();
  updateStudyProgressLabel();
});
trackerOwnerSelect.addEventListener("change", () => {
  showTrackerOwner(trackerOwnerSelect.value);
});
ledgerExamSelect.addEventListener("change", updateLedgerSubjectOptions);
ledgerSubjectSelect.addEventListener("change", () => {
  ledgerSubjectCustomInput.hidden = ledgerSubjectSelect.value !== "__custom__";
  updateLedgerChapterOptions();
});
ledgerSubjectCustomInput.addEventListener("input", updateLedgerChapterOptions);
ledgerChapterSelect.addEventListener("change", () => {
  ledgerChapterCustomInput.hidden = ledgerChapterSelect.value !== "__custom__";
  if (!ledgerChapterCustomInput.hidden) ledgerChapterCustomInput.focus();
});
chatSearch.addEventListener("input", renderMembers);
subjectSelect.addEventListener("change", () => {
  currentSubject = subjectSelect.value;
  renderChapters();
});
chapterSearch.addEventListener("input", renderChapters);
syllabusList.addEventListener("change", onProgressChange);
allChatButton.addEventListener("click", selectAllChat);
messageInput.addEventListener("input", updateSendButtonState);
messageForm.addEventListener("submit", sendMessage);

renderSubjectOptions();
updateLedgerSubjectOptions();
updateDashboard();
renderMembers();
initializeFirebase();
