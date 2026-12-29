const navButtons = [...document.querySelectorAll("[data-view]")];
const panels = [...document.querySelectorAll("[data-panel]")];
const breadcrumb = document.querySelector("#breadcrumb-current");

function showView(name) {
  const selected = panels.find((panel) => panel.dataset.panel === name);
  if (!selected) return;
  panels.forEach((panel) => {
    const active = panel === selected;
    panel.hidden = !active;
    panel.classList.toggle("active-view", active);
  });
  navButtons.forEach((button) => {
    const active = button.dataset.view === name;
    button.classList.toggle("active", active);
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
  const label = navButtons.find((button) => button.dataset.view === name)?.textContent.trim()
    || (name === "overview" ? "Overview" : name === "investigation-detail" ? "Investigation detail" : name);
  breadcrumb.textContent = label;
  window.scrollTo(0, 0);
}

navButtons.forEach((button) => button.addEventListener("click", () => {
  const url = new URL(window.location.href);
  url.searchParams.delete("investigationId");
  window.history.pushState({}, "", url);
  showView(button.dataset.view);
  if (button.dataset.view === "audit") void loadAuditEvents();
}));
document.querySelectorAll("[data-go]").forEach((button) => {
  button.addEventListener("click", () => showView(button.dataset.go));
});

let activeWorkspaceId = null;
let activeAIInvestigationId = null;
let activeWorkspaceRole = null;
let investigations = [];
let nextInvestigationCursor = null;
let loadingInvestigationPage = false;

const search = document.querySelector("#investigation-search");
const allSearch = document.querySelector("#all-investigation-search");
const emptySearch = document.querySelector("#search-empty");
const allEmptySearch = document.querySelector("#all-investigation-empty");
const overviewRows = document.querySelector("#investigation-rows");
const allRows = document.querySelector("#all-investigation-rows");
const investigationCount = document.querySelector("#investigation-count");
const navInvestigationCount = document.querySelector("#nav-investigation-count");
const queueLabel = document.querySelector("#investigation-queue-label");
const allQueueLabel = document.querySelector("#all-investigation-queue-label");
const loadMoreButton = document.querySelector("#load-more-investigations");
const allLoadMoreButton = document.querySelector("#all-load-more-investigations");

function formatUpdatedDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-ZA", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }).format(date).toUpperCase();
}

async function openInvestigation(investigationId, updateUrl = true) {
  if (!activeWorkspaceId || typeof investigationId !== "string") return;
  const title = document.querySelector("#detail-title");
  const reference = document.querySelector("#detail-reference");
  const status = document.querySelector("#detail-status");
  const description = document.querySelector("#detail-description");
  const recordId = document.querySelector("#detail-id");
  const updated = document.querySelector("#detail-updated");
  const revision = document.querySelector("#detail-revision");
  try {
    const response = await fetch("/api/workspaces/" + encodeURIComponent(activeWorkspaceId)
      + "/investigations/" + encodeURIComponent(investigationId), {
      credentials: "same-origin", cache: "no-store", headers: { accept: "application/json" },
    });
    if (response.status === 401) {
      window.location.replace("/account?mode=login&returnTo=%2F");
      return;
    }
    if (!response.ok) throw new Error("Investigation is unavailable in this workspace");
    const payload = await response.json();
    const record = payload.data;
    if (!record || record.id !== investigationId || record.workspaceId !== activeWorkspaceId
      || record.type !== "investigation") throw new Error("The investigation response was invalid");
    activeAIInvestigationId = investigationId;
    if (title) title.textContent = record.title;
    if (reference) reference.textContent = record.referenceCode;
    if (status) status.textContent = record.status.toLocaleUpperCase("en-US");
    if (description) description.textContent = record.description || "No scope description supplied.";
    if (recordId) recordId.textContent = record.id;
    if (updated) updated.textContent = new Date(record.updatedAt).toISOString();
    if (revision) revision.textContent = String(record.revision);
    showView("investigation-detail");
    try {
      await loadAIFindings();
    } catch {
      const aiStatus = document.querySelector("#ai-review-status");
      if (aiStatus) aiStatus.textContent = "AI findings could not be loaded. Reload to retry.";
    }
    if (updateUrl) {
      const url = new URL(window.location.href);
      url.searchParams.set("investigationId", investigationId);
      window.history.pushState({}, "", url);
    }
  } catch {
    if (title) title.textContent = "Investigation unavailable";
    if (reference) reference.textContent = "ACCESS OR DATA ERROR";
    if (status) status.textContent = "NOT AVAILABLE";
    if (description) description.textContent = "This record could not be retrieved from the current workspace. Return to the register and retry.";
    showView("investigation-detail");
  }
}

function createInvestigationRow(record) {
  const row = document.createElement("tr");
  row.dataset.search = [record.referenceCode, record.title, record.description || ""].join(" ").toLocaleLowerCase("en-US");
  const referenceCell = document.createElement("td");
  const reference = document.createElement("span");
  reference.className = "case-id";
  reference.textContent = record.referenceCode;
  referenceCell.append(reference);
  const titleCell = document.createElement("td");
  const title = document.createElement("strong");
  title.textContent = record.title;
  const description = document.createElement("small");
  description.textContent = record.description || "No scope description supplied";
  titleCell.append(title, description);
  const statusCell = document.createElement("td");
  const status = document.createElement("span");
  status.className = "stage-pill " + (record.status === "active" ? "active" : record.status === "closed" || record.status === "paused" ? "paused" : "review");
  status.textContent = record.status.toLocaleUpperCase("en-US");
  statusCell.append(status);
  const dateCell = document.createElement("td");
  dateCell.className = "date-cell";
  dateCell.textContent = formatUpdatedDate(record.updatedAt);
  const arrowCell = document.createElement("td");
  arrowCell.className = "row-arrow";
  const openButton = document.createElement("button");
  openButton.type = "button";
  openButton.className = "row-open-button";
  openButton.setAttribute("aria-label", "Open investigation " + record.referenceCode);
  openButton.textContent = "↗";
  openButton.addEventListener("click", () => openInvestigation(record.id));
  arrowCell.append(openButton);
  row.append(referenceCell, titleCell, statusCell, dateCell, arrowCell);
  return row;
}

function renderInvestigationTables() {
  for (const body of [overviewRows, allRows]) {
    if (!body) continue;
    body.replaceChildren();
    if (investigations.length === 0) {
      const row = document.createElement("tr");
      const cell = document.createElement("td");
      cell.colSpan = 5;
      cell.textContent = "No investigations have been created in this workspace yet.";
      row.append(cell);
      body.append(row);
    } else {
      investigations.forEach((record) => body.append(createInvestigationRow(record)));
    }
  }
  const countLabel = String(investigations.length).padStart(2, "0") + (nextInvestigationCursor ? "+" : "");
  if (investigationCount) investigationCount.textContent = countLabel;
  if (navInvestigationCount) navInvestigationCount.textContent = countLabel;
  if (queueLabel) queueLabel.textContent = "RESEARCH QUEUE / " + countLabel + " RECORDS";
  if (allQueueLabel) allQueueLabel.textContent = "WORKSPACE REGISTER / " + countLabel + " RECORDS";
  if (loadMoreButton) loadMoreButton.hidden = !nextInvestigationCursor;
  if (allLoadMoreButton) allLoadMoreButton.hidden = !nextInvestigationCursor;
  filterInvestigationRows(search, overviewRows, emptySearch);
  filterInvestigationRows(allSearch, allRows, allEmptySearch);
}

function filterInvestigationRows(input, body, emptyState) {
  if (!input || !body || !emptyState) return;
  const query = input.value.trim().toLocaleLowerCase("en-US");
  let visible = 0;
  [...body.querySelectorAll("tr")].forEach((row) => {
    const matches = !row.dataset.search || row.dataset.search.includes(query);
    row.hidden = !matches;
    if (matches) visible += 1;
  });
  emptyState.hidden = visible !== 0 || investigations.length === 0;
}

async function loadInvestigations({ append = false } = {}) {
  if (!activeWorkspaceId || loadingInvestigationPage) return;
  loadingInvestigationPage = true;
  if (loadMoreButton) loadMoreButton.disabled = true;
  if (allLoadMoreButton) allLoadMoreButton.disabled = true;
  try {
    const query = new URLSearchParams({ limit: "100" });
    if (append && nextInvestigationCursor) query.set("cursor", nextInvestigationCursor);
    const response = await fetch("/api/workspaces/" + encodeURIComponent(activeWorkspaceId) + "/investigations?" + query.toString(), {
      credentials: "same-origin", cache: "no-store", headers: { accept: "application/json" },
    });
    if (response.status === 401) {
      window.location.replace("/account?mode=login&returnTo=%2F");
      return;
    }
    if (!response.ok) throw new Error("Investigation records could not be loaded");
    const payload = await response.json();
    if (!Array.isArray(payload.data?.items)) throw new Error("The investigation response was invalid");
    const incoming = payload.data.items;
    if (append) {
      const known = new Set(investigations.map((record) => record.id));
      investigations = investigations.concat(incoming.filter((record) => !known.has(record.id)));
    } else {
      investigations = incoming;
    }
    nextInvestigationCursor = payload.data.nextCursor || null;
    renderInvestigationTables();
  } catch {
    for (const body of [overviewRows, allRows]) {
      if (!body) continue;
      const row = document.createElement("tr");
      const cell = document.createElement("td");
      cell.colSpan = 5;
      cell.textContent = "Workspace investigations are temporarily unavailable. Reload to retry.";
      row.append(cell);
      body.replaceChildren(row);
    }
  } finally {
    loadingInvestigationPage = false;
    if (loadMoreButton) loadMoreButton.disabled = false;
    if (allLoadMoreButton) allLoadMoreButton.disabled = false;
  }
}

search?.addEventListener("input", () => filterInvestigationRows(search, overviewRows, emptySearch));
allSearch?.addEventListener("input", () => filterInvestigationRows(allSearch, allRows, allEmptySearch));
loadMoreButton?.addEventListener("click", () => loadInvestigations({ append: true }));
allLoadMoreButton?.addEventListener("click", () => loadInvestigations({ append: true }));
document.querySelector("#back-to-investigations")?.addEventListener("click", () => {
  const url = new URL(window.location.href);
  url.searchParams.delete("investigationId");
  window.history.pushState({}, "", url);
  showView("investigations");
});

const dialog = document.querySelector("#new-dialog");
const newButton = document.querySelector("#new-investigation");
const newFromListButton = document.querySelector("#new-investigation-from-list");
const newForm = document.querySelector("#new-form");
const titleInput = document.querySelector("#case-title");
const referenceInput = document.querySelector("#case-reference");
const descriptionInput = document.querySelector("#case-description");
const feedback = document.querySelector("#new-feedback");
function openNewInvestigationDialog() {
  if (!dialog || !activeWorkspaceId) return;
  feedback.textContent = "";
  dialog.showModal();
  titleInput.focus();
}
newButton?.addEventListener("click", openNewInvestigationDialog);
newFromListButton?.addEventListener("click", openNewInvestigationDialog);
document.querySelectorAll(".close-dialog").forEach((button) => {
  button.addEventListener("click", () => dialog.close());
});
dialog?.addEventListener("click", (event) => {
  if (event.target === dialog) dialog.close();
});
newForm?.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!activeWorkspaceId) {
    feedback.textContent = "Select an authorized workspace before creating an investigation.";
    return;
  }
  const submit = newForm.querySelector('button[type="submit"]');
  submit.disabled = true;
  submit.textContent = "Creating…";
  feedback.textContent = "";
  try {
    const response = await fetch("/api/workspaces/" + encodeURIComponent(activeWorkspaceId) + "/investigations", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({
        title: titleInput.value,
        referenceCode: referenceInput.value,
        description: descriptionInput.value,
      }),
    });
    if (response.status === 401) {
      window.location.replace("/account?mode=login&returnTo=%2F");
      return;
    }
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "investigation_create_failed");
    investigations = [payload.data, ...investigations];
    renderInvestigationTables();
    populateIntelligenceInvestigations(payload.data.id);
    void loadIntelligenceInbox(payload.data.id);
    newForm.reset();
    dialog.close();
    showView("investigations");
  } catch (error) {
    feedback.textContent = error.message === "forbidden"
      ? "Your current workspace role does not permit investigation creation."
      : "The investigation could not be saved. Please retry; no local-only record was created.";
  } finally {
    submit.disabled = false;
    submit.textContent = "Create draft";
  }
});

