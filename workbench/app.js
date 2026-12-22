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
  window.scrollTo({ top: 0, behavior: "instant" });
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
