const DRIVE_FOLDER_MIME = "application/vnd.google-apps.folder";
const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
const MAX_CONTEXT_FILES = 6;

const $ = (selector) => document.querySelector(selector);
const aiStatus = $("#ai-status");
const aiMessages = $("#ai-chat-messages");
const aiForm = $("#ai-question-form");
const aiQuestion = $("#ai-question");
const aiAskButton = $("#ai-ask-button");
const aiFolderSelect = $("#ai-context-folder");
const aiRefreshFolders = $("#ai-refresh-folders");
const driveConnectButton = $("#drive-connect");
const driveDisconnectButton = $("#drive-disconnect");
const driveStatus = $("#drive-status");
const driveStatusDot = $(".drive-status-dot");
const driveRefreshButton = $("#drive-refresh");
const driveOrganizeButton = $("#drive-organize");
const driveCreateFolderButton = $("#drive-create-folder");
const driveAddFilesButton = $("#drive-add-files");
const driveFileInput = $("#drive-file-input");
const driveBreadcrumbs = $("#drive-breadcrumbs");
const driveFileList = $("#drive-file-list");
const destinationDialog = $("#drive-destination-dialog");
const destinationForm = $("#drive-destination-form");
const destinationSelect = $("#drive-destination-select");
const destinationConfirm = $("#drive-destination-confirm");
const destinationName = $("#drive-destination-name");
const driveLinkSharing = $("#drive-link-sharing");
const previewDialog = $("#drive-preview-dialog");
const previewTitle = $("#drive-preview-title");
const previewOpenLink = $("#drive-preview-open");
const previewContent = $("#drive-preview-content");

const DRIVE_READ_SCOPE = "https://www.googleapis.com/auth/drive.readonly";
const DRIVE_WRITE_SCOPE = "https://www.googleapis.com/auth/drive.file";
const ROOT_FOLDER = { id: "root", name: "My Drive", parents: [] };

