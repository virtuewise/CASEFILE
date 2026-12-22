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
    || (name === "overview" ? "Overview" : name);
  breadcrumb.textContent = label;
  window.scrollTo(0, 0);
}

navButtons.forEach((button) => button.addEventListener("click", () => showView(button.dataset.view)));
document.querySelectorAll("[data-go]").forEach((button) => {
  button.addEventListener("click", () => showView(button.dataset.go));
});

const search = document.querySelector("#investigation-search");
const rows = [...document.querySelectorAll("#investigation-rows tr")];
const emptySearch = document.querySelector("#search-empty");
search?.addEventListener("input", () => {
  const query = search.value.trim().toLocaleLowerCase();
  let visible = 0;
  rows.forEach((row) => {
    const matches = row.dataset.search.includes(query);
    row.hidden = !matches;
    if (matches) visible += 1;
  });
  emptySearch.hidden = visible !== 0;
});

const dialog = document.querySelector("#new-dialog");
const newButton = document.querySelector("#new-investigation");
const titleInput = document.querySelector("#case-title");
const feedback = document.querySelector("#new-feedback");
newButton?.addEventListener("click", () => {
  feedback.textContent = "";
  dialog.showModal();
  titleInput.focus();
});
document.querySelectorAll(".close-dialog").forEach((button) => {
  button.addEventListener("click", () => dialog.close());
});
dialog?.addEventListener("click", (event) => {
  if (event.target === dialog) dialog.close();
});
document.querySelector("#new-form")?.addEventListener("submit", (event) => {
  event.preventDefault();
  feedback.textContent = "Preview only — no record was created or saved. Authentication and the workspace API are not connected.";
  titleInput.value = "";
  document.querySelector("#case-reference").value = "";
});

document.querySelector("#help-button")?.addEventListener("click", () => {
  window.alert("CASEFILE methodology and evidence definitions will be linked here in the integrated workbench.");
});


// Fictional, read-only records for the intelligence inbox interface specimen.
// Production data must arrive through an authenticated, workspace-scoped API.
const intelligenceFixtures = [
  {
    id: "OSINT-DEMO-001",
    title: "Regional public service reports suspected ransomware disruption",
    publisher: "Illustrative security bulletin",
    published: "22 DEC 2026 · 09:40 UTC",
    summary: "A fictional public bulletin describes a service interruption attributed by the publisher to a ransomware incident. Independent corroboration is not supplied.",
    topic: "ransomware",
    status: "pending",
    source: "Public reporting",
    url: "https://example.org/fictional-ransomware-report",
  },
  {
    id: "OSINT-DEMO-002",
    title: "Government agency warns of credential-harvesting campaign",
    publisher: "Illustrative national advisory",
    published: "22 DEC 2026 · 08:15 UTC",
    summary: "A fictional advisory describes phishing messages impersonating a public service. The report is retained as a lead, not a finding about a specific actor.",
    topic: "phishing",
    status: "pending",
    source: "Public advisory",
    url: "https://example.org/fictional-phishing-advisory",
  },
  {
    id: "OSINT-DEMO-003",
    title: "Organisation publishes notice concerning unauthorised data exposure",
    publisher: "Illustrative incident notice",
    published: "21 DEC 2026 · 16:20 UTC",
    summary: "A fictional notice acknowledges an investigation into possible data exposure. Scope and cause remain unconfirmed in the notice.",
    topic: "data-breach",
    status: "accepted",
    source: "Organisation notice",
    url: "https://example.org/fictional-data-exposure-notice",
  },
  {
    id: "OSINT-DEMO-004",
    title: "Vendor documents a newly catalogued software vulnerability",
    publisher: "Illustrative vulnerability catalogue",
    published: "21 DEC 2026 · 11:05 UTC",
    summary: "A fictional catalogue record describes a software vulnerability. Catalogue inclusion documents the published record; it does not establish exploitation in a particular incident.",
    topic: "vulnerability",
    status: "pending",
    source: "Public catalogue",
    url: "https://example.org/fictional-vulnerability-record",
  },
];

const intelligenceList = document.querySelector("#intelligence-items");
const intelligenceSearch = document.querySelector("#intel-search");
const intelligenceStatus = document.querySelector("#intel-status");
const intelligenceTopic = document.querySelector("#intel-topic");
const intelligenceEmpty = document.querySelector("#intel-empty");
const intelligenceCount = document.querySelector("#intel-result-count");

function renderIntelligenceInbox() {
  if (!intelligenceList) return;
  const query = intelligenceSearch.value.trim().toLocaleLowerCase("en-US");
  const status = intelligenceStatus.value;
  const topic = intelligenceTopic.value;
  const matches = intelligenceFixtures.filter((item) => (
    (status === "all" || item.status === status)
    && (topic === "all" || item.topic === topic)
    && [item.title, item.publisher, item.summary, item.topic, item.id]
      .some((value) => value.toLocaleLowerCase("en-US").includes(query))
  ));
  intelligenceList.replaceChildren();
  matches.forEach((item) => {
    const article = document.createElement("article");
    article.className = "intelligence-item";
    article.dataset.status = item.status;

    const meta = document.createElement("div");
    meta.className = "intelligence-item-meta";
    const identifier = document.createElement("span");
    identifier.className = "case-id";
    identifier.textContent = item.id;
    const review = document.createElement("span");
    review.className = `review-pill ${item.status}`;
    review.textContent = item.status === "accepted" ? "ACCEPTED AS LEAD" : "PENDING REVIEW";
    meta.append(identifier, review);

    const title = document.createElement("h3");
    title.textContent = item.title;
    const summary = document.createElement("p");
    summary.className = "intelligence-summary";
    summary.textContent = item.summary;

    const footer = document.createElement("div");
    footer.className = "intelligence-item-footer";
    const details = document.createElement("span");
    details.textContent = `${item.publisher} · ${item.published} · ${item.topic.replace("-", " ")}`;
    const source = document.createElement("span");
    source.className = "intelligence-source-type";
    source.textContent = item.source;
    footer.append(details, source);

    const link = document.createElement("a");
    const safeUrl = new URL(item.url);
    if (safeUrl.protocol !== "https:") throw new TypeError("Intelligence source URL must use HTTPS");
    link.href = safeUrl.href;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "Open source ↗";
    link.className = "intelligence-source-link";

    article.append(meta, title, summary, footer, link);
    intelligenceList.append(article);
  });
  intelligenceEmpty.hidden = matches.length !== 0;
  intelligenceCount.textContent = `${matches.length.toString().padStart(2, "0")} ITEMS`;
}

[intelligenceSearch, intelligenceStatus, intelligenceTopic].forEach((control) => {
  control?.addEventListener("input", renderIntelligenceInbox);
  control?.addEventListener("change", renderIntelligenceInbox);
});
renderIntelligenceInbox();
