// Página simples (sem estilo visual) para gerenciar vagas de estacionamento.
// O stream de vídeo já vem anotado pelo backend (polígonos + OCUPADA/LIVRE).
// O canvas aqui serve só de overlay interativo para desenhar novos pontos.

const video = document.getElementById("video");
const canvas = document.getElementById("overlay");
const ctx = canvas.getContext("2d");
const btnNew = document.getElementById("btn-new");
const btnFinish = document.getElementById("btn-finish");
const btnCancel = document.getElementById("btn-cancel");
const drawHint = document.getElementById("draw-hint");
const spotTbody = document.getElementById("spot-tbody");
const countdownEl = document.getElementById("countdown");
const intervalInput = document.getElementById("interval-input");
const btnApplyInterval = document.getElementById("btn-apply-interval");
const btnReloadSettings = document.getElementById("btn-reload-settings");
const settingsHint = document.getElementById("settings-hint");
const settingsView = document.getElementById("settings-view");

let drawing = false;
let editingId = null;
let currentPoints = [];
let intervalInputTouched = false;

async function init() {
  const cfg = await (await fetch("/api/config")).json();
  video.width = cfg.width;
  video.height = cfg.height;
  canvas.width = cfg.width;
  canvas.height = cfg.height;

  refreshSpots();
  setInterval(refreshSpots, 1000);

  refreshStatus();
  setInterval(refreshStatus, 500);
}

intervalInput.addEventListener("input", () => {
  intervalInputTouched = true;
});

btnApplyInterval.addEventListener("click", async () => {
  const seconds = parseFloat(intervalInput.value);
  if (!seconds || seconds <= 0) {
    alert("Informe um intervalo válido (em segundos).");
    return;
  }
  await fetch("/api/inference_interval", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ seconds }),
  });
  intervalInputTouched = false;
});

btnReloadSettings.addEventListener("click", async () => {
  const settings = await (
    await fetch("/api/settings/reload", { method: "POST" })
  ).json();
  settingsHint.textContent = "Configurações recarregadas.";
  renderSettings(settings);
  setTimeout(() => (settingsHint.textContent = ""), 3000);
});

function renderSettings(settings) {
  settingsView.innerHTML = "";
  const entries = [
    ["Qualidade JPEG", settings.jpeg_quality],
    ["Limiar de confiança", settings.confidence_threshold],
    ["Taxa de captura (fps)", settings.capture_fps],
    ["Controles de câmera", JSON.stringify(settings.camera_controls)],
  ];
  entries.forEach(([label, value]) => {
    const li = document.createElement("li");
    li.textContent = `${label}: ${value}`;
    settingsView.appendChild(li);
  });
}

async function refreshStatus() {
  const status = await (await fetch("/api/status")).json();
  countdownEl.textContent = status.seconds_remaining.toFixed(1);
  if (!intervalInputTouched) {
    intervalInput.value = status.interval;
  }
  renderSettings(status);
}

function setDrawing(isDrawing) {
  drawing = isDrawing;
  btnNew.disabled = isDrawing;
  btnFinish.disabled = !isDrawing;
  btnCancel.disabled = !isDrawing;
  drawHint.textContent = isDrawing
    ? "Clique na imagem para adicionar pontos do polígono (mínimo 3) e clique em Concluir."
    : "";
}

function resetDrawState() {
  currentPoints = [];
  editingId = null;
  setDrawing(false);
  redrawOverlay();
}

function redrawOverlay() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (currentPoints.length === 0) return;

  ctx.strokeStyle = "blue";
  ctx.fillStyle = "blue";
  ctx.lineWidth = 2;
  ctx.beginPath();
  currentPoints.forEach(([x, y], i) => {
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();
  currentPoints.forEach(([x, y]) => {
    ctx.beginPath();
    ctx.arc(x, y, 3, 0, 2 * Math.PI);
    ctx.fill();
  });
}

canvas.addEventListener("click", (ev) => {
  if (!drawing) return;
  const rect = canvas.getBoundingClientRect();
  const x = ((ev.clientX - rect.left) / rect.width) * canvas.width;
  const y = ((ev.clientY - rect.top) / rect.height) * canvas.height;
  currentPoints.push([x, y]);
  redrawOverlay();
});

btnNew.addEventListener("click", () => {
  currentPoints = [];
  editingId = null;
  setDrawing(true);
  redrawOverlay();
});

btnCancel.addEventListener("click", resetDrawState);

btnFinish.addEventListener("click", async () => {
  if (currentPoints.length < 3) {
    alert("Adicione pelo menos 3 pontos antes de concluir a vaga.");
    return;
  }
  const name = prompt("Nome da vaga:", editingId ? undefined : "Vaga");
  if (!name) return;

  const payload = { name, points: currentPoints };
  if (editingId) {
    await fetch(`/api/spots/${editingId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } else {
    await fetch("/api/spots", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  }
  resetDrawState();
  refreshSpots();
});

async function refreshSpots() {
  const spots = await (await fetch("/api/spots")).json();
  spotTbody.innerHTML = "";
  spots.forEach((spot) => {
    const tr = document.createElement("tr");

    const nameTd = document.createElement("td");
    nameTd.textContent = spot.name;

    const statusTd = document.createElement("td");
    statusTd.textContent = spot.occupied ? "OCUPADA" : "LIVRE";

    const actionsTd = document.createElement("td");
    const editBtn = document.createElement("button");
    editBtn.textContent = "Editar";
    editBtn.addEventListener("click", () => {
      currentPoints = spot.points.map((p) => [p[0], p[1]]);
      editingId = spot.id;
      setDrawing(true);
      redrawOverlay();
    });

    const delBtn = document.createElement("button");
    delBtn.textContent = "Remover";
    delBtn.addEventListener("click", async () => {
      if (!confirm(`Remover a vaga "${spot.name}"?`)) return;
      await fetch(`/api/spots/${spot.id}`, { method: "DELETE" });
      refreshSpots();
    });

    actionsTd.appendChild(editBtn);
    actionsTd.appendChild(delBtn);

    tr.appendChild(nameTd);
    tr.appendChild(statusTd);
    tr.appendChild(actionsTd);
    spotTbody.appendChild(tr);
  });
}

init();
