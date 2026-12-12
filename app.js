const MEMBER_COUNT = 12;
const STORAGE_KEY = "eqs-squad4-members-v1";
const DATABASE_NAME = "eqs-squad4-work";
const DATABASE_VERSION = 1;
const ACCEPTED_TYPES = ["image/", "application/pdf", "application/vnd.ms-powerpoint", "application/vnd.openxmlformats-officedocument.presentationml.presentation", "application/vnd.oasis.opendocument.presentation", "text/html"];
const MAX_FILE_SIZE = 25 * 1024 * 1024;
const MAX_EXPORTED_FILE_BYTES = 30 * 1024 * 1024;

const grid = document.querySelector("#member-grid");
const searchInput = document.querySelector("#member-search");
const emptyState = document.querySelector("#empty-state");
const editDialog = document.querySelector("#edit-dialog");
const editForm = document.querySelector("#edit-form");
const fileInput = document.querySelector("#edit-file");
const currentFile = document.querySelector("#current-file");
const formError = document.querySelector("#form-error");
let activeFilter = "all";
const embeddedData = readEmbeddedData();
const storedData = readStoredData();
const siteRevision = embeddedData?.revision || "starter";
const importEmbeddedData = Boolean(embeddedData && storedData?.baseRevision !== siteRevision);
let members = loadMembers(importEmbeddedData ? embeddedData.members : undefined);
let objectUrl;
let zoomLevel = 1;

function readEmbeddedData() {
  try {
    const raw = document.querySelector("#embedded-data")?.textContent;
    return raw ? JSON.parse(raw) : null;
  } catch (error) {
    console.error("Could not read the shared website data.", error);
    return null;
  }
}

function readStoredData() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY));
  } catch (error) {
    console.error("Could not load saved member profiles.", error);
    return null;
  }
}

function initialMembers() {
  return Array.from({ length: MEMBER_COUNT }, (_, index) => {
    const number = String(index + 1).padStart(2, "0");
    return { id: `member-${number}`, number, name: `Reporter ${number}`, description: "Member profile and infographic details coming soon.", hasWork: false, fileName: "" };
  });
}

function loadMembers(embeddedMembers) {
  try {
    const saved = embeddedMembers ?? readStoredData();
    const records = Array.isArray(saved) ? saved : saved?.members;
    if (!Array.isArray(records)) return initialMembers();
    return initialMembers().map((member) => {
      const savedMember = records.find((item) => item?.id === member.id);
      return savedMember ? { ...member, name: safeText(savedMember.name, member.name), description: safeText(savedMember.description, member.description), hasWork: Boolean(savedMember.hasWork), fileName: safeText(savedMember.fileName, "") } : member;
    });
  } catch (error) {
    console.error("Could not load saved member profiles.", error);
    return initialMembers();
  }
}

function safeText(value, fallback) {
  return typeof value === "string" ? value : fallback;
}

function saveMembers() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ baseRevision: siteRevision, members }));
}

function renderMembers() {
  const query = searchInput.value.trim().toLocaleLowerCase();
  const visible = members.filter((member) => {
    const matchesFilter = activeFilter === "all" || (activeFilter === "uploaded" ? member.hasWork : !member.hasWork);
    return matchesFilter && member.name.toLocaleLowerCase().includes(query);
  });
  grid.innerHTML = visible.map((member) => `
    <article class="member-card">
      <div class="card-top">
        <div class="avatar" aria-hidden="true">${escapeHtml(member.number)}</div>
        <span class="member-number">MEMBER · ${escapeHtml(member.number)}</span>
      </div>
      <h3>${escapeHtml(member.name)}</h3>
      <p class="card-description">${escapeHtml(member.description)}</p>
      <div class="card-bottom">
        <span class="status ${member.hasWork ? "uploaded" : ""}">${member.hasWork ? "Work Uploaded" : "Coming Soon"}</span>
        <div class="card-actions">
          <button class="card-button" type="button" data-edit="${member.id}" aria-label="Edit ${escapeHtml(member.name)}">Edit</button>
          <a class="card-button view-button" href="#${member.id}" aria-label="View ${escapeHtml(member.name)}'s work">View work ↗</a>
        </div>
      </div>
    </article>
  `).join("");
  emptyState.hidden = visible.length > 0;
  document.querySelector("#count-all").textContent = members.length;
  document.querySelector("#count-uploaded").textContent = members.filter((member) => member.hasWork).length;
  document.querySelector("#count-soon").textContent = members.filter((member) => !member.hasWork).length;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

function openEditor(memberId) {
  const member = members.find((item) => item.id === memberId);
  if (!member) return;
  document.querySelector("#edit-member-id").value = member.id;
  document.querySelector("#edit-name").value = member.name;
  document.querySelector("#edit-description").value = member.description === "Member profile and infographic details coming soon." ? "" : member.description;
  fileInput.value = "";
  formError.hidden = true;
  currentFile.hidden = !member.hasWork;
  currentFile.textContent = member.hasWork ? `Current file: ${member.fileName || "Uploaded work"} · Upload a new file to replace it.` : "";
  document.querySelector("#dialog-title").textContent = `Edit ${member.name}`;
  editDialog.showModal();
  document.body.classList.add("dialog-open");
  document.querySelector("#edit-name").focus();
}

function closeEditor() {
  editDialog.close();
  document.body.classList.remove("dialog-open");
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains("files")) request.result.createObjectStore("files");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Unable to open local file storage."));
  });
}

