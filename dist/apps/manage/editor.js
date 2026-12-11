import { editFormFields, readReviewDraft, readReviewEdit } from "./handoff.js";
import { recordsFor } from "./records.js";

const form = document.getElementById("app-editor");
const picker = document.getElementById("drafts");
const output = document.getElementById("records");
const status = document.getElementById("editor-status");
const note = document.getElementById("record-note");
const storageKey = "agentapps-listing-drafts";
let drafts = [];
try {
  drafts = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
} catch {
  status.textContent = "Saved drafts could not be loaded.";
}

const starter = {
  id: "tabhoard-example",
  name: "Tabhoard",
  summary: "Save books and links to your Atmosphere account. Your saves are public.",
  setupUrl: "https://tabhoard.at/",
  mcpUrl: "https://tabhoard.at/mcp",
  sourceUrl: "https://github.com/brittanyellich/tabhoard",
};
const field = (name) => form.elements.namedItem(name);
const urls = ["setupUrl", "mcpUrl", "sourceUrl", "iconUrl", "heroUrl"];
const bytes = (value) => new TextEncoder().encode(value).length;

function refreshPicker(id = "") {
  picker.replaceChildren(new Option("New app", ""), new Option("Tabhoard example", starter.id));
  for (const draft of drafts) picker.add(new Option(draft.name, draft.id));
  picker.value = id;
}

function updateStoreFields() {
  const enabled = field("store").checked;
  document.getElementById("store-fields").hidden = !enabled;
  for (const name of ["slug", "category"]) {
    field(name).disabled = !enabled;
    field(name).required = enabled;
  }
  field("iconUrl").required = false;
  field("summary").setCustomValidity("");
  const community = field("community").checked;
  document.getElementById("app-account-fields").hidden = !community;
  field("appAccount").disabled = !community;
  field("appAccount").required = community;
}

function loadDraft(draft = {}) {
  const selectors = [picker, document.getElementById("published-apps"), document.getElementById("store-apps")];
  const selected = selectors.map((select) => select.value);
  form.reset();
  selectors.forEach((select, index) => { select.value = selected[index]; });
  for (const input of form.elements) {
    if (!input.name) continue;
    input.setCustomValidity("");
    if (input.type === "checkbox") input.checked = draft[input.name] ?? input.defaultChecked;
    else input.value = draft[input.name] ?? "";
  }
  updateStoreFields();
  output.replaceChildren();
  note.textContent = "Enter an app name to preview how the same details map to each directory."
  status.textContent = "";
  previewDraft();
}

function renderRecords(draft) {
  output.replaceChildren();
  note.textContent = "These previews show public record fields. No records have been written.";
  for (const [record, explanation] of recordsFor(draft)) {
    const section = document.createElement("section");
    const heading = document.createElement("h3");
    heading.textContent = record.$type;
    const json = document.createElement("pre");
    json.textContent = JSON.stringify(record, null, 2);
    section.append(heading);
    if (explanation) {
      const paragraph = document.createElement("p");
      paragraph.textContent = explanation;
      section.append(paragraph);
    }
    section.append(json);
    output.append(section);
  }
}

function readDraftFields() {
  return {
    ...Object.fromEntries(Array.from(new FormData(form), ([name, value]) => [name, value.trim()])),
    community: field("community").checked,
    store: field("store").checked,
  };
}

function previewDraft() {
  const draft = readDraftFields();
  if (!draft.name) {
    output.replaceChildren();
    note.textContent = "Enter an app name to preview how the same details map to each directory.";
    return;
  }
  const previous = drafts.find((item) => item.id === picker.value);
  const now = new Date().toISOString();
  renderRecords({ ...draft, createdAt: previous?.createdAt ?? now, updatedAt: now });
  note.textContent = "Live draft preview. Save to keep your edits in this browser.";
}

form.addEventListener("reset-listing", () => {
  picker.value = "";
  loadDraft();
  document.getElementById("screenshot-alts").replaceChildren();
});
picker.addEventListener("change", () => loadDraft(
  picker.value === starter.id ? starter : drafts.find((draft) => draft.id === picker.value),
));
form.addEventListener("input", (event) => {
  if (event.target.name) event.target.setCustomValidity("");
  if (event.target.name === "heroUrl") field("heroAlt").setCustomValidity("");
  if (event.target.name === "store" || event.target.name === "community") updateStoreFields();
  previewDraft();
});
form.addEventListener("submit", (event) => {
  event.preventDefault();
  for (const name of ["name", "summary", "category", ...urls, "heroAlt"]) {
    field(name).value = field(name).value.trim();
  }
  for (const name of urls) {
    if (field(name).value && !field(name).value.startsWith("https://")) {
      field(name).setCustomValidity("Use an HTTPS URL.");
    }
  }
  if (bytes(field("name").value) > 200) field("name").setCustomValidity("Use a shorter name so it fits all three records.");
  if (field("store").checked && bytes(field("summary").value) > 300) field("summary").setCustomValidity("Use a shorter description so it fits the AT Store tagline.");
  if (field("heroUrl").value && !field("heroAlt").value) field("heroAlt").setCustomValidity("Describe the cover for people using screen readers.");
  if (!form.reportValidity()) return;

  if (event.submitter?.id === "publish-app") {
    form.dispatchEvent(new CustomEvent("publish-listing", { detail: readDraftFields() }));
    return;
  }
  const previous = drafts.find((draft) => draft.id === picker.value);
  const now = new Date().toISOString();
  const draft = {
    ...readDraftFields(),
    id: previous?.id ?? crypto.randomUUID(),
    createdAt: previous?.createdAt ?? now,
    updatedAt: now,
  };
  const next = [...drafts.filter((item) => item.id !== draft.id), draft];
  try {
    localStorage.setItem(storageKey, JSON.stringify(next));
  } catch {
    status.textContent = "This browser could not save the draft.";
    return;
  }
  drafts = next;
  refreshPicker(draft.id);
  status.textContent = "Draft saved in this browser.";
  renderRecords(draft);
});
refreshPicker();
updateStoreFields();
previewDraft();