const helpDialog = document.querySelector("#help-dialog");
document.querySelector("#help-button")?.addEventListener("click", () => {
  if (helpDialog) helpDialog.showModal();
});
document.querySelectorAll(".close-help-dialog").forEach((button) => {
  button.addEventListener("click", () => helpDialog?.close());
});
helpDialog?.addEventListener("click", (event) => {
  if (event.target === helpDialog) helpDialog.close();
});

function safeHttpsUrl(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) return null;
    return parsed.href;
  } catch {
    return null;
  }
}


// Persisted intelligence is always loaded through the authenticated workspace API.
let intelligenceState = null;
let intelligenceRevision = null;
let activeIntelligenceInvestigationId = null;

const intelligenceList = document.querySelector("#intelligence-items");
const intelligenceSearch = document.querySelector("#intel-search");
const intelligenceStatus = document.querySelector("#intel-status");
const intelligenceTopic = document.querySelector("#intel-topic");
const intelligenceEmpty = document.querySelector("#intel-empty");
const intelligenceCount = document.querySelector("#intel-result-count");
const intelligenceInvestigation = document.querySelector("#intel-investigation");

function formatIntelligenceDate(value) {
  if (!value) return "Publication date unavailable";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Publication date unavailable";
  return new Intl.DateTimeFormat("en-ZA", {
    day: "2-digit", month: "short", year: "numeric", timeZone: "UTC",
  }).format(date).toUpperCase();
}