export function mountStudyTools({ getFirebase, getCurrentUser, showNotice, config }) {
  let currentUser = null;
  let driveConnected = false;
  let activeFolder = ROOT_FOLDER;
  let folderPath = [ROOT_FOLDER];
  let allFolders = [ROOT_FOLDER];
  let stagedFiles = [];
  let stagedGeneratedFile = null;
  let previewObjectUrl = null;
  let aiHistory = [];
  let isAsking = false;

  const workerReady = Boolean(config.apiBaseUrl && config.googleClientId);

  function setDriveControls(enabled) {
    driveRefreshButton.disabled = !enabled;
    driveOrganizeButton.disabled = !enabled;
    driveCreateFolderButton.disabled = !enabled;
    driveAddFilesButton.disabled = !enabled;
    aiRefreshFolders.disabled = !enabled;
    aiFolderSelect.disabled = !enabled;
    aiQuestion.disabled = !enabled;
    aiAskButton.disabled = !enabled || isAsking;
  }

  function setDriveConnected(connected, email = "") {
    driveConnected = connected;
    driveStatusDot.dataset.connected = String(connected);
    driveConnectButton.hidden = connected;
    driveDisconnectButton.hidden = !connected;
    setDriveControls(connected);
    driveStatus.textContent = connected
      ? `Connected to ${email || "your study Drive account"}.`
      : workerReady
        ? "Drive is not connected."
        : "Set up the secure backend and OAuth client to connect Drive.";
    aiStatus.textContent = connected
      ? "Choose a folder above to use its notes as context."
      : "Connect your study Drive in the Drive library to use your notes as context.";
  }

  function assertBackendReady() {
    if (!workerReady) {
      throw new Error("The secure backend is not configured. Follow the setup steps in README.md.");
    }
    if (!currentUser) {
      throw new Error("Sign in to Study Circle first.");
    }
  }

  async function requestApi(path, options = {}) {
    assertBackendReady();
    const idToken = await currentUser.getIdToken();
    const headers = new Headers(options.headers || {});
    headers.set("Authorization", `Bearer ${idToken}`);
    if (!(options.body instanceof FormData) && options.body !== undefined) {
      headers.set("Content-Type", "application/json");
    }
    const response = await fetch(`${config.apiBaseUrl.replace(/\/+$/, "")}${path}`, {
      ...options,
      headers,
    });
    const contentType = response.headers.get("content-type") || "";
    if (!response.ok) {
      const errorBody = contentType.includes("application/json")
        ? await response.json()
        : { error: await response.text() };
      const error = new Error(errorBody.error || `Request failed (${response.status}).`);
      error.status = response.status;
      throw error;
    }
    if (contentType.includes("application/json")) return response.json();
    return response;
  }

  async function refreshDriveStatus() {
    if (!currentUser || !workerReady) {
      setDriveConnected(false);
      return;
    }
    try {
      const result = await requestApi("/api/drive/status");
      setDriveConnected(Boolean(result.connected), result.email || "");
      if (result.connected) await loadDriveFiles(activeFolder.id, false);
    } catch (error) {
      setDriveConnected(false);
      driveStatus.textContent = `Drive status could not be loaded: ${error.message}`;
    }
  }

  function renderBreadcrumbs() {
    driveBreadcrumbs.replaceChildren();
    folderPath.forEach((folder, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = folder.name;
      button.setAttribute("aria-current", index === folderPath.length - 1 ? "page" : "false");
      button.addEventListener("click", () => {
        folderPath = folderPath.slice(0, index + 1);
        activeFolder = folder;
        void loadDriveFiles(folder.id, false);
      });
      driveBreadcrumbs.append(button);
      if (index < folderPath.length - 1) {
        const separator = document.createElement("span");
        separator.setAttribute("aria-hidden", "true");
        separator.textContent = "/";
        driveBreadcrumbs.append(separator);
      }
    });
  }

  function folderFullName(folder, folderMap) {
    const parts = [folder.name];
    let parents = folder.parents || [];
    let depth = 0;
    while (parents.length && depth < 8) {
      const parent = folderMap.get(parents[0]);
      if (!parent || parent.id === "root") break;
      parts.unshift(parent.name);
      parents = parent.parents || [];
      depth += 1;
    }
    return parts.join(" / ");
  }

  async function loadAllFolders() {
    const result = await requestApi("/api/drive/folders?all=true");
    allFolders = [ROOT_FOLDER, ...(result.files || [])];
    const folderMap = new Map(allFolders.map((folder) => [folder.id, folder]));
    const options = allFolders.map((folder) => {
      const option = document.createElement("option");
      option.value = folder.id;
      option.textContent = folder.id === "root" ? "My Drive" : folderFullName(folder, folderMap);
      return option;
    });
    aiFolderSelect.replaceChildren(...options);
    if (!allFolders.some((folder) => folder.id === aiFolderSelect.value)) {
      aiFolderSelect.value = activeFolder.id;
    }

    const destinationOptions = allFolders.map((folder) => {
      const option = document.createElement("option");
      option.value = folder.id;
      option.textContent = folder.id === "root" ? "My Drive" : folderFullName(folder, folderMap);
      return option;
    });
    destinationSelect.replaceChildren(...destinationOptions);
    if (allFolders.some((folder) => folder.id === activeFolder.id)) {
      destinationSelect.value = activeFolder.id;
    }
  }

  function renderDriveFiles(files) {
    driveFileList.replaceChildren();
    if (!files.length) {
      const empty = document.createElement("div");
      empty.className = "drive-empty-state";
      empty.textContent = "This folder is empty. Add a file or create a folder when you are ready.";
      driveFileList.append(empty);
      return;
    }

    for (const file of files) {
      const isFolder = file.mimeType === DRIVE_FOLDER_MIME;
      const card = document.createElement("article");
      card.className = "drive-file-card";

      const icon = document.createElement("span");
      icon.className = "drive-file-icon";
      icon.setAttribute("aria-hidden", "true");
      icon.textContent = isFolder ? "▰" : file.mimeType === "application/pdf" ? "PDF" : "▤";

      const copy = document.createElement("div");
      copy.className = "drive-file-copy";
      const name = document.createElement("span");
      name.className = "drive-file-name";
      name.textContent = file.name || "Untitled file";
      name.title = file.name || "";
      const meta = document.createElement("span");
      meta.className = "drive-file-meta";
      meta.textContent = isFolder ? "Folder" : file.mimeType || "Drive file";
      copy.append(name, meta);
      card.append(icon, copy);

      const actions = document.createElement("div");
      actions.className = "drive-file-actions";
      if (isFolder) {
        const openFolder = document.createElement("button");
        openFolder.type = "button";
        openFolder.textContent = "Open folder";
        openFolder.addEventListener("click", () => {
          activeFolder = file;
          folderPath = [...folderPath, file];
          void loadDriveFiles(file.id, false);
        });
        const useContext = document.createElement("button");
        useContext.type = "button";
        useContext.textContent = "Use for AI";
        useContext.addEventListener("click", () => {
          aiFolderSelect.value = file.id;
          openView("tutor");
        });
        actions.append(openFolder, useContext);
      } else {
        const preview = document.createElement("button");
        preview.type = "button";
        preview.textContent = "Preview";
        preview.addEventListener("click", () => void previewDriveFile(file));
        actions.append(preview);
      }
      if (file.webViewLink) {
        const openInDrive = document.createElement("a");
        openInDrive.href = file.webViewLink;
        openInDrive.target = "_blank";
        openInDrive.rel = "noreferrer";
        openInDrive.textContent = "Open in Drive";
        actions.append(openInDrive);
      }
      card.append(actions);
      driveFileList.append(card);
    }
  }

  async function loadDriveFiles(folderId, updatePath = true) {
    if (!driveConnected) return;
    driveFileList.replaceChildren();
    const loading = document.createElement("div");
    loading.className = "drive-empty-state";
    loading.textContent = "Loading Drive files…";
    driveFileList.append(loading);
    if (updatePath) {
      const folder = allFolders.find((item) => item.id === folderId) || ROOT_FOLDER;
      activeFolder = folder;
      folderPath = folder.id === "root" ? [ROOT_FOLDER] : [ROOT_FOLDER, folder];
    }
    renderBreadcrumbs();
    try {
      const result = await requestApi(`/api/drive/files?parentId=${encodeURIComponent(folderId)}`);
      renderDriveFiles(result.files || []);
    } catch (error) {
      driveFileList.replaceChildren();
      if (error.status === 401) setDriveConnected(false);
      const failure = document.createElement("div");
      failure.className = "drive-empty-state";
      failure.textContent = `Could not load this folder: ${error.message}`;
      driveFileList.append(failure);
    }
  }

  async function previewDriveFile(file) {
    previewTitle.textContent = file.name || "File preview";
    previewOpenLink.href = file.webViewLink || "#";
    previewOpenLink.hidden = !file.webViewLink;
    previewContent.replaceChildren();
    const loading = document.createElement("div");
    loading.className = "drive-empty-state";
    loading.textContent = "Opening preview…";
    previewContent.append(loading);
    previewDialog.showModal();
    try {
      const response = await requestApi(`/api/drive/preview?id=${encodeURIComponent(file.id)}`);
      const blob = await response.blob();
      if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
      previewObjectUrl = URL.createObjectURL(blob);
      previewContent.replaceChildren();
      if (blob.type.startsWith("image/")) {
        const image = document.createElement("img");
        image.src = previewObjectUrl;
        image.alt = file.name || "Drive image";
        previewContent.append(image);
      } else if (blob.type.startsWith("text/")) {
        const text = document.createElement("pre");
        text.textContent = await blob.text();
        previewContent.append(text);
      } else {
        const frame = document.createElement("iframe");
        frame.title = `${file.name || "Drive file"} preview`;
        frame.src = previewObjectUrl;
        previewContent.append(frame);
      }
    } catch (error) {
      previewContent.replaceChildren();
      const failure = document.createElement("div");
      failure.className = "drive-empty-state";
      failure.textContent = `Preview unavailable: ${error.message}. Use “Open in Drive” to view the original.`;
      previewContent.append(failure);
    }
  }

  async function connectDrive() {
    assertBackendReady();
    if (!window.google?.accounts?.oauth2) {
      throw new Error("Google sign-in is still loading. Try again in a moment.");
    }
    driveConnectButton.disabled = true;
    try {
      const code = await new Promise((resolve, reject) => {
        const client = window.google.accounts.oauth2.initCodeClient({
          client_id: config.googleClientId,
          scope: `openid email ${DRIVE_READ_SCOPE} ${DRIVE_WRITE_SCOPE}`,
          ux_mode: "popup",
          access_type: "offline",
          prompt: "consent select_account",
          callback: (response) => {
            if (response.error) reject(new Error(response.error_description || response.error));
            else if (!response.code) reject(new Error("Google did not return an authorization code."));
            else resolve(response.code);
          },
          error_callback: (error) => reject(new Error(error.message || "Google authorization popup failed.")),
        });
        client.requestCode();
      });
      const result = await requestApi("/api/drive/oauth/exchange", {
        method: "POST",
        body: JSON.stringify({ code }),
      });
      setDriveConnected(true, result.email);
      activeFolder = ROOT_FOLDER;
      folderPath = [ROOT_FOLDER];
      await Promise.all([loadAllFolders(), loadDriveFiles("root", false)]);
      showNotice(`Connected to ${result.email || "your study Drive account"}.`, "success");
    } finally {
      driveConnectButton.disabled = !workerReady;
    }
  }

  async function disconnectDrive() {
    if (!window.confirm("Disconnect this Google Drive account? Stored access will be removed; files in Drive will not be deleted.")) return;
    const result = await requestApi("/api/drive/disconnect", { method: "POST", body: "{}" });
    setDriveConnected(false);
    allFolders = [ROOT_FOLDER];
    driveFileList.replaceChildren();
    const empty = document.createElement("div");
    empty.className = "drive-empty-state";
    empty.textContent = "Connect your study Drive to browse your notes.";
    driveFileList.append(empty);
    showNotice(
      result.warning
        ? `Google Drive was disconnected. Your Drive files were not changed.${result.warning}`
        : "Google Drive was disconnected. Your Drive files were not changed.",
      result.warning ? "error" : "success",
    );
  }

  async function createFolder() {
    const name = window.prompt("New folder name");
    if (!name?.trim()) return;
    const result = await requestApi("/api/drive/folders", {
      method: "POST",
      body: JSON.stringify({ name: name.trim(), parentId: activeFolder.id, shareWithLink: true }),
    });
    await Promise.all([loadAllFolders(), loadDriveFiles(activeFolder.id, false)]);
    showNotice(
      `Created folder “${result.name}”.${result.shareWarning ? " Link sharing could not be enabled; review it in Drive." : ""}`,
      result.shareWarning ? "error" : "success",
    );
  }

  async function createStudyFolders() {
    const subjectsByExam = {
      Boards: ["Physics", "Chemistry", "Mathematics", "Computer Science"],
      "JEE Main": ["Physics", "Chemistry", "Mathematics"],
      "JEE Advanced": ["Physics", "Chemistry", "Mathematics"],
    };
    const createOrFindFolder = async (name, parentId) => requestApi("/api/drive/folders", {
      method: "POST",
      body: JSON.stringify({ name, parentId, shareWithLink: true }),
    });

    driveOrganizeButton.disabled = true;
    driveStatus.textContent = "Creating the exam and subject folders in your study Drive…";
    try {
      const root = await createOrFindFolder("Study Circle", "root");
      for (const [exam, subjects] of Object.entries(subjectsByExam)) {
        const examFolder = await createOrFindFolder(exam, root.id);
        for (const subject of subjects) {
          await createOrFindFolder(subject, examFolder.id);
        }
      }
      activeFolder = root;
      folderPath = [ROOT_FOLDER, root];
      await Promise.all([loadAllFolders(), loadDriveFiles(root.id, false)]);
      driveStatus.textContent = "Study Circle exam and subject folders are ready in your Drive.";
      showNotice("Created or reused the Study Circle exam/subject folders. They are shared by link.", "success");
    } finally {
      driveOrganizeButton.disabled = !driveConnected;
    }
  }

  function askForDestination(action) {
    stagedFiles = action.files || [];
    stagedGeneratedFile = action.generatedFile || null;
    destinationName.textContent = action.description;
    destinationConfirm.textContent = action.confirmLabel || "Add to Drive";
    destinationConfirm.disabled = false;
    if (allFolders.some((folder) => folder.id === activeFolder.id)) {
      destinationSelect.value = activeFolder.id;
    }
    destinationDialog.showModal();
  }

  async function uploadFile(file, folderId) {
    if (file.size > MAX_UPLOAD_BYTES) {
      throw new Error(`${file.name} exceeds the 15 MB upload limit.`);
    }
    const formData = new FormData();
    formData.set("file", file, file.name);
    formData.set("parentId", folderId);
    formData.set("shareWithLink", String(driveLinkSharing.checked));
    return requestApi("/api/drive/upload", { method: "POST", body: formData });
  }

  async function makePdfBlob(text, title) {
    const { jsPDF } = await import("https://cdn.jsdelivr.net/npm/jspdf@3.0.1/+esm");
    const pdf = new jsPDF({ unit: "pt", format: "a4" });
    const margin = 48;
    const pageWidth = pdf.internal.pageSize.getWidth();
    const pageHeight = pdf.internal.pageSize.getHeight();
    const lines = pdf.splitTextToSize(text, pageWidth - margin * 2);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(18);
    pdf.text(title, margin, margin);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(11);
    let y = margin + 28;
    for (const line of lines) {
      if (y > pageHeight - margin) {
        pdf.addPage();
        y = margin;
      }
      pdf.text(line, margin, y);
      y += 16;
    }
    return pdf.output("blob");
  }

  async function handleDestinationSubmit(event) {
    event.preventDefault();
    if (!destinationForm.reportValidity()) return;
    const parentId = destinationSelect.value;
    destinationConfirm.disabled = true;
    try {
      if (stagedFiles.length) {
        const selectedFiles = [...stagedFiles];
        const oversizedFiles = selectedFiles.filter((file) => file.size > MAX_UPLOAD_BYTES);
        if (oversizedFiles.length) {
          throw new Error(`${oversizedFiles.map((file) => file.name).join(", ")} exceed the 15 MB upload limit.`);
        }
        const results = [];
        for (let index = 0; index < selectedFiles.length; index += 1) {
          try {
            results.push(await uploadFile(selectedFiles[index], parentId));
          } catch (error) {
            stagedFiles = selectedFiles.slice(index);
            throw new Error(
              `${index} of ${selectedFiles.length} files were added. The remaining files are still selected. ${error.message}`,
            );
          }
        }
        const shareWarning = results.some((result) => result.shareWarning);
        showNotice(
          `${stagedFiles.length} file${stagedFiles.length === 1 ? "" : "s"} added to Drive.${shareWarning ? " One or more could not be made link-accessible; review them in Drive." : ""}`,
          shareWarning ? "error" : "success",
        );
      } else if (stagedGeneratedFile) {
        const { text, title, asPdf } = stagedGeneratedFile;
        const blob = asPdf ? await makePdfBlob(text, title) : new Blob([text], { type: "text/markdown;charset=utf-8" });
        const safeName = title.replace(/[<>:"/\\|?*\x00-\x1f]/g, "-").slice(0, 100) || "Study note";
        const extension = asPdf ? "pdf" : "md";
        const file = new File([blob], `${safeName}.${extension}`, { type: blob.type });
        const result = await uploadFile(file, parentId);
        showNotice(
          `${asPdf ? "PDF" : "Note"} added to Drive.${result.shareWarning ? " Link sharing could not be enabled; review it in Drive." : ""}`,
          result.shareWarning ? "error" : "success",
        );
      }
      destinationDialog.close();
      stagedFiles = [];
      stagedGeneratedFile = null;
      await Promise.all([loadAllFolders(), loadDriveFiles(activeFolder.id, false)]);
    } catch (error) {
      showNotice(`Could not add to Drive: ${error.message}`, "error");
    } finally {
      destinationConfirm.disabled = false;
    }
  }

  function appendAIMessage(role, content, sourceFiles = []) {
    const message = document.createElement("article");
    message.className = `ai-message${role === "user" ? " is-user" : ""}`;
    const label = document.createElement("span");
    label.className = "ai-message-label";
    label.textContent = role === "user" ? "You" : "Gemini";
    const body = document.createElement("div");
    body.textContent = content;
    message.append(label, body);

    if (role === "assistant") {
      const actions = document.createElement("div");
      actions.className = "ai-message-actions";
      const saveNote = document.createElement("button");
      saveNote.type = "button";
      saveNote.textContent = "Add note to Drive";
      saveNote.addEventListener("click", () => askForDestination({
        generatedFile: { text: content, title: "Study explanation", asPdf: false },
        description: "Save this explanation as a Markdown note. Nothing is uploaded until you confirm.",
      }));
      const savePdf = document.createElement("button");
      savePdf.type = "button";
      savePdf.textContent = "Add PDF to Drive";
      savePdf.addEventListener("click", () => askForDestination({
        generatedFile: { text: content, title: "Study explanation", asPdf: true },
        description: "Create a PDF from this explanation and choose where to save it.",
      }));
      actions.append(saveNote, savePdf);
      message.append(actions);
    }

    if (sourceFiles.length) {
      const sources = document.createElement("div");
      sources.className = "ai-sources";
      for (const file of sourceFiles) {
        const link = document.createElement("a");
        link.className = "ai-source-link";
        link.textContent = file.name || "Source file";
        link.href = file.webViewLink || "#";
        link.target = "_blank";
        link.rel = "noreferrer";
        sources.append(link);
      }
      message.append(sources);
    }
    aiMessages.append(message);
    aiMessages.scrollTop = aiMessages.scrollHeight;
  }

  function renderAIHistory(records) {
    const validRecords = records
      .filter((item) => ["user", "assistant"].includes(item.role) && typeof item.content === "string")
      .slice(-20);
    aiHistory = validRecords
      .map((item) => ({ role: item.role, content: item.content }));
    aiMessages.replaceChildren();
    if (!aiHistory.length) {
      const welcome = document.createElement("div");
      welcome.className = "ai-welcome";
      const sparkle = document.createElement("span");
      sparkle.className = "ai-sparkle";
      sparkle.setAttribute("aria-hidden", "true");
      sparkle.textContent = "✦";
      const heading = document.createElement("h2");
      heading.textContent = "What are you working on?";
      const copy = document.createElement("p");
      copy.textContent = "Choose a Drive folder above, then ask for explanations, summaries, or practice questions.";
      welcome.append(sparkle, heading, copy);
      aiMessages.append(welcome);
      return;
    }
    for (const record of validRecords) {
      appendAIMessage(record.role, record.content, record.sourceFiles || []);
    }
  }

  async function saveAIMessage(role, content, sourceFiles = []) {
    const firebase = getFirebase();
    if (!firebase || !currentUser) throw new Error("Your private chat is unavailable until you sign in.");
    await firebase.addDoc(
      firebase.collection(firebase.db, "users", currentUser.uid, "aiChats"),
      {
        role,
        content,
        sourceFiles: sourceFiles.map((file) => ({
          id: String(file.id || ""),
          name: String(file.name || ""),
          webViewLink: String(file.webViewLink || ""),
        })).slice(0, MAX_CONTEXT_FILES),
        createdAt: firebase.serverTimestamp(),
      },
    );
  }

  async function loadAIHistory() {
    const firebase = getFirebase();
    if (!firebase || !currentUser) return;
    const chatQuery = firebase.query(
      firebase.collection(firebase.db, "users", currentUser.uid, "aiChats"),
      firebase.orderBy("createdAt", "desc"),
      firebase.limit(80),
    );
    const snapshot = await firebase.getDocs(chatQuery);
    const records = snapshot.docs.map((item) => item.data()).reverse();
    renderAIHistory(records.filter((item) =>
      ["user", "assistant"].includes(item.role) && typeof item.content === "string"));
  }

  async function askGemini(question) {
    if (!driveConnected) throw new Error("Connect your study Drive before asking about your notes.");
    const folderId = aiFolderSelect.value;
    if (!folderId) throw new Error("Choose a Drive folder to use as context.");
    const request = await requestApi("/api/ai/answer", {
      method: "POST",
      body: JSON.stringify({ question, folderId, history: aiHistory.slice(0, -1).slice(-10) }),
    });
    if (typeof request.answer !== "string" || !request.answer.trim()) {
      throw new Error("Gemini returned an empty answer.");
    }
    return request;
  }

  async function handleAIQuestion(event) {
    event.preventDefault();
    const question = aiQuestion.value.trim();
    if (!question || isAsking) return;
    isAsking = true;
    aiQuestion.value = "";
    aiAskButton.disabled = true;
    aiStatus.textContent = "Checking your selected Drive folder and asking Gemini…";
    appendAIMessage("user", question);
    try {
      await saveAIMessage("user", question);
      aiHistory.push({ role: "user", content: question });
      const response = await askGemini(question);
      const sources = Array.isArray(response.sources) ? response.sources : [];
      appendAIMessage("assistant", response.answer, sources);
      await saveAIMessage("assistant", response.answer, sources);
      aiHistory.push({ role: "assistant", content: response.answer });
      aiStatus.textContent = sources.length
        ? `Answer grounded in ${sources.length} file${sources.length === 1 ? "" : "s"} from your selected folder.`
        : "Answer returned without readable files from that folder.";
    } catch (error) {
      const message = `I couldn't answer this right now: ${error.message}`;
      appendAIMessage("assistant", message);
      try {
        await saveAIMessage("assistant", message);
        aiHistory.push({ role: "assistant", content: message });
      } catch (historyError) {
        showNotice(`The error could not be saved to private chat history: ${historyError.message}`, "error");
      }
      aiStatus.textContent = error.message;
    } finally {
      isAsking = false;
      aiAskButton.disabled = !driveConnected;
      aiQuestion.focus();
    }
  }

  function openView(name) {
    if (!currentUser) return;
    if (name === "library") {
      void refreshDriveStatus();
      if (driveConnected) void loadDriveFiles(activeFolder.id, false);
    } else if (name === "tutor") {
      if (driveConnected) void loadAllFolders().catch((error) => {
        aiStatus.textContent = `Could not load Drive folders: ${error.message}`;
      });
    }
  }

  async function onAuthChange(user) {
    const previousUid = currentUser?.uid || "";
    const nextUid = user?.uid || "";
    currentUser = user;
    if (previousUid !== nextUid) {
      activeFolder = ROOT_FOLDER;
      folderPath = [ROOT_FOLDER];
      allFolders = [ROOT_FOLDER];
      stagedFiles = [];
      stagedGeneratedFile = null;
      if (destinationDialog.open) destinationDialog.close();
      if (previewDialog.open) previewDialog.close();
      aiMessages.replaceChildren();
    }
    if (!user) {
      setDriveConnected(false);
      aiHistory = [];
      aiMessages.replaceChildren();
      const empty = document.createElement("div");
      empty.className = "ai-welcome";
      empty.textContent = "Sign in to view your private AI chat.";
      aiMessages.append(empty);
      driveStatus.textContent = "Sign in to connect your study Drive.";
      return;
    }
    setDriveConnected(false);
    try {
      await Promise.all([loadAIHistory(), refreshDriveStatus()]);
    } catch (error) {
      aiStatus.textContent = `Study tools could not load: ${error.message}`;
      showNotice(`Study tools could not load: ${error.message}`, "error");
    }
  }

  driveConnectButton.addEventListener("click", async () => {
    driveConnectButton.disabled = true;
    try {
      await connectDrive();
    } catch (error) {
      showNotice(`Could not connect Google Drive: ${error.message}`, "error");
    } finally {
      driveConnectButton.disabled = !workerReady;
    }
  });
  driveDisconnectButton.addEventListener("click", async () => {
    try {
      await disconnectDrive();
    } catch (error) {
      showNotice(`Could not disconnect Google Drive: ${error.message}`, "error");
    }
  });
  driveRefreshButton.addEventListener("click", () => void loadDriveFiles(activeFolder.id, false));
  driveOrganizeButton.addEventListener("click", () => void createStudyFolders().catch((error) => {
    showNotice(`Could not create exam folders: ${error.message}`, "error");
  }));
  aiRefreshFolders.addEventListener("click", () => void loadAllFolders().catch((error) => {
    aiStatus.textContent = `Could not refresh folders: ${error.message}`;
  }));
  driveCreateFolderButton.addEventListener("click", () => void createFolder().catch((error) => {
    showNotice(`Could not create folder: ${error.message}`, "error");
  }));
  driveAddFilesButton.addEventListener("click", () => driveFileInput.click());
  driveFileInput.addEventListener("change", () => {
    const files = Array.from(driveFileInput.files || []);
    driveFileInput.value = "";
    if (!files.length) return;
    askForDestination({
      files,
      description: `${files.length} selected file${files.length === 1 ? "" : "s"}. Choose a destination; nothing uploads until you confirm.`,
    });
  });
  destinationForm.addEventListener("submit", (event) => void handleDestinationSubmit(event));
  aiForm.addEventListener("submit", (event) => void handleAIQuestion(event));
  aiFolderSelect.addEventListener("change", () => {
    const folder = allFolders.find((item) => item.id === aiFolderSelect.value);
    aiStatus.textContent = folder
      ? `Selected context: ${folder.id === "root" ? "My Drive" : folderFullName(folder, new Map(allFolders.map((item) => [item.id, item])))}.`
      : "Choose a Drive folder to use as context.";
  });
  for (const button of document.querySelectorAll("[data-close-dialog]")) {
    button.addEventListener("click", () => button.closest("dialog")?.close());
  }
  destinationDialog.addEventListener("close", () => {
    stagedFiles = [];
    stagedGeneratedFile = null;
  });
  previewDialog.addEventListener("close", () => {
    if (previewObjectUrl) {
      URL.revokeObjectURL(previewObjectUrl);
      previewObjectUrl = null;
    }
  });

  setDriveConnected(false);
  if (!workerReady) {
    driveConnectButton.disabled = true;
    aiStatus.textContent = "Configure the secure backend URL and Google OAuth client ID to enable Drive and Gemini.";
  }

  return { onAuthChange, openView };
}