const draftReview = document.getElementById("agent-draft-review");
const proposalStatus = document.getElementById("agent-draft-summary");
const useProposal = document.getElementById("use-agent-draft");
let proposal;
let editProposal;

function dismissProposal() {
  proposal = undefined;
  editProposal = undefined;
  draftReview.hidden = true;
  if (/^#(?:draft|edit)=/.test(location.hash)) history.replaceState(history.state, "", location.pathname + location.search);
}

function showProposal() {
  proposal = undefined;
  editProposal = undefined;
  draftReview.hidden = !/^#(?:draft|edit)=/.test(location.hash);
  if (draftReview.hidden) return;
  try {
    editProposal = location.hash.startsWith("#edit=") ? readReviewEdit(location.hash) : null;
    if (editProposal) {
      const changed = Object.keys(editFormFields(editProposal)).join(", ");
      proposalStatus.textContent = `Proposed changes to ${changed}. Target: ${editProposal.uri}`;
      useProposal.hidden = false;
      useProposal.textContent = "Review proposed changes";
      return;
    }
    useProposal.textContent = "Use proposed details";
    proposal = readReviewDraft(location.hash);
    const destinations = ["Agent Apps", ...(proposal.community ? ["Lexicon Community"] : []), ...(proposal.store ? ["AT Store"] : [])];
    const images = proposal.iconUrl || proposal.heroUrl ? " · images from links" : " · add images below";
    proposalStatus.textContent = `${proposal.name} · ${proposal.setupUrl} · ${destinations.join(", ")}${images}`;
    useProposal.hidden = false;
  } catch {
    proposalStatus.textContent = "This proposal is incomplete or invalid.";
    useProposal.hidden = true;
  }
}

useProposal.addEventListener("click", () => {
  if (editProposal) {
    form.dispatchEvent(new CustomEvent("review-listing-edit", { detail: { edit: editProposal, accept: dismissProposal } }));
    return;
  }
  if (!proposal) return;
  picker.value = "";
  picker.dispatchEvent(new Event("change"));
  loadDraft(proposal);
  dismissProposal();
  field("name").focus();
});
document.getElementById("dismiss-agent-draft").addEventListener("click", dismissProposal);
window.addEventListener("hashchange", showProposal);
showProposal();

const focusBox = document.getElementById("cover-focus");
const focusImages = [document.getElementById("cover-focus-image"), ...focusBox.querySelectorAll(".cover-focus-previews img")];
const coverUpload = document.getElementById("upload-cover");
let coverObjectUrl;

function showFocus() {
  const match = /^(\d{1,3}) (\d{1,3})$/.exec(field("coverFocus").value);
  const [x, y] = match ? [match[1], match[2]] : [50, 50];
  const dot = document.getElementById("cover-focus-dot");
  dot.style.left = x + "%";
  dot.style.top = y + "%";
  for (const image of focusImages.slice(1)) image.style.objectPosition = `${x}% ${y}%`;
}

function refreshCover() {
  if (coverObjectUrl) URL.revokeObjectURL(coverObjectUrl);
  coverObjectUrl = coverUpload.files[0] && URL.createObjectURL(coverUpload.files[0]);
  const source = coverObjectUrl || field("heroUrl").value || form.dataset.coverUrl || "";
  focusBox.hidden = !source;
  for (const image of focusImages) image.src = source;
  showFocus();
}

document.getElementById("cover-focus-pick").addEventListener("click", (event) => {
  const box = event.currentTarget.getBoundingClientRect();
  const clamp = (value) => Math.round(Math.min(100, Math.max(0, value)));
  const x = event.detail ? clamp((event.clientX - box.left) / box.width * 100) : 50;
  const y = event.detail ? clamp((event.clientY - box.top) / box.height * 100) : 50;
  field("coverFocus").value = `${x} ${y}`;
  showFocus();
  previewDraft();
});
document.getElementById("cover-focus-reset").addEventListener("click", () => {
  field("coverFocus").value = "";
  showFocus();
  previewDraft();
});
coverUpload.addEventListener("change", refreshCover);
form.addEventListener("input", (event) => {
  if (event.target.name === "heroUrl") refreshCover();
  if (event.target.name === "coverFocus") showFocus();
});
form.addEventListener("cover-source", refreshCover);
form.addEventListener("reset-listing", () => {
  delete form.dataset.coverUrl;
  refreshCover();
});
refreshCover();