function setIntelligenceEmpty(message) {
  if (intelligenceList) intelligenceList.replaceChildren();
  if (intelligenceEmpty) {
    intelligenceEmpty.textContent = message;
    intelligenceEmpty.hidden = false;
  }
  if (intelligenceCount) intelligenceCount.textContent = "0 ITEMS";
}

function populateIntelligenceInvestigations(selectedId = null) {
  if (!intelligenceInvestigation) return;
  intelligenceInvestigation.replaceChildren();
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = "Select an investigation";
  intelligenceInvestigation.append(placeholder);
  for (const record of investigations) {
    const option = document.createElement("option");
    option.value = record.id;
    option.textContent = record.referenceCode + " · " + record.title;
    intelligenceInvestigation.append(option);
  }
  const selected = selectedId && investigations.some((record) => record.id === selectedId)
    ? selectedId : investigations[0]?.id ?? "";
  intelligenceInvestigation.value = selected;
  activeIntelligenceInvestigationId = selected || null;
}

function renderIntelligenceSources(sources) {
  const watch = document.querySelector("#intel-source-watch");
  const state = document.querySelector("#intel-source-state");
  if (!watch || !state) return;
  watch.replaceChildren();
  if (!sources.length) {
    state.textContent = "AWAITING COLLECTION";
    const empty = document.createElement("p");
    empty.className = "footnote";
    empty.textContent = "No source health records are available for this investigation.";
    watch.append(empty);
    return;
  }
  const failures = sources.filter((source) => source.status !== "ok").length;
  state.textContent = failures ? failures + " SOURCE(S) FAILED" : "COLLECTION RECORDED";
  for (const source of sources) {
    const row = document.createElement("div");
    row.className = "source-watch-item";
    const dot = document.createElement("span");
    dot.className = "source-health-dot " + (source.status === "ok" ? "healthy" : "warning");
    const details = document.createElement("div");
    const name = document.createElement("strong");
    name.textContent = source.sourceId;
    const count = document.createElement("small");
    count.textContent = String(source.itemCount) + " retained item(s)";
    details.append(name, count);
    const label = document.createElement("span");
    label.className = "source-state " + (source.status === "ok" ? "healthy-text" : "warning-text");
    label.textContent = source.status === "ok" ? "COLLECTED" : "FAILED";
    row.append(dot, details, label);
    watch.append(row);
  }
}

function renderIntelligenceInbox() {
  if (!intelligenceList) return;
  if (!intelligenceState) {
    setIntelligenceEmpty(activeIntelligenceInvestigationId
      ? "No collection snapshot has been ingested into this investigation yet."
      : "Create an investigation or select one to load its persisted intelligence inbox.");
    return;
  }
  const inbox = intelligenceState.data;
  const query = intelligenceSearch?.value.trim().toLocaleLowerCase("en-US") ?? "";
  const status = intelligenceStatus?.value ?? "all";
  const topic = intelligenceTopic?.value ?? "all";
  const matches = inbox.items.filter((item) => (
    (status === "all" || item.reviewStatus === status)
    && (topic === "all" || item.tags.includes(topic))
    && [item.title, item.summary, item.sourceId, item.provenance.publisher, ...item.tags]
      .some((value) => String(value ?? "").toLocaleLowerCase("en-US").includes(query))
  ));

  if (intelligenceTopic) {
    const selectedTopic = intelligenceTopic.value;
    const topics = [...new Set(inbox.items.flatMap((item) => item.tags))].sort();
    intelligenceTopic.replaceChildren();
    const all = document.createElement("option");
    all.value = "all";
    all.textContent = "All topics";
    intelligenceTopic.append(all);
    for (const value of topics) {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = value.replaceAll("-", " ");
      intelligenceTopic.append(option);
    }
    intelligenceTopic.value = topics.includes(selectedTopic) ? selectedTopic : "all";
  }

  const total = document.querySelector("#intel-total");
  const pending = document.querySelector("#intel-pending");
  const sourceCount = document.querySelector("#intel-sources");
  const correlationCount = document.querySelector("#intel-correlations");
  if (total) total.textContent = String(inbox.counts.total);
  if (pending) pending.textContent = String(inbox.counts.pending);
  if (sourceCount) sourceCount.textContent = String(inbox.counts.sources);
  if (correlationCount) correlationCount.textContent = String(inbox.counts.correlationCandidates);
  renderIntelligenceSources(inbox.sources);

  intelligenceList.replaceChildren();
  for (const item of matches) {
    const article = document.createElement("article");
    article.className = "intelligence-item";
    article.dataset.status = item.reviewStatus;

    const meta = document.createElement("div");
    meta.className = "intelligence-item-meta";
    const identifier = document.createElement("span");
    identifier.className = "case-id";
    identifier.textContent = item.id;
    const review = document.createElement("span");
    review.className = "review-pill " + item.reviewStatus;
    review.textContent = item.reviewStatus === "accepted" ? "ACCEPTED AS LEAD"
      : item.reviewStatus === "dismissed" ? "DISMISSED"
        : item.reviewStatus === "duplicate" ? "DUPLICATE" : "PENDING REVIEW";
    meta.append(identifier, review);

    const title = document.createElement("h3");
    title.textContent = item.title;
    const summary = document.createElement("p");
    summary.className = "intelligence-summary";
    summary.textContent = item.summary || "The source did not provide a summary.";
    const footer = document.createElement("div");
    footer.className = "intelligence-item-footer";
    const details = document.createElement("span");
    details.textContent = item.provenance.publisher + " · " + formatIntelligenceDate(item.publishedAt)
      + " · " + item.tags.join(", ");
    const source = document.createElement("span");
    source.className = "intelligence-source-type";
    source.textContent = item.sourceId + " · " + item.assessment.toUpperCase();
    footer.append(details, source);

    const safeUrl = new URL(item.url);
    if (safeUrl.protocol !== "https:" || safeUrl.username || safeUrl.password) {
      throw new TypeError("Intelligence source URL must use credential-free HTTPS");
    }
    const link = document.createElement("a");
    link.href = safeUrl.href;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "Open source ↗";
    link.className = "intelligence-source-link";
    article.append(meta, title, summary, footer, link);

    if (item.reviewStatus === "pending" && activeWorkspaceRole === "reviewer") {
      const rationale = document.createElement("textarea");
      rationale.className = "intel-rationale";
      rationale.maxLength = 4000;
      rationale.rows = 2;
      rationale.placeholder = "Record why this item should be accepted or dismissed…";
      rationale.setAttribute("aria-label", "Analyst rationale for " + item.title);
      const actions = document.createElement("div");
      actions.className = "intelligence-item-footer";
      for (const choice of [
        { decision: "accept-as-lead", label: "Accept as lead" },
        { decision: "dismiss", label: "Dismiss" },
      ]) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = choice.decision === "accept-as-lead" ? "primary-button" : "secondary-button";
        button.textContent = choice.label;
        button.addEventListener("click", () => submitIntelligenceDecision(item.id, choice.decision, rationale.value));
        actions.append(button);
      }
      const duplicateTarget = document.createElement("select");
      duplicateTarget.className = "intel-select";
      duplicateTarget.setAttribute("aria-label", "Select the original item for duplicate review");
      const noTarget = document.createElement("option");
      noTarget.value = "";
      noTarget.textContent = "Duplicate of…";
      duplicateTarget.append(noTarget);
      for (const candidate of inbox.items.filter((entry) => entry.id !== item.id)) {
        const option = document.createElement("option");
        option.value = candidate.id;
        option.textContent = candidate.id;
        duplicateTarget.append(option);
      }
      const duplicateButton = document.createElement("button");
      duplicateButton.type = "button";
      duplicateButton.className = "secondary-button";
      duplicateButton.textContent = "Mark duplicate";
      duplicateButton.addEventListener("click", () => submitIntelligenceDecision(
        item.id, "mark-duplicate", rationale.value, duplicateTarget.value,
      ));
      actions.append(duplicateTarget, duplicateButton);
      article.append(rationale, actions);
    } else if (item.reviewStatus === "pending") {
      const notice = document.createElement("p");
      notice.className = "intelligence-summary";
      notice.textContent = "Read-only view. An active reviewer membership is required to record a decision.";
      article.append(notice);
    } else if (item.decision) {
      const decision = document.createElement("p");
      decision.className = "intelligence-summary";
      decision.textContent = "Analyst decision · " + item.decision.analystId + " · " + item.decision.rationale;
      article.append(decision);
    }
    intelligenceList.append(article);
  }
  if (intelligenceEmpty) {
    intelligenceEmpty.hidden = matches.length !== 0;
    intelligenceEmpty.textContent = inbox.items.length
      ? "No intelligence items match these filters."
      : "The selected investigation has no persisted collection records yet.";
  }
  if (intelligenceCount) intelligenceCount.textContent = matches.length.toString().padStart(2, "0") + " ITEMS";
}