async function storeFile(memberId, file) {
  const database = await openDatabase();
  try {
    await new Promise((resolve, reject) => {
      const transaction = database.transaction("files", "readwrite");
      transaction.objectStore("files").put(file, memberId);
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error || new Error("Unable to save the uploaded file."));
      transaction.onabort = () => reject(transaction.error || new Error("File storage was interrupted."));
    });
  } finally {
    database.close();
  }
}

async function getFile(memberId) {
  const database = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const request = database.transaction("files", "readonly").objectStore("files").get(memberId);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error || new Error("Unable to read the uploaded file."));
    });
  } finally {
    database.close();
  }
}

async function showMember(memberId) {
  const member = members.find((item) => item.id === memberId);
  if (!member) {
    location.hash = "exhibition";
    return;
  }
  document.querySelector("#home-view").hidden = true;
  document.querySelector("#member-view").hidden = false;
  document.querySelector("#detail-number").textContent = member.number;
  document.querySelector("#detail-name").textContent = member.name;
  document.querySelector("#detail-description").textContent = member.description;
  document.querySelector("#detail-edit").dataset.edit = member.id;
  const stage = document.querySelector("#work-stage");
  stage.replaceChildren();
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  objectUrl = undefined;

  if (!member.hasWork) {
    stage.innerHTML = `<div class="stage-placeholder"><div class="stage-icon" aria-hidden="true">＋</div><h2>Work coming soon</h2><p>This space is ready for ${escapeHtml(member.name)}’s infographic or presentation. Use the edit button to add an introduction and upload a file.</p></div>`;
  } else {
    const file = await getFile(member.id);
    if (!file) {
      stage.innerHTML = `<div class="stage-placeholder"><div class="stage-icon" aria-hidden="true">!</div><h2>File unavailable</h2><p>The saved profile references a file that is no longer available in this browser. Edit this member to upload it again.</p></div>`;
    } else {
      objectUrl = URL.createObjectURL(file);
      if (file.type.startsWith("image/")) {
        const image = document.createElement("img");
        image.className = "work-image";
        image.src = objectUrl;
        image.alt = `${member.name}’s uploaded work`;
        stage.append(image);
      } else if (file.type === "application/pdf") {
        const frame = document.createElement("iframe");
        frame.className = "work-frame";
        frame.title = `${member.name}’s uploaded PDF`;
        frame.src = objectUrl;
        stage.append(frame);
      } else if (isHtmlFile(file)) {
        const htmlBlob = await createSandboxedHtmlBlob(file);
        URL.revokeObjectURL(objectUrl);
        objectUrl = URL.createObjectURL(htmlBlob);
        const frame = document.createElement("iframe");
        frame.className = "work-frame html-work-frame";
        frame.title = `${member.name}’s interactive HTML infographic`;
        frame.setAttribute("sandbox", "allow-scripts");
        frame.setAttribute("referrerpolicy", "no-referrer");
        frame.src = objectUrl;
        stage.append(frame);
      } else {
        const content = document.createElement("div");
        content.className = "stage-placeholder";
        content.innerHTML = `<div class="stage-icon" aria-hidden="true">↗</div><h2>Presentation file ready</h2><p>${escapeHtml(member.fileName)}</p>`;
        const download = document.createElement("a");
        download.className = "file-download";
        download.href = objectUrl;
        download.download = member.fileName;
        download.textContent = "Open or download file";
        content.append(download);
        stage.append(content);
      }
    }
  }
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function showHome() {
  document.querySelector("#member-view").hidden = true;
  document.querySelector("#home-view").hidden = false;
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  objectUrl = undefined;
  if (location.hash === "" || location.hash === "#home" || location.hash === "#exhibition" || location.hash === "#members" || location.hash === "#about") {
    const target = location.hash === "#members" ? "#exhibition" : location.hash;
    if (target && target !== "#home") document.querySelector(target)?.scrollIntoView({ behavior: "smooth" });
    else window.scrollTo({ top: 0, behavior: "smooth" });
  }
}

function route() {
  const memberId = location.hash.slice(1);
  if (/^member-\d{2}$/.test(memberId)) {
    showMember(memberId).catch((error) => {
      console.error("Could not open this member's work.", error);
      document.querySelector("#work-stage").innerHTML = `<div class="stage-placeholder"><h2>Unable to load this work</h2><p>Please try again. If the problem continues, edit the member and upload the file again.</p></div>`;
    });
  } else {
    showHome();
  }
}

grid.addEventListener("click", (event) => {
  const button = event.target.closest("[data-edit]");
  if (button) openEditor(button.dataset.edit);
});
document.querySelector("#detail-edit").addEventListener("click", (event) => openEditor(event.currentTarget.dataset.edit));
searchInput.addEventListener("input", renderMembers);
document.querySelector(".filter-group").addEventListener("click", (event) => {
  const button = event.target.closest("[data-filter]");
  if (!button) return;
  activeFilter = button.dataset.filter;
  document.querySelectorAll(".filter-button").forEach((item) => item.classList.toggle("is-active", item === button));
  renderMembers();
});
editForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const memberId = document.querySelector("#edit-member-id").value;
  const member = members.find((item) => item.id === memberId);
  if (!member) return;
  const file = fileInput.files[0];
  if (file && !ACCEPTED_TYPES.some((type) => type.endsWith("/") ? file.type.startsWith(type) : file.type === type)) {
    if (!isHtmlFile(file)) {
      formError.textContent = "Choose an image, PDF, PowerPoint, or HTML infographic.";
      formError.hidden = false;
      return;
    }
  }
  if (file && isHtmlFile(file) && file.size > 2 * 1024 * 1024) {
    formError.textContent = "HTML infographic files must be 2 MB or smaller.";
    formError.hidden = false;
    return;
  }
  if (file && file.size > MAX_FILE_SIZE) {
    formError.textContent = "Files must be 25 MB or smaller.";
    formError.hidden = false;
    return;
  }
  const saveButton = document.querySelector("#save-edit");
  saveButton.disabled = true;
  saveButton.textContent = "Saving...";
  formError.hidden = true;
  try {
    if (file) await storeFile(memberId, file);
    member.name = document.querySelector("#edit-name").value.trim();
    member.description = document.querySelector("#edit-description").value.trim() || "Member profile and infographic details coming soon.";
    if (file) {
      member.hasWork = true;
      member.fileName = file.name;
    }
    saveMembers();
    renderMembers();
    closeEditor();
    if (location.hash === `#${memberId}`) route();
  } catch (error) {
    console.error("Could not save this member profile.", error);
    formError.textContent = "Could not save changes in this browser. Check available storage and try again.";
    formError.hidden = false;
  } finally {
    saveButton.disabled = false;
    saveButton.innerHTML = 'Save changes <span aria-hidden="true">↗</span>';
  }
});
document.querySelector("#close-dialog").addEventListener("click", closeEditor);
document.querySelector("#cancel-edit").addEventListener("click", closeEditor);
editDialog.addEventListener("close", () => document.body.classList.remove("dialog-open"));
fileInput.addEventListener("change", () => {
  const file = fileInput.files[0];
  if (file) {
    currentFile.hidden = false;
    currentFile.textContent = `Selected file: ${file.name} · ${(file.size / (1024 * 1024)).toFixed(1)} MB`;
  }
});
function isHtmlFile(file) {
  return file.type === "text/html" || /\.(html?|xhtml)$/i.test(file.name);
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
  }
  return btoa(binary);
}

