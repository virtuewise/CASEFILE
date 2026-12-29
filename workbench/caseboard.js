const canvas = document.querySelector("#caseboard-canvas");
if (canvas) {
  const context = canvas.getContext("2d");
  const noteInput = document.querySelector("#caseboard-note");
  const kindInput = document.querySelector("#caseboard-kind");
  const addButton = document.querySelector("#caseboard-add");
  const connectButton = document.querySelector("#caseboard-connect");
  const resetButton = document.querySelector("#caseboard-reset");
  const cardList = document.querySelector("#caseboard-card-list");
  const countLabel = document.querySelector("#caseboard-count");
  const emptyState = document.querySelector("#caseboard-empty");
  const cards = [];
  const links = [];
  const palette = {
    question: { fill: "#28251e", line: "#b88d50", label: "QUESTION" },
    evidence: { fill: "#1c2b2d", line: "#7eafb4", label: "EVIDENCE" },
    entity: { fill: "#202b25", line: "#83b49a", label: "ENTITY" },
    uncertainty: { fill: "#302426", line: "#d17b73", label: "UNCERTAINTY" },
    task: { fill: "#292c34", line: "#a4a9c5", label: "NEXT ACTION" },
  };
  let connectMode = false;
  let connectFrom = null;
  let dragId = null;
  let dragOffset = { x: 0, y: 0 };
  let selectedId = null;
  let nextId = 1;

  function dimensions() {
    const rect = canvas.getBoundingClientRect();
    return { width: Math.max(320, rect.width), height: Math.max(420, rect.height) };
  }

  function clampCards(width, height) {
    for (const card of cards) {
      card.x = Math.max(8, Math.min(Math.max(8, width - 178), card.x));
      card.y = Math.max(8, Math.min(Math.max(8, height - 98), card.y));
    }
  }

  function resize() {
    const { width, height } = dimensions();
    const ratio = Math.max(1, window.devicePixelRatio || 1);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    clampCards(width, height);
    draw();
  }

  function draw() {
    if (!context) return;
    const { width, height } = dimensions();
    context.clearRect(0, 0, width, height);
    context.fillStyle = "#0c1013";
    context.fillRect(0, 0, width, height);
    context.strokeStyle = "#222a2f";
    context.lineWidth = 1;
    for (let x = 20; x < width; x += 24) {
      for (let y = 20; y < height; y += 24) {
        context.beginPath();
        context.arc(x, y, 1, 0, Math.PI * 2);
        context.stroke();
      }
    }
    for (const link of links) {
      const from = cards.find((card) => card.id === link.from);
      const to = cards.find((card) => card.id === link.to);
      if (!from || !to) continue;
      context.beginPath();
      context.moveTo(from.x + 85, from.y + 45);
      context.lineTo(to.x + 85, to.y + 45);
      context.strokeStyle = "#8e7959";
      context.lineWidth = 1.5;
      context.stroke();
    }
    for (const card of cards) {
      const tone = palette[card.kind] || palette.question;
      context.fillStyle = tone.fill;
      context.strokeStyle = selectedId === card.id ? "#f0c47d" : tone.line;
      context.lineWidth = selectedId === card.id ? 2.5 : 1;
      context.beginPath();
      context.roundRect(card.x, card.y, 170, 90, 5);
      context.fill();
      context.stroke();
      context.fillStyle = tone.line;
      context.font = "9px ui-monospace, monospace";
      context.fillText(tone.label, card.x + 12, card.y + 18);
      context.fillStyle = "#e8e9e5";
      context.font = "12px system-ui, sans-serif";
      const words = card.text.split(/\s+/);
      let line = "";
      let lineY = card.y + 42;
      for (const word of words) {
        const next = line ? line + " " + word : word;
        if (context.measureText(next).width > 145 && line) {
          context.fillText(line, card.x + 12, lineY);
          line = word;
          lineY += 16;
          if (lineY > card.y + 76) break;
        } else line = next;
      }
      if (line && lineY <= card.y + 76) context.fillText(line, card.x + 12, lineY);
      context.fillStyle = "#8d9796";
      context.font = "8px ui-monospace, monospace";
      context.fillText("CF-" + String(card.id).padStart(3, "0"), card.x + 12, card.y + 83);
    }
    emptyState.hidden = cards.length > 0;
  }

  function renderList() {
    cardList.replaceChildren();
    countLabel.textContent = cards.length + (cards.length === 1 ? " CARD" : " CARDS");
    if (!cards.length) {
      const item = document.createElement("li");
      item.className = "footnote";
      item.textContent = "No cards on this board yet.";
      cardList.append(item);
      return;
    }
    for (const card of cards) {
      const item = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.className = "caseboard-list-card";
      button.setAttribute("aria-pressed", String(selectedId === card.id));
      const label = document.createElement("span");
      label.textContent = (palette[card.kind]?.label || "CARD") + " · CF-" + String(card.id).padStart(3, "0");
      const description = document.createElement("strong");
      description.textContent = card.text;
      button.append(label, description);
      button.addEventListener("click", () => {
        if (connectMode && connectFrom !== null && connectFrom !== card.id) {
          addLink(connectFrom, card.id);
          setConnectMode(false);
        } else {
          selectedId = card.id;
          if (connectMode) connectFrom = card.id;
        }
        renderList();
        draw();
      });
      item.append(button);
      cardList.append(item);
    }
  }

  function setConnectMode(enabled) {
    connectMode = Boolean(enabled);
    connectFrom = null;
    connectButton.setAttribute("aria-pressed", String(connectMode));
    connectButton.textContent = connectMode ? "Choose first card…" : "Connect cards";
  }

  function addLink(from, to) {
    if (!links.some((link) => (link.from === from && link.to === to) || (link.from === to && link.to === from))) {
      links.push({ from, to });
    }
  }

  function addCard() {
    const text = noteInput.value.trim();
    if (!text) {
      noteInput.focus();
      return;
    }
    const { width } = dimensions();
    const offset = (cards.length % 5) * 22;
    const card = {
      id: nextId++,
      text,
      kind: kindInput.value,
      x: Math.max(16, Math.min(width - 186, 24 + offset)),
      y: 24 + Math.floor(cards.length / 5) * 116 + offset,
    };
    cards.push(card);
    selectedId = card.id;
    noteInput.value = "";
    renderList();
    draw();
    noteInput.focus();
  }

  function pointerPosition(event) {
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  function cardAt(point) {
    return [...cards].reverse().find((card) => point.x >= card.x && point.x <= card.x + 170 && point.y >= card.y && point.y <= card.y + 90);
  }

  canvas.addEventListener("pointerdown", (event) => {
    const point = pointerPosition(event);
    const card = cardAt(point);
    if (!card) return;
    selectedId = card.id;
    if (connectMode) {
      if (connectFrom !== null && connectFrom !== card.id) {
        addLink(connectFrom, card.id);
        setConnectMode(false);
      } else {
        connectFrom = card.id;
        connectButton.textContent = "Choose second card…";
      }
    } else {
      dragId = card.id;
      dragOffset = { x: point.x - card.x, y: point.y - card.y };
      canvas.setPointerCapture(event.pointerId);
    }
    renderList();
    draw();
  });

  canvas.addEventListener("pointermove", (event) => {
    if (dragId === null) return;
    const card = cards.find((item) => item.id === dragId);
    if (!card) return;
    const point = pointerPosition(event);
    const { width, height } = dimensions();
    card.x = Math.max(8, Math.min(width - 178, point.x - dragOffset.x));
    card.y = Math.max(8, Math.min(height - 98, point.y - dragOffset.y));
    draw();
  });
  canvas.addEventListener("pointerup", () => { dragId = null; });
  canvas.addEventListener("pointercancel", () => { dragId = null; });
  canvas.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && connectMode) {
      event.preventDefault();
      setConnectMode(false);
      return;
    }
    if ((event.key === "Delete" || event.key === "Backspace") && selectedId !== null) {
      event.preventDefault();
      const index = cards.findIndex((card) => card.id === selectedId);
      if (index === -1) {
        selectedId = null;
        return;
      }
      cards.splice(index, 1);
      for (let linkIndex = links.length - 1; linkIndex >= 0; linkIndex--) {
        if (links[linkIndex].from === selectedId || links[linkIndex].to === selectedId) links.splice(linkIndex, 1);
      }
      selectedId = null;
      renderList();
      draw();
    }
  });
  addButton.addEventListener("click", addCard);
  noteInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") addCard();
  });
  connectButton.addEventListener("click", () => {
    setConnectMode(!connectMode);
  });
  resetButton.addEventListener("click", () => {
    cards.splice(0, cards.length);
    links.splice(0, links.length);
    selectedId = null;
    setConnectMode(false);
    renderList();
    draw();
  });
  new ResizeObserver(resize).observe(canvas);
  resize();
  renderList();
}