async function loadIntelligenceInbox(investigationId = activeIntelligenceInvestigationId) {
  if (!investigationId || !activeWorkspaceId) {
    intelligenceState = null;
    intelligenceRevision = null;
    renderIntelligenceInbox();
    renderIntelligenceSources([]);
    return;
  }
  activeIntelligenceInvestigationId = investigationId;
  setIntelligenceEmpty("Loading persisted intelligence for this investigation…");
  try {
    const response = await fetch("/api/workspaces/" + encodeURIComponent(activeWorkspaceId)
      + "/investigations/" + encodeURIComponent(investigationId) + "/intelligence", {
      credentials: "same-origin", cache: "no-store", headers: { accept: "application/json" },
    });
    if (response.status === 401) {
      window.location.replace("/account?mode=login&returnTo=%2F");
      return;
    }
    if (response.status === 404) {
      intelligenceState = null;
      intelligenceRevision = null;
      renderIntelligenceInbox();
      renderIntelligenceSources([]);
      return;
    }
    if (!response.ok) throw new Error("Intelligence inbox unavailable");
    const payload = await response.json();
    if (!payload.data || !Array.isArray(payload.data.items) || !Number.isSafeInteger(payload.revision)) {
      throw new Error("Invalid intelligence inbox response");
    }
    intelligenceState = payload;
    intelligenceRevision = payload.revision;
    renderIntelligenceInbox();
  } catch {
    intelligenceState = null;
    intelligenceRevision = null;
    setIntelligenceEmpty("The private intelligence service is unavailable. Reload to retry.");
    renderIntelligenceSources([]);
  }
}