function base64ToBlob(encoded, type) {
  const binary = atob(encoded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return new Blob([bytes], { type });
}

async function downloadUpdatedWebsite() {
  const button = document.querySelector("#export-site");
  const status = document.querySelector("#export-status");
  button.disabled = true;
  button.textContent = "Preparing file...";
  status.textContent = "Gathering member details and uploads.";
  try {
    const files = [];
    let totalBytes = 0;
    for (const member of members.filter((item) => item.hasWork)) {
      const file = await getFile(member.id);
      if (!file) throw new Error(`The uploaded file for ${member.name} is missing from this browser.`);
      totalBytes += file.size;
      if (totalBytes > MAX_EXPORTED_FILE_BYTES) {
        throw new Error("The combined uploads exceed the 30 MB offline export limit. Reduce file sizes or use shared online storage.");
      }
      files.push({
        memberId: member.id,
        name: member.fileName,
        type: file.type,
        data: arrayBufferToBase64(await file.arrayBuffer())
      });
    }

    const payload = JSON.stringify({ revision: String(Date.now()), members, files }).replace(/</g, "\\u003c");
    const html = document.documentElement.outerHTML.replace(
      /<script id="embedded-data" type="application\/json">[\s\S]*?<\/script>/,
      `<script id="embedded-data" type="application/json">${payload}<\/script>`
    );
    if (html === document.documentElement.outerHTML) throw new Error("Could not prepare the updated website file.");
    const downloadUrl = URL.createObjectURL(new Blob([`<!doctype html>\n${html}`], { type: "text/html;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = downloadUrl;
    link.download = "EQS-Squad-4-Reporters-updated.html";
    link.click();
    setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
    status.textContent = "Downloaded. Send this updated HTML file to the site owner to replace the shared copy.";
  } catch (error) {
    console.error("Could not export the updated website.", error);
    status.textContent = error.message || "Could not export the website. Try again.";
  } finally {
    button.disabled = false;
    button.textContent = "Download updated website";
  }
}

async function initializeEmbeddedData() {
  if (!importEmbeddedData) return;
  try {
    for (const file of embeddedData.files || []) {
      await storeFile(file.memberId, base64ToBlob(file.data, file.type));
    }
    saveMembers();
  } catch (error) {
    console.error("Could not import the work embedded in this website.", error);
    document.querySelector("#export-status").textContent = "Some shared work could not be loaded in this browser.";
  }
}

async function createSandboxedHtmlBlob(file) {
  const csp = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\' \'unsafe-eval\' blob: data:; style-src \'unsafe-inline\' data:; img-src data: blob:; font-src data: blob:; media-src data: blob:; connect-src \'none\'; object-src \'none\'; frame-src \'none\'; form-action \'none\'; base-uri \'none\'">';
  let html = await file.text();
  if (/<head\b[^>]*>/i.test(html)) {
    html = html.replace(/(<head\b[^>]*>)/i, `$1${csp}`);
  } else if (/<html\b[^>]*>/i.test(html)) {
    html = html.replace(/(<html\b[^>]*>)/i, `$1<head>${csp}</head>`);
  } else {
    html = `<!doctype html><html><head>${csp}</head><body>${html}</body></html>`;
  }
  return new Blob([html], { type: "text/html" });
}

const zoomDialog = document.querySelector("#zoom-dialog");
const zoomImage = document.querySelector("#zoom-image");
const zoomViewport = document.querySelector("#zoom-viewport");
const zoomResetButton = document.querySelector("#zoom-reset");

function setZoom(nextZoom) {
  zoomLevel = Math.min(5, Math.max(0.5, nextZoom));
  zoomImage.style.transform = `scale(${zoomLevel})`;
  zoomResetButton.textContent = `${Math.round(zoomLevel * 100)}%`;
}

function openImageViewer(image) {
  zoomImage.src = image.src;
  zoomImage.alt = image.alt;
  setZoom(1);
  zoomDialog.showModal();
  zoomViewport.focus();
}

document.querySelector("#work-stage").addEventListener("click", (event) => {
  const image = event.target.closest(".work-image");
  if (image) openImageViewer(image);
});
document.querySelector("#zoom-in").addEventListener("click", () => setZoom(zoomLevel + 0.25));
document.querySelector("#zoom-out").addEventListener("click", () => setZoom(zoomLevel - 0.25));
zoomResetButton.addEventListener("click", () => setZoom(1));
document.querySelector("#zoom-close").addEventListener("click", () => zoomDialog.close());
zoomViewport.addEventListener("wheel", (event) => {
  event.preventDefault();
  setZoom(zoomLevel + (event.deltaY < 0 ? 0.15 : -0.15));
}, { passive: false });
zoomDialog.addEventListener("close", () => {
  zoomImage.removeAttribute("src");
});
document.addEventListener("keydown", (event) => {
  if (!zoomDialog.open) return;
  if (event.key === "+" || event.key === "=") setZoom(zoomLevel + 0.25);
  if (event.key === "-") setZoom(zoomLevel - 0.25);
});
document.querySelector(".menu-toggle").addEventListener("click", (event) => {
  const button = event.currentTarget;
  const open = button.getAttribute("aria-expanded") !== "true";
  button.setAttribute("aria-expanded", String(open));
  button.setAttribute("aria-label", open ? "Close navigation" : "Open navigation");
  document.querySelector(".main-nav").classList.toggle("is-open", open);
});
document.querySelector(".main-nav").addEventListener("click", (event) => {
  if (event.target.closest("a")) {
    document.querySelector(".main-nav").classList.remove("is-open");
    document.querySelector(".menu-toggle").setAttribute("aria-expanded", "false");
  }
});
document.addEventListener("keydown", (event) => {
  if (event.key === "/" && !["INPUT", "TEXTAREA"].includes(document.activeElement.tagName)) {
    event.preventDefault();
    searchInput.focus();
    document.querySelector("#exhibition").scrollIntoView({ behavior: "smooth" });
  }
});
document.querySelector("#export-site").addEventListener("click", downloadUpdatedWebsite);
window.addEventListener("hashchange", route);
document.querySelector("#year").textContent = new Date().getFullYear();
initializeEmbeddedData().finally(() => {
  renderMembers();
  route();
});