async function submitIntelligenceDecision(itemId, decision, rationale, duplicateOf) {
  if (!activeWorkspaceId || !activeIntelligenceInvestigationId || !Number.isSafeInteger(intelligenceRevision)) return;
  if (!rationale.trim()) {
    window.alert("Enter an analyst rationale before recording a review decision.");
    return;
  }
  if (decision === "mark-duplicate" && !duplicateOf) {
    window.alert("Select the original item before marking this report as a duplicate.");
    return;
  }
  try {
    const body = { expectedRevision: intelligenceRevision, itemId, decision, rationale };
    if (decision === "mark-duplicate") body.duplicateOf = duplicateOf;
    const response = await fetch("/api/workspaces/" + encodeURIComponent(activeWorkspaceId)
      + "/investigations/" + encodeURIComponent(activeIntelligenceInvestigationId)
      + "/intelligence/decisions", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (response.status === 401) {
      window.location.replace("/account?mode=login&returnTo=%2F");
      return;
    }
    if (response.status === 409) {
      await loadIntelligenceInbox();
      window.alert("Another analyst updated this inbox. The latest records have been reloaded; please review again.");
      return;
    }
    if (!response.ok) throw new Error("Review decision could not be saved");
    const payload = await response.json();
    intelligenceState = payload;
    intelligenceRevision = payload.revision;
    renderIntelligenceInbox();
  } catch {
    window.alert("The review decision was not saved. Please retry; no local-only decision was recorded.");
  }
}

[intelligenceSearch, intelligenceStatus, intelligenceTopic].forEach((control) => {
  control?.addEventListener("input", renderIntelligenceInbox);
  control?.addEventListener("change", renderIntelligenceInbox);
});
intelligenceInvestigation?.addEventListener("change", () => {
  void loadIntelligenceInbox(intelligenceInvestigation.value || null);
});

async function loadAuthenticatedWorkspaceContext() {
  const workspaceId = new URLSearchParams(window.location.search).get("workspaceId");
  const status = document.querySelector("#integrity-status");
  const detail = document.querySelector("#integrity-detail");
  if (!workspaceId) {
    window.location.replace("/account?notice=choose-workspace");
    return;
  }

  try {
    const [sessionResponse, workspaceResponse] = await Promise.all([
      fetch("/api/session", { credentials: "same-origin", cache: "no-store", headers: { accept: "application/json" } }),
      fetch("/api/workspaces/" + encodeURIComponent(workspaceId), {
        credentials: "same-origin",
        cache: "no-store",
        headers: { accept: "application/json" },
      }),
    ]);
    if (sessionResponse.status === 401 || workspaceResponse.status === 401) {
      window.location.replace("/account?mode=login&returnTo=%2F");
      return;
    }
    if (workspaceResponse.status === 403 || workspaceResponse.status === 404) {
      window.location.replace("/account?notice=choose-workspace");
      return;
    }
    if (!sessionResponse.ok || !workspaceResponse.ok) {
      throw new Error("Private workspace context is temporarily unavailable");
    }

    const session = await sessionResponse.json();
    const workspace = await workspaceResponse.json();
    if (session.data?.authenticated !== true || !workspace.data?.id || workspace.data.id !== workspaceId) {
      throw new Error("The server returned an invalid workspace context");
    }

    const name = session.data.name || session.data.email || "CASEFILE researcher";
    const displayName = document.querySelector("#account-name");
    const avatar = document.querySelector("#account-avatar");
    const workspaceName = document.querySelector("#workspace-name");
    const workspaceKind = document.querySelector("#workspace-kind");
    if (displayName) displayName.textContent = name;
    if (avatar) avatar.textContent = name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toLocaleUpperCase("en-US");
    if (workspaceName) workspaceName.textContent = workspace.data.name;
    if (workspaceKind) workspaceKind.textContent = workspace.data.kind + " workspace · " + workspace.data.role;
    activeWorkspaceRole = workspace.data.role;
    const runAIButton = document.querySelector("#run-ai-investigation");
    if (runAIButton) {
      const canRunAnalysis = ["owner", "administrator", "investigator", "editor"].includes(activeWorkspaceRole);
      runAIButton.disabled = !canRunAnalysis;
      runAIButton.title = canRunAnalysis ? "" : "Your current workspace role cannot run AI analysis.";
    }
    if (status) status.textContent = "WORKSPACE ACCESS VERIFIED";
    if (detail) detail.textContent = "Role: " + workspace.data.role + " · Membership active";
    activeWorkspaceId = workspaceId;
    toggleResearchForms();
    await loadInvestigations();
    const selectedInvestigationId = new URLSearchParams(window.location.search).get("investigationId");
    populateIntelligenceInvestigations(selectedInvestigationId);
    populateRecordInvestigations(selectedInvestigationId);
    await loadIntelligenceInbox(activeIntelligenceInvestigationId);
    void loadWorkspaceRecordViews(activeRecordInvestigationId);
    if (["owner", "administrator", "reviewer"].includes(activeWorkspaceRole)) {
      void loadAuditEvents();
    } else {
      setAuditStatus("Read-only audit access is restricted to owners, administrators and reviewers.");
    }
    if (selectedInvestigationId) await openInvestigation(selectedInvestigationId, false);
  } catch {
    if (status) status.textContent = "ACCESS STATUS UNAVAILABLE";
    if (detail) detail.textContent = "Reload or return to account settings";
    const banner = document.querySelector(".preview-banner");
    if (banner) {
      banner.querySelector("strong").textContent = "WORKSPACE DATA UNAVAILABLE";
      banner.querySelector("span").textContent = "The private server could not confirm your workspace context. Do not use this screen until the connection is restored.";
    }
  }
}


function describeAIError(errorCode, fallback) {
  if (errorCode === "ai_runtime_not_configured") return "AI runtime and trusted evaluator are not configured on this server.";
  if (errorCode === "ai_safety_review_required") return "AI safety gateway held this run for review. No finding was stored.";
  if (errorCode === "forbidden") return "Your current workspace role does not permit this action.";
  if (errorCode === "amendment_must_preserve_evidence_and_claims") return "Amendments may only edit the summary; evidence and claims must stay unchanged.";
  return fallback;
}

async function loadAIFindings() {
  const list = document.querySelector("#ai-findings-list");
  const status = document.querySelector("#ai-review-status");
  if (!activeWorkspaceId || !activeAIInvestigationId || !list) return;
  list.replaceChildren();
  const response = await fetch("/api/workspaces/" + encodeURIComponent(activeWorkspaceId)
    + "/investigations/" + encodeURIComponent(activeAIInvestigationId) + "/ai-findings", {
    credentials: "same-origin", cache: "no-store", headers: { accept: "application/json" },
  });
  if (response.status === 401) { window.location.replace("/account?mode=login&returnTo=%2F"); return; }
  if (!response.ok) throw new Error("AI findings could not be loaded");
  const payload = await response.json();
  const records = Array.isArray(payload.data) ? payload.data : [];
  if (status) status.textContent = records.length + " persisted finding record(s). AI output is not verified evidence.";
  if (records.length === 0) {
    const empty = document.createElement("p");
    empty.className = "footnote";
    empty.textContent = "No AI findings have been generated for this investigation.";
    list.append(empty);
    return;
  }
  for (const record of records) {
    const card = document.createElement("article");
    card.className = "ai-finding-card";
    const heading = document.createElement("h3");
    heading.textContent = "Finding " + record.id.slice(0, 8) + " · " + (record.review_decision || "REVIEW REQUIRED").toUpperCase();
    const displayedSummary = record.review_decision === "amend" && record.amended_findings?.summary
      ? record.amended_findings.summary
      : record.findings?.summary || "No summary supplied.";
    const summary = document.createElement("p");
    summary.textContent = displayedSummary;
    const claims = document.createElement("ul");
    const evidenceById = new Map((record.findings?.evidenceManifest || []).map((evidence) => [evidence.evidenceId, evidence]));
    for (const claim of (record.findings?.claims || [])) {
      const item = document.createElement("li");
      const statement = document.createElement("span");
      statement.textContent = claim.statement + " [" + claim.status + "]";
      item.append(statement);
      const refs = [...(claim.supportedBy || []).map((id) => ({ id, kind: "supports" })), ...(claim.challengedBy || []).map((id) => ({ id, kind: "challenges" }))];
      for (const ref of refs) {
        const evidence = evidenceById.get(ref.id);
        if (!evidence) continue;
        const href = safeHttpsUrl(evidence.url);
        if (!href) continue;
        const link = document.createElement("a");
        link.href = href;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = " " + ref.kind + ": " + evidence.sourceId;
        item.append(link);
      }
      claims.append(item);
    }
    const evidenceList = document.createElement("p");
    evidenceList.className = "footnote";
    evidenceList.textContent = "Evidence manifest: " + evidenceById.size + " validated source record(s). Source links above are provenance references, not endorsements.";
    card.append(heading, summary, claims, evidenceList);

    if (record.review_decision) {
      const reviewRecord = document.createElement("div");
      reviewRecord.className = "ai-review-record";
      const reviewLabel = document.createElement("strong");
      const reviewedDate = record.reviewed_at ? " · " + formatUpdatedDate(record.reviewed_at) : "";
      reviewLabel.textContent = "RECORDED DECISION: " + record.review_decision.toUpperCase() + reviewedDate;
      const reviewRationale = document.createElement("p");
      reviewRationale.textContent = record.review_rationale || "No rationale recorded.";
      reviewRecord.append(reviewLabel, reviewRationale);
      if (record.review_decision === "amend" && record.findings?.summary) {
        const originalNote = document.createElement("p");
        originalNote.className = "footnote";
        originalNote.textContent = "Original AI summary (preserved immutably): " + record.findings.summary;
        reviewRecord.append(originalNote);
      }
      card.append(reviewRecord);
    } else if (activeWorkspaceRole !== "reviewer") {
      const notice = document.createElement("p");
      notice.className = "footnote";
      notice.textContent = "Read-only view. An active reviewer membership is required to record an analyst decision.";
      card.append(notice);
    } else {
      const rationale = document.createElement("textarea");
      rationale.rows = 2;
      rationale.maxLength = 4000;
      rationale.placeholder = "Analyst rationale (required)";
      rationale.setAttribute("aria-label", "Analyst rationale for finding " + record.id);
      const amendment = document.createElement("textarea");
      amendment.rows = 2;
      amendment.maxLength = 4000;
      amendment.placeholder = "Amended summary (required only for Amend)";
      amendment.setAttribute("aria-label", "Amended summary for finding " + record.id);
      const actions = document.createElement("div");
      actions.className = "ai-review-actions";
      for (const action of ["accept", "amend", "dismiss"]) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = action === "accept" ? "primary-button" : "secondary-button";
        button.textContent = action[0].toUpperCase() + action.slice(1);
        button.addEventListener("click", async () => {
          if (!rationale.value.trim()) { rationale.focus(); return; }
          if (action === "amend" && !amendment.value.trim()) { amendment.focus(); return; }
          const body = { decision: action, rationale: rationale.value.trim() };
          if (action === "amend") body.amendedFindings = { ...record.findings, summary: amendment.value.trim() };
          button.disabled = true;
          try {
            const saved = await fetch("/api/workspaces/" + encodeURIComponent(activeWorkspaceId)
              + "/investigations/" + encodeURIComponent(activeAIInvestigationId)
              + "/ai-findings/" + encodeURIComponent(record.id) + "/review", {
              method: "POST", credentials: "same-origin", cache: "no-store",
              headers: { accept: "application/json", "content-type": "application/json" },
              body: JSON.stringify(body),
            });
            if (saved.status === 401) { window.location.replace("/account?mode=login&returnTo=%2F"); return; }
            if (!saved.ok) {
              const errorPayload = await saved.json().catch(() => null);
              throw new Error(errorPayload?.error || "review_save_failed");
            }
            await loadAIFindings();
          } catch (error) {
            button.disabled = false;
            if (status) {
              status.textContent = describeAIError(error?.message, "Review was not saved. Retry; no local decision was recorded.");
            }
          }
        });
        actions.append(button);
      }
      card.append(rationale, amendment, actions);
    }
    list.append(card);
  }
}
document.querySelector("#run-ai-investigation")?.addEventListener("click", async (event) => {
  const button = event.currentTarget;
  const status = document.querySelector("#ai-review-status");
  if (!activeWorkspaceId || !activeAIInvestigationId) return;
  if (!["owner", "administrator", "investigator", "editor"].includes(activeWorkspaceRole)) {
    if (status) status.textContent = "Your current workspace role cannot run AI analysis.";
    return;
  }
  button.disabled = true;
  if (status) status.textContent = "Running evidence-grounded analysis through the configured safety gateway…";
  try {
    const response = await fetch("/api/workspaces/" + encodeURIComponent(activeWorkspaceId)
      + "/investigations/" + encodeURIComponent(activeAIInvestigationId) + "/ai-investigate", {
      method: "POST", credentials: "same-origin", cache: "no-store",
      headers: { accept: "application/json", "content-type": "application/json" }, body: "{}",
    });
    if (response.status === 401) { window.location.replace("/account?mode=login&returnTo=%2F"); return; }
    if (!response.ok) {
      const errorPayload = await response.json().catch(() => null);
      throw new Error(errorPayload?.error || "ai_investigation_unavailable");
    }
    await loadAIFindings();
  } catch (error) {
    if (status) {
      status.textContent = describeAIError(error?.message, "Analysis unavailable. Confirm runtime and trusted evaluator configuration; no finding was created.");
    }
  } finally { button.disabled = false; }
});

// Live investigation-scoped research records and read-only workspace audit trail.
let activeRecordInvestigationId = null;
let nextAuditCursor = null;
let loadingAudit = false;

const recordSelectors = [
  "#sources-investigation",
  "#chronology-investigation",
  "#entities-investigation",
  "#tasks-investigation",
].map((selector) => document.querySelector(selector)).filter(Boolean);

function canEditResearchRecords() {
  return ["owner", "administrator", "investigator", "editor"].includes(activeWorkspaceRole);
}

function toggleResearchForms() {
  const allowed = canEditResearchRecords();
  for (const selector of ["#source-form", "#chronology-form", "#entity-form", "#task-form"]) {
    const form = document.querySelector(selector);
    if (form) form.hidden = !allowed;
  }
}

function populateRecordInvestigations(selectedId = null) {
  const selected = selectedId && investigations.some((record) => record.id === selectedId)
    ? selectedId : investigations[0]?.id ?? "";
  activeRecordInvestigationId = selected || null;
  for (const select of recordSelectors) {
    select.replaceChildren();
    const emptyOption = document.createElement("option");
    emptyOption.value = "";
    emptyOption.textContent = "Select an investigation";
    select.append(emptyOption);
    for (const record of investigations) {
      const option = document.createElement("option");
      option.value = record.id;
      option.textContent = record.referenceCode + " · " + record.title;
      select.append(option);
    }
    select.value = selected;
  }
}

function setAuditStatus(message) {
  const node = document.querySelector("#audit-status");
  if (node) node.textContent = message;
}

async function fetchRecordList(slug, investigationId) {
  const response = await fetch("/api/workspaces/" + encodeURIComponent(activeWorkspaceId)
    + "/investigations/" + encodeURIComponent(investigationId)
    + "/records/" + encodeURIComponent(slug) + "?limit=100", {
    credentials: "same-origin", cache: "no-store", headers: { accept: "application/json" },
  });
  if (response.status === 401) { window.location.replace("/account?mode=login&returnTo=%2F"); return null; }
  if (!response.ok) throw new Error("record_list_failed");
  const payload = await response.json();
  return Array.isArray(payload.data?.items) ? payload.data.items : [];
}

async function postResearchRecord(slug, investigationId, body) {
  const response = await fetch("/api/workspaces/" + encodeURIComponent(activeWorkspaceId)
    + "/investigations/" + encodeURIComponent(investigationId)
    + "/records/" + encodeURIComponent(slug), {
    method: "POST", credentials: "same-origin", cache: "no-store",
    headers: { accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (response.status === 401) { window.location.replace("/account?mode=login&returnTo=%2F"); return null; }
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.error || "record_create_failed");
  return payload?.data ?? null;
}

async function patchResearchRecord(slug, investigationId, recordId, expectedRevision, patch) {
  const response = await fetch("/api/workspaces/" + encodeURIComponent(activeWorkspaceId)
    + "/investigations/" + encodeURIComponent(investigationId)
    + "/records/" + encodeURIComponent(slug) + "/" + encodeURIComponent(recordId), {
    method: "PATCH", credentials: "same-origin", cache: "no-store",
    headers: { accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify({ expectedRevision, patch }),
  });
  if (response.status === 401) { window.location.replace("/account?mode=login&returnTo=%2F"); return null; }
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(payload?.error || "record_update_failed");
    error.status = response.status;
    throw error;
  }
  return payload?.data ?? null;
}

function renderSources(items) {
  const list = document.querySelector("#sources-list");
  const count = document.querySelector("#sources-count");
  const status = document.querySelector("#sources-status");
  const metric = document.querySelector("#source-count");
  if (count) count.textContent = items.length + (items.length === 1 ? " SOURCE" : " SOURCES");
  if (metric) metric.textContent = String(items.length).padStart(2, "0");
  if (!list) return;
  list.replaceChildren();
  if (status) status.textContent = items.length ? items.length + " source record(s) persisted in this investigation." : "No sources have been recorded for this investigation yet.";
  for (const source of items) {
    const item = document.createElement("li");
    const meta = document.createElement("div");
    meta.className = "record-list-meta";
    meta.textContent = source.sourceType.toUpperCase() + " · REV " + source.revision + " · " + formatUpdatedDate(source.updatedAt);
    const title = document.createElement("h3");
    title.textContent = source.title;
    item.append(meta, title);
    if (source.description) {
      const desc = document.createElement("p");
      desc.textContent = source.description;
      item.append(desc);
    }
    if (source.url) {
      const safeHref = safeHttpsUrl(source.url);
      if (safeHref) {
        const link = document.createElement("a");
        link.href = safeHref;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.className = "intelligence-source-link";
        link.textContent = "Open source ↗";
        item.append(link);
      } else {
        const raw = document.createElement("p");
        raw.className = "audit-meta";
        raw.textContent = "Recorded URL (non-HTTPS link disabled): " + source.url;
        item.append(raw);
      }
    }
    list.append(item);
  }
}

function renderChronology(items) {
  const list = document.querySelector("#chronology-list");
  const count = document.querySelector("#chronology-count");
  const status = document.querySelector("#chronology-status");
  const sorted = [...items].sort((a, b) => Date.parse(a.occurredAt) - Date.parse(b.occurredAt));
  if (count) count.textContent = sorted.length + (sorted.length === 1 ? " EVENT" : " EVENTS");
  if (!list) return;
  list.replaceChildren();
  if (status) status.textContent = sorted.length ? sorted.length + " timeline event(s) ordered chronologically (UTC)." : "No chronology events recorded for this investigation yet.";
  for (const entry of sorted) {
    const item = document.createElement("li");
    const meta = document.createElement("div");
    meta.className = "record-list-meta";
    meta.textContent = new Date(entry.occurredAt).toISOString() + " · REV " + entry.revision;
    const title = document.createElement("h3");
    title.textContent = entry.title;
    const summary = document.createElement("p");
    summary.textContent = entry.summary;
    item.append(meta, title, summary);
    list.append(item);
  }
}

function renderEntities(items) {
  const grid = document.querySelector("#entities-list");
  const count = document.querySelector("#entities-count");
  const status = document.querySelector("#entities-status");
  if (count) count.textContent = items.length + (items.length === 1 ? " ENTITY" : " ENTITIES");
  if (!grid) return;
  grid.replaceChildren();
  if (status) status.textContent = items.length ? items.length + " documented entity record(s). Inclusion does not imply wrongdoing." : "No entities documented for this investigation yet.";
  for (const entity of items) {
    const card = document.createElement("article");
    card.className = "entity-card";
    const kind = document.createElement("span");
    kind.textContent = entity.entityType.toUpperCase() + " · REV " + entity.revision;
    const name = document.createElement("h3");
    name.textContent = entity.canonicalName;
    card.append(kind, name);
    if (Array.isArray(entity.aliases) && entity.aliases.length) {
      const aliases = document.createElement("p");
      aliases.textContent = "Aliases: " + entity.aliases.join(", ");
      card.append(aliases);
    }
    if (entity.description) {
      const desc = document.createElement("p");
      desc.textContent = entity.description;
      card.append(desc);
    }
    grid.append(card);
  }
}

function renderTasks(items) {
  const list = document.querySelector("#tasks-list");
  const count = document.querySelector("#tasks-count");
  const status = document.querySelector("#tasks-status");
  const metric = document.querySelector("#open-task-count");
  const openCount = items.filter((task) => ["open", "in_progress", "blocked"].includes(task.status)).length;
  if (count) count.textContent = items.length + (items.length === 1 ? " TASK" : " TASKS");
  if (metric) metric.textContent = String(openCount).padStart(2, "0");
  if (!list) return;
  list.replaceChildren();
  if (status) status.textContent = items.length ? items.length + " task(s), " + openCount + " active." : "No tasks recorded for this investigation yet.";
  for (const task of items) {
    const item = document.createElement("li");
    const meta = document.createElement("div");
    meta.className = "record-list-meta";
    const metaLabel = document.createElement("span");
    metaLabel.textContent = task.status.replaceAll("_", " ").toUpperCase() + " · REV " + task.revision + (task.dueAt ? " · DUE " + formatUpdatedDate(task.dueAt) : "");
    meta.append(metaLabel);
    if (canEditResearchRecords()) {
      const statusSelect = document.createElement("select");
      statusSelect.className = "task-status-select";
      statusSelect.setAttribute("aria-label", "Status for task " + task.title);
      for (const value of ["open", "in_progress", "blocked", "completed", "cancelled"]) {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = value.replaceAll("_", " ");
        statusSelect.append(option);
      }
      statusSelect.value = task.status;
      statusSelect.addEventListener("change", async () => {
        statusSelect.disabled = true;
        try {
          await patchResearchRecord("tasks", task.investigationId, task.id, task.revision, { status: statusSelect.value });
          const refreshed = await fetchRecordList("tasks", task.investigationId);
          if (refreshed) renderTasks(refreshed);
        } catch (error) {
          if (error?.status === 409) {
            const refreshed = await fetchRecordList("tasks", task.investigationId).catch(() => null);
            if (refreshed) renderTasks(refreshed);
            if (status) status.textContent = "This task changed elsewhere. Latest state reloaded; retry your update.";
          } else {
            statusSelect.value = task.status;
            if (status) status.textContent = "Task status update failed. Please retry.";
          }
        } finally {
          statusSelect.disabled = false;
        }
      });
      meta.append(statusSelect);
    }
    const title = document.createElement("h3");
    title.textContent = task.title;
    const summary = document.createElement("p");
    summary.textContent = task.summary;
    item.append(meta, title, summary);
    list.append(item);
  }
}

async function loadWorkspaceRecordViews(investigationId = activeRecordInvestigationId) {
  if (!activeWorkspaceId || !investigationId) {
    renderSources([]);
    renderChronology([]);
    renderEntities([]);
    renderTasks([]);
    const claimMetric = document.querySelector("#claim-count");
    if (claimMetric) claimMetric.textContent = "—";
    return;
  }
  activeRecordInvestigationId = investigationId;
  for (const select of recordSelectors) select.value = investigationId;
  const [sources, claims, events, entities, tasks] = await Promise.all([
    fetchRecordList("sources", investigationId).catch(() => null),
    fetchRecordList("claims", investigationId).catch(() => null),
    fetchRecordList("chronology-events", investigationId).catch(() => null),
    fetchRecordList("entities", investigationId).catch(() => null),
    fetchRecordList("tasks", investigationId).catch(() => null),
  ]);
  if (sources) renderSources(sources);
  if (events) renderChronology(events);
  if (entities) renderEntities(entities);
  if (tasks) renderTasks(tasks);
  const claimMetric = document.querySelector("#claim-count");
  if (claimMetric) claimMetric.textContent = claims ? String(claims.length).padStart(2, "0") : "—";
}

for (const select of recordSelectors) {
  select.addEventListener("change", () => {
    void loadWorkspaceRecordViews(select.value || null);
  });
}

document.querySelector("#source-form")?.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!activeRecordInvestigationId) return;
  const form = event.currentTarget;
  const status = document.querySelector("#sources-status");
  const data = new FormData(form);
  const url = String(data.get("url") || "").trim();
  const payload = {
    title: String(data.get("title") || "").trim(),
    sourceType: String(data.get("sourceType") || "document"),
    description: String(data.get("description") || "").trim(),
    ...(url ? { url } : {}),
  };
  try {
    await postResearchRecord("sources", activeRecordInvestigationId, payload);
    form.reset();
    const items = await fetchRecordList("sources", activeRecordInvestigationId);
    if (items) renderSources(items);
  } catch {
    if (status) status.textContent = "Could not save source record. Verify fields and permissions.";
  }
});

document.querySelector("#chronology-form")?.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!activeRecordInvestigationId) return;
  const form = event.currentTarget;
  const status = document.querySelector("#chronology-status");
  const data = new FormData(form);
  const rawDate = String(data.get("occurredAt") || "").trim();
  const isoDate = rawDate ? new Date(rawDate + "Z").toISOString() : "";
  try {
    await postResearchRecord("chronology-events", activeRecordInvestigationId, {
      title: String(data.get("title") || "").trim(),
      occurredAt: isoDate,
      summary: String(data.get("summary") || "").trim(),
    });
    form.reset();
    const items = await fetchRecordList("chronology-events", activeRecordInvestigationId);
    if (items) renderChronology(items);
  } catch {
    if (status) status.textContent = "Could not save chronology event. Check date and permissions.";
  }
});

document.querySelector("#entity-form")?.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!activeRecordInvestigationId) return;
  const form = event.currentTarget;
  const status = document.querySelector("#entities-status");
  const data = new FormData(form);
  const canonicalName = String(data.get("canonicalName") || "").trim();
  const aliases = [...new Set(String(data.get("aliases") || "").split(",").map((part) => part.trim()).filter(Boolean))];
  try {
    await postResearchRecord("entities", activeRecordInvestigationId, {
      title: canonicalName,
      canonicalName,
      entityType: String(data.get("entityType") || "organization"),
      description: String(data.get("description") || "").trim(),
      ...(aliases.length ? { aliases } : {}),
    });
    form.reset();
    const items = await fetchRecordList("entities", activeRecordInvestigationId);
    if (items) renderEntities(items);
  } catch {
    if (status) status.textContent = "Could not save entity record. Verify fields and permissions.";
  }
});

document.querySelector("#task-form")?.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!activeRecordInvestigationId) return;
  const form = event.currentTarget;
  const status = document.querySelector("#tasks-status");
  const data = new FormData(form);
  const dueDate = String(data.get("dueAt") || "").trim();
  try {
    await postResearchRecord("tasks", activeRecordInvestigationId, {
      title: String(data.get("title") || "").trim(),
      summary: String(data.get("summary") || "").trim(),
      status: String(data.get("status") || "open"),
      ...(dueDate ? { dueAt: new Date(dueDate + "T00:00:00.000Z").toISOString() } : {}),
    });
    form.reset();
    const items = await fetchRecordList("tasks", activeRecordInvestigationId);
    if (items) renderTasks(items);
  } catch {
    if (status) status.textContent = "Could not save task record. Verify fields and permissions.";
  }
});

async function loadAuditEvents({ append = false } = {}) {
  if (!activeWorkspaceId || loadingAudit) return;
  if (!["owner", "administrator", "reviewer"].includes(activeWorkspaceRole)) {
    setAuditStatus("Read-only audit access is restricted to owners, administrators and reviewers.");
    return;
  }
  const list = document.querySelector("#audit-list");
  const loadMore = document.querySelector("#load-more-audit");
  loadingAudit = true;
  if (loadMore) loadMore.disabled = true;
  try {
    const query = new URLSearchParams({ limit: "50" });
    if (append && nextAuditCursor) query.set("cursor", nextAuditCursor);
    const response = await fetch("/api/workspaces/" + encodeURIComponent(activeWorkspaceId) + "/audit?" + query.toString(), {
      credentials: "same-origin", cache: "no-store", headers: { accept: "application/json" },
    });
    if (response.status === 401) { window.location.replace("/account?mode=login&returnTo=%2F"); return; }
    if (response.status === 403) {
      setAuditStatus("Your current workspace role does not permit reading the audit trail.");
      return;
    }
    if (!response.ok) throw new Error("audit_unavailable");
    const payload = await response.json();
    const items = Array.isArray(payload.data?.items) ? payload.data.items : [];
    nextAuditCursor = payload.data?.nextCursor || null;
    if (loadMore) loadMore.hidden = !nextAuditCursor;
    if (list) {
      if (!append) list.replaceChildren();
      for (const entry of items) {
        const row = document.createElement("li");
        const meta = document.createElement("div");
        meta.className = "record-list-meta";
        meta.textContent = entry.action.toUpperCase() + " · " + new Date(entry.occurredAt).toISOString();
        const summary = document.createElement("h3");
        summary.textContent = entry.summary || entry.action;
        const details = document.createElement("p");
        details.className = "audit-meta";
        details.textContent = entry.resourceType + " " + entry.resourceId + " · actor " + (entry.actorId || "system") + " · req " + entry.requestId;
        row.append(meta, summary, details);
        list.append(row);
      }
      const rendered = list.querySelectorAll("li").length;
      setAuditStatus(rendered ? rendered + " append-only audit event(s) displayed." : "No audit events recorded for this workspace yet.");
    }
  } catch {
    setAuditStatus("Workspace audit trail is temporarily unavailable. Reload to retry.");
  } finally {
    loadingAudit = false;
    if (loadMore) loadMore.disabled = false;
  }
}

document.querySelector("#refresh-audit")?.addEventListener("click", () => {
  nextAuditCursor = null;
  void loadAuditEvents({ append: false });
});
document.querySelector("#load-more-audit")?.addEventListener("click", () => {
  void loadAuditEvents({ append: true });
});

void loadAuthenticatedWorkspaceContext();
