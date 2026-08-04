/**
 * Estacione Fácil UFABC - Client Controller
 * O vídeo em /video_feed já vem anotado pelo backend (polígonos das vagas
 * coloridos por status + caixas de detecção). Este script cuida de:
 *  - overlay interativo (canvas) para desenhar/editar polígonos de vagas
 *  - estatísticas e lista de vagas cadastradas (via /api/spots e /api/status)
 *  - controles do rodapé (pausar vídeo, configurações, busca, ajuda)
 */

document.addEventListener('DOMContentLoaded', () => {
  // Precisa rodar antes das buscas por id abaixo: troca os placeholders
  // <i data-icon="..."> pelo <svg> real (e alguns, como #streamIcon, são
  // referenciados por id pelo resto do script).
  renderIcons();

  // --- DOM elements ---
  const video = document.getElementById('video');
  const canvas = document.getElementById('overlay');
  const ctx = canvas.getContext('2d');
  const cameraViewport = document.getElementById('cameraViewport');
  const cameraResolution = document.getElementById('cameraResolution');
  const cameraTimestamp = document.getElementById('cameraTimestamp');
  const liveBadge = document.getElementById('liveBadge');

  const btnNewSpot = document.getElementById('btnNewSpot');
  const btnFinishSpot = document.getElementById('btnFinishSpot');
  const btnCancelSpot = document.getElementById('btnCancelSpot');
  const drawHint = document.getElementById('drawHint');

  const statTotalVagas = document.getElementById('statTotalVagas');
  const statVagasLivres = document.getElementById('statVagasLivres');
  const statVagasOcupadas = document.getElementById('statVagasOcupadas');
  const statPercentOcupada = document.getElementById('statPercentOcupada');
  const occupancyProgressBar = document.getElementById('occupancyProgressBar');
  const vagasLivresBox = document.getElementById('vagasLivresBox');
  const vagasOcupadasBox = document.getElementById('vagasOcupadasBox');
  const percentBox = document.getElementById('percentBox');
  const spotsList = document.getElementById('spotsList');

  const toggleStreamBtn = document.getElementById('toggleStreamBtn');
  const streamIcon = document.getElementById('streamIcon');
  const spotSearchInput = document.getElementById('spotSearchInput');
  const statusOkBadge = document.getElementById('statusOkBadge');
  const alertBadge = document.getElementById('alertBadge');
  const backTopBtn = document.getElementById('backTopBtn');

  const helpBtn = document.getElementById('helpBtn');
  const helpModal = document.getElementById('helpModal');
  const closeModalBtn = document.getElementById('closeModalBtn');
  const closeModalFooterBtn = document.getElementById('closeModalFooterBtn');

  const openSettingsBtn = document.getElementById('openSettingsBtn');
  const settingsModal = document.getElementById('settingsModal');
  const closeSettingsModalBtn = document.getElementById('closeSettingsModalBtn');
  const closeSettingsModalFooterBtn = document.getElementById('closeSettingsModalFooterBtn');
  const countdownEl = document.getElementById('countdown');
  const intervalInput = document.getElementById('interval-input');
  const btnApplyInterval = document.getElementById('btn-apply-interval');
  const btnReloadSettings = document.getElementById('btn-reload-settings');
  const settingsHint = document.getElementById('settings-hint');

  // Sliders de qualidade/desempenho e imagem da câmera (POST /api/settings)
  const sliderJpegQuality = document.getElementById('sliderJpegQuality');
  const valJpegQuality = document.getElementById('valJpegQuality');
  const sliderFps = document.getElementById('sliderFps');
  const valFps = document.getElementById('valFps');
  const sliderConfidence = document.getElementById('sliderConfidence');
  const valConfidence = document.getElementById('valConfidence');
  const sliderBrightness = document.getElementById('sliderBrightness');
  const valBrightness = document.getElementById('valBrightness');
  const sliderContrast = document.getElementById('sliderContrast');
  const valContrast = document.getElementById('valContrast');
  const sliderSaturation = document.getElementById('sliderSaturation');
  const valSaturation = document.getElementById('valSaturation');
  const sliderSharpness = document.getElementById('sliderSharpness');
  const valSharpness = document.getElementById('valSharpness');

  // Cadastro automático de vagas (popup com detecção de âncoras/contornos)
  const btnAutoDetect = document.getElementById('btnAutoDetect');
  const autoDetectModal = document.getElementById('autoDetectModal');
  const closeAutoDetectModalBtn = document.getElementById('closeAutoDetectModalBtn');
  const closeAutoDetectModalFooterBtn = document.getElementById('closeAutoDetectModalFooterBtn');
  const autoDetectVideo = document.getElementById('autoDetectVideo');
  const autoDetectOverlay = document.getElementById('autoDetectOverlay');
  const autoCtx = autoDetectOverlay.getContext('2d');
  const btnAutoZoneStart = document.getElementById('btnAutoZoneStart');
  const btnUseAnchors = document.getElementById('btnUseAnchors');
  const btnResetZone = document.getElementById('btnResetZone');
  const autoZoneHint = document.getElementById('autoZoneHint');
  const autoAnchorStatus = document.getElementById('autoAnchorStatus');
  const sliderCannyLow = document.getElementById('sliderCannyLow');
  const valCannyLow = document.getElementById('valCannyLow');
  const sliderCannyHigh = document.getElementById('sliderCannyHigh');
  const valCannyHigh = document.getElementById('valCannyHigh');
  const sliderMinArea = document.getElementById('sliderMinArea');
  const valMinArea = document.getElementById('valMinArea');
  const sliderMaxArea = document.getElementById('sliderMaxArea');
  const valMaxArea = document.getElementById('valMaxArea');
  const sliderAnchorMargin = document.getElementById('sliderAnchorMargin');
  const valAnchorMargin = document.getElementById('valAnchorMargin');
  const btnRunAutoDetect = document.getElementById('btnRunAutoDetect');
  const autoDetectRunHint = document.getElementById('autoDetectRunHint');
  const autoDetectCandidates = document.getElementById('autoDetectCandidates');
  const btnAcceptAutoCandidates = document.getElementById('btnAcceptAutoCandidates');

  // --- State ---
  let drawing = false;
  let editingId = null;
  let currentPoints = [];
  let intervalInputTouched = false;
  let streamPaused = false;
  let searchQuery = '';
  let lastSpotsSignature = null;
  let lastStats = null;
  let cameraConfig = null;

  // Estado do popup de cadastro automático
  let autoZonePoints = [];
  let autoZoneDrawing = false;
  let autoZoneFromAnchors = false;
  let autoCandidates = [];
  let anchorsFound = false;
  let lastAnchors = {};
  let anchorPollTimer = null;
  const ANCHOR_IDS = ['0', '1', '2', '3'];
  const ANCHOR_COLOR = '#8B5CF6';

  // --- Init: size video/canvas to the real camera resolution ---
  async function init() {
    const cfg = await (await fetch('/api/config')).json();
    cameraConfig = cfg;
    canvas.width = cfg.width;
    canvas.height = cfg.height;
    cameraViewport.style.aspectRatio = `${cfg.width} / ${cfg.height}`;
    cameraResolution.textContent = `UFABC CAM-01 • ${cfg.width}x${cfg.height}`;

    refreshSpots();
    // Ocupação só muda a cada ciclo de inferência (padrão 5s) - não há
    // motivo para bater na API mais rápido que isso.
    setInterval(refreshSpots, 2000);

    refreshStatus();
    setInterval(refreshStatus, 1000);

    setInterval(updateClock, 1000);
    updateClock();
  }

  function updateClock() {
    const now = new Date();
    cameraTimestamp.textContent = now.toLocaleDateString('pt-BR') + ' ' + now.toLocaleTimeString('pt-BR');
  }

  // --- Drawing polygons on the overlay canvas ---
  function setDrawing(isDrawing) {
    drawing = isDrawing;
    btnNewSpot.disabled = isDrawing;
    btnFinishSpot.disabled = !isDrawing;
    btnCancelSpot.disabled = !isDrawing;
    canvas.classList.toggle('drawing', isDrawing);
    drawHint.textContent = isDrawing
      ? 'Clique na imagem para adicionar pontos do polígono (mínimo 3) e clique em "Concluir vaga".'
      : '';
  }

  function resetDrawState() {
    currentPoints = [];
    editingId = null;
    setDrawing(false);
    redrawOverlay();
  }

  // Desabilita o canvas/desenho principal enquanto o popup de cadastro
  // automático está aberto (evita concorrência entre os dois fluxos de
  // desenho e ajuda a liberar CPU junto com a pausa da inferência).
  function setMainCanvasEnabled(enabled) {
    canvas.style.pointerEvents = enabled ? 'auto' : 'none';
    btnNewSpot.disabled = enabled ? drawing : true;
  }

  function redrawOverlay() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (currentPoints.length === 0) return;

    ctx.strokeStyle = '#FFCC00';
    ctx.fillStyle = '#FFCC00';
    ctx.lineWidth = 2;
    ctx.beginPath();
    currentPoints.forEach(([x, y], i) => {
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
    currentPoints.forEach(([x, y]) => {
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, 2 * Math.PI);
      ctx.fill();
    });
  }

  canvas.addEventListener('click', (ev) => {
    if (!drawing) return;
    const rect = canvas.getBoundingClientRect();
    const x = ((ev.clientX - rect.left) / rect.width) * canvas.width;
    const y = ((ev.clientY - rect.top) / rect.height) * canvas.height;
    currentPoints.push([x, y]);
    redrawOverlay();
  });

  btnNewSpot.addEventListener('click', () => {
    currentPoints = [];
    editingId = null;
    setDrawing(true);
    redrawOverlay();
  });

  btnCancelSpot.addEventListener('click', resetDrawState);

  btnFinishSpot.addEventListener('click', async () => {
    if (currentPoints.length < 3) {
      alert('Adicione pelo menos 3 pontos antes de concluir a vaga.');
      return;
    }
    const name = prompt('Nome da vaga:', editingId ? undefined : 'Vaga');
    if (!name) return;

    const payload = { name, points: currentPoints };
    if (editingId) {
      await fetch(`/api/spots/${editingId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
    } else {
      await fetch('/api/spots', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
    }
    resetDrawState();
    refreshSpots();
  });

  function startEditing(spot) {
    currentPoints = spot.points.map((p) => [p[0], p[1]]);
    editingId = spot.id;
    setDrawing(true);
    redrawOverlay();
  }

  async function removeSpot(spot) {
    if (!confirm(`Remover a vaga "${spot.name}"?`)) return;
    await fetch(`/api/spots/${spot.id}`, { method: 'DELETE' });
    refreshSpots();
  }

  // --- Stats + vagas list (real data from /api/spots) ---
  function animateBox(element) {
    element.style.transform = 'scale(1.05)';
    setTimeout(() => {
      element.style.transform = 'scale(1)';
    }, 200);
  }

  async function refreshSpots() {
    let spots;
    try {
      spots = await (await fetch('/api/spots')).json();
    } catch {
      return;
    }

    const total = spots.length;
    const occupied = spots.filter((s) => s.occupied).length;
    const free = total - occupied;
    const percent = total > 0 ? ((occupied / total) * 100).toFixed(1) : '0.0';

    const statsChanged = !lastStats
      || lastStats.total !== total
      || lastStats.occupied !== occupied
      || lastStats.percent !== percent;

    if (statsChanged) {
      statTotalVagas.textContent = total;
      statVagasLivres.textContent = free;
      statVagasOcupadas.textContent = occupied;
      statPercentOcupada.textContent = `${percent}%`;
      occupancyProgressBar.style.width = `${percent}%`;
      animateBox(vagasLivresBox);
      animateBox(vagasOcupadasBox);
      animateBox(percentBox);
      alertBadge.classList.toggle('status-alert-badge-active', occupied > 0);
      lastStats = { total, occupied, percent };
    }

    // Evita reconstruir a lista (e recriar ícones) quando nada mudou desde
    // o último poll - a maior parte dos ciclos não altera vaga nenhuma.
    const signature = JSON.stringify(spots.map((s) => [s.id, s.name, s.occupied])) + `|${searchQuery}`;
    if (signature === lastSpotsSignature) return;
    lastSpotsSignature = signature;

    spotsList.innerHTML = '';
    spots.forEach((spot) => {
      const li = document.createElement('li');
      li.className = 'spot-list-item';
      if (searchQuery && spot.name.toUpperCase().includes(searchQuery)) {
        li.classList.add('searched');
      }

      const nameSpan = document.createElement('span');
      nameSpan.className = 'spot-list-name';
      nameSpan.textContent = spot.name;

      const statusSpan = document.createElement('span');
      statusSpan.className = `spot-list-status ${spot.occupied ? 'occupied' : 'free'}`;
      statusSpan.textContent = spot.occupied ? 'OCUPADA' : 'LIVRE';

      const actions = document.createElement('span');
      actions.className = 'spot-list-actions';

      const editBtn = document.createElement('button');
      editBtn.title = 'Editar';
      editBtn.innerHTML = iconMarkup('pencil');
      editBtn.addEventListener('click', () => startEditing(spot));

      const delBtn = document.createElement('button');
      delBtn.title = 'Remover';
      delBtn.innerHTML = iconMarkup('trash-2');
      delBtn.addEventListener('click', () => removeSpot(spot));

      actions.appendChild(editBtn);
      actions.appendChild(delBtn);

      li.appendChild(nameSpan);
      li.appendChild(statusSpan);
      li.appendChild(actions);
      spotsList.appendChild(li);
    });
  }

  // --- Status polling (countdown) + sliders de qualidade/câmera ---
  let sliderDirty = false; // true enquanto o usuário está arrastando algum slider

  function syncSliders(settings, force) {
    if (settingsModal.open && !force) return; // não briga com o dedo do usuário
    if (sliderDirty && !force) return;

    sliderJpegQuality.value = settings.jpeg_quality;
    valJpegQuality.textContent = settings.jpeg_quality;

    sliderFps.value = settings.capture_fps;
    valFps.textContent = settings.capture_fps;

    sliderConfidence.value = settings.confidence_threshold;
    valConfidence.textContent = Number(settings.confidence_threshold).toFixed(2);

    const cc = settings.camera_controls || {};
    sliderBrightness.value = cc.Brightness ?? 0;
    valBrightness.textContent = Number(sliderBrightness.value).toFixed(2);
    sliderContrast.value = cc.Contrast ?? 1;
    valContrast.textContent = Number(sliderContrast.value).toFixed(2);
    sliderSaturation.value = cc.Saturation ?? 1;
    valSaturation.textContent = Number(sliderSaturation.value).toFixed(2);
    sliderSharpness.value = cc.Sharpness ?? 1;
    valSharpness.textContent = Number(sliderSharpness.value).toFixed(2);
  }

  async function refreshStatus() {
    let status;
    try {
      status = await (await fetch('/api/status')).json();
    } catch {
      statusOkBadge.classList.add('status-badge-offline');
      return;
    }
    statusOkBadge.classList.remove('status-badge-offline');
    countdownEl.textContent = status.seconds_remaining.toFixed(1);
    if (!intervalInputTouched) {
      intervalInput.value = status.interval;
    }
    syncSliders(status);
  }

  intervalInput.addEventListener('input', () => {
    intervalInputTouched = true;
  });

  btnApplyInterval.addEventListener('click', async () => {
    const seconds = parseFloat(intervalInput.value);
    if (!seconds || seconds <= 0) {
      alert('Informe um intervalo válido (em segundos).');
      return;
    }
    await fetch('/api/inference_interval', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ seconds }),
    });
    intervalInputTouched = false;
  });

  btnReloadSettings.addEventListener('click', async () => {
    const settings = await (await fetch('/api/settings/reload', { method: 'POST' })).json();
    settingsHint.textContent = 'Configurações recarregadas.';
    syncSliders(settings, true);
    setTimeout(() => (settingsHint.textContent = ''), 3000);
  });

  // --- Sliders: ajustam data/settings.json em runtime, sem editar o arquivo ---
  function debounce(fn, wait) {
    let timer;
    return (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => fn(...args), wait);
    };
  }

  const postSettings = debounce(async (partial) => {
    try {
      await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(partial),
      });
    } finally {
      sliderDirty = false;
    }
  }, 250);

  function bindSlider(slider, valueEl, format, buildPartial) {
    slider.addEventListener('input', () => {
      sliderDirty = true;
      valueEl.textContent = format(slider.value);
      postSettings(buildPartial(parseFloat(slider.value)));
    });
  }

  bindSlider(sliderJpegQuality, valJpegQuality, (v) => v, (v) => ({ jpeg_quality: Math.round(v) }));
  bindSlider(sliderFps, valFps, (v) => v, (v) => ({ capture_fps: Math.round(v) }));
  bindSlider(sliderConfidence, valConfidence, (v) => Number(v).toFixed(2), (v) => ({ confidence_threshold: v }));
  bindSlider(sliderBrightness, valBrightness, (v) => Number(v).toFixed(2), (v) => ({ camera_controls: { Brightness: v } }));
  bindSlider(sliderContrast, valContrast, (v) => Number(v).toFixed(2), (v) => ({ camera_controls: { Contrast: v } }));
  bindSlider(sliderSaturation, valSaturation, (v) => Number(v).toFixed(2), (v) => ({ camera_controls: { Saturation: v } }));
  bindSlider(sliderSharpness, valSharpness, (v) => Number(v).toFixed(2), (v) => ({ camera_controls: { Sharpness: v } }));

  // --- Cadastro automático de vagas ---
  // Fluxo: abre o popup (pausa a inferência do YOLO e desabilita o canvas
  // principal), o usuário marca a zona de detecção (manualmente ou pelas
  // âncoras ArUco), ajusta os parâmetros e roda a detecção de contornos
  // restrita a essa zona. Os candidatos encontrados podem ser revisados
  // (nome/seleção) e cadastrados via /api/spots, um a um.

  function initAutoDetectSliders() {
    sliderCannyLow.value = 50;
    valCannyLow.textContent = '50';
    sliderCannyHigh.value = 150;
    valCannyHigh.textContent = '150';
    sliderMinArea.value = 5000;
    valMinArea.textContent = '5000';
    sliderMaxArea.value = 100000;
    valMaxArea.textContent = '100000';
    sliderAnchorMargin.value = -1.5;
    valAnchorMargin.textContent = '-1.50';
  }

  sliderCannyLow.addEventListener('input', () => { valCannyLow.textContent = sliderCannyLow.value; });
  sliderCannyHigh.addEventListener('input', () => { valCannyHigh.textContent = sliderCannyHigh.value; });
  sliderMinArea.addEventListener('input', () => { valMinArea.textContent = sliderMinArea.value; });
  sliderMaxArea.addEventListener('input', () => { valMaxArea.textContent = sliderMaxArea.value; });
  sliderAnchorMargin.addEventListener('input', () => {
    valAnchorMargin.textContent = Number(sliderAnchorMargin.value).toFixed(2);
    if (autoZoneFromAnchors) pollAnchors(); // recalcula a zona com a nova margem na hora
  });

  function polygonArea(points) {
    let area = 0;
    for (let i = 0; i < points.length; i++) {
      const [x1, y1] = points[i];
      const [x2, y2] = points[(i + 1) % points.length];
      area += x1 * y2 - x2 * y1;
    }
    return Math.abs(area / 2);
  }

  function redrawAutoOverlay() {
    autoCtx.clearRect(0, 0, autoDetectOverlay.width, autoDetectOverlay.height);

    if (autoZonePoints.length > 0) {
      autoCtx.strokeStyle = '#FFCC00';
      autoCtx.fillStyle = '#FFCC00';
      autoCtx.lineWidth = 2;
      autoCtx.beginPath();
      autoZonePoints.forEach(([x, y], i) => {
        if (i === 0) autoCtx.moveTo(x, y);
        else autoCtx.lineTo(x, y);
      });
      if (autoZonePoints.length === 4) autoCtx.closePath();
      autoCtx.stroke();
      autoZonePoints.forEach(([x, y]) => {
        autoCtx.beginPath();
        autoCtx.arc(x, y, 4, 0, 2 * Math.PI);
        autoCtx.fill();
      });
    }

    autoCandidates.forEach((candidate) => {
      autoCtx.strokeStyle = candidate.selected ? '#10B981' : '#3B82F6';
      autoCtx.lineWidth = 2;
      autoCtx.beginPath();
      candidate.points.forEach(([x, y], i) => {
        if (i === 0) autoCtx.moveTo(x, y);
        else autoCtx.lineTo(x, y);
      });
      autoCtx.closePath();
      autoCtx.stroke();
    });

    // Âncoras ArUco detectadas no frame atual, para o usuário ver na hora
    // se alguma está faltando (fora de foco, tampada, iluminação ruim, etc).
    ANCHOR_IDS.forEach((id) => {
      const point = lastAnchors[id];
      if (!point) return;
      const [x, y] = point;
      autoCtx.fillStyle = ANCHOR_COLOR;
      autoCtx.strokeStyle = '#ffffff';
      autoCtx.lineWidth = 2;
      autoCtx.beginPath();
      autoCtx.arc(x, y, 7, 0, 2 * Math.PI);
      autoCtx.fill();
      autoCtx.stroke();
      autoCtx.font = 'bold 14px sans-serif';
      autoCtx.fillStyle = ANCHOR_COLOR;
      autoCtx.fillText(`#${id}`, x + 10, y - 10);
    });
  }

  function updateAutoZoneButtons() {
    btnResetZone.disabled = autoZonePoints.length === 0;
    btnRunAutoDetect.disabled = autoZonePoints.length !== 4;
    btnUseAnchors.disabled = !anchorsFound;
  }

  function updateAnchorStatus() {
    const foundIds = ANCHOR_IDS.filter((id) => lastAnchors[id]);
    const missingIds = ANCHOR_IDS.filter((id) => !lastAnchors[id]);
    autoAnchorStatus.textContent = missingIds.length === 0
      ? '4/4 âncoras detectadas.'
      : `${foundIds.length}/4 âncoras detectadas (faltando: ${missingIds.join(', ')}).`;
    autoAnchorStatus.classList.toggle('text-danger', missingIds.length > 0);
    autoAnchorStatus.classList.toggle('text-success', missingIds.length === 0);
  }

  autoDetectOverlay.addEventListener('click', (ev) => {
    if (!autoZoneDrawing) return;
    const rect = autoDetectOverlay.getBoundingClientRect();
    const x = ((ev.clientX - rect.left) / rect.width) * autoDetectOverlay.width;
    const y = ((ev.clientY - rect.top) / rect.height) * autoDetectOverlay.height;
    autoZonePoints.push([x, y]);
    if (autoZonePoints.length >= 4) {
      autoZoneDrawing = false;
      autoZoneFromAnchors = false;
      autoZoneHint.textContent = '';
      updateAutoZoneButtons();
    }
    redrawAutoOverlay();
  });

  btnAutoZoneStart.addEventListener('click', () => {
    autoZonePoints = [];
    autoZoneDrawing = true;
    autoZoneFromAnchors = false;
    autoZoneHint.textContent = 'Clique 4 pontos na imagem para marcar a zona de detecção.';
    updateAutoZoneButtons();
    redrawAutoOverlay();
  });

  btnResetZone.addEventListener('click', () => {
    autoZonePoints = [];
    autoZoneDrawing = false;
    autoZoneFromAnchors = false;
    autoCandidates = [];
    autoZoneHint.textContent = '';
    autoDetectRunHint.textContent = '';
    updateAutoZoneButtons();
    renderAutoCandidates();
    redrawAutoOverlay();
  });

  btnUseAnchors.addEventListener('click', async () => {
    await pollAnchors();
    if (anchorsFound) {
      autoZoneDrawing = false;
      autoZoneFromAnchors = true;
      autoZoneHint.textContent = 'Zona definida pelas âncoras.';
      updateAutoZoneButtons();
      redrawAutoOverlay();
    }
  });

  async function pollAnchors() {
    const margin = parseFloat(sliderAnchorMargin.value);
    try {
      const data = await (await fetch(`/api/auto_detect/anchors?margin=${margin}`)).json();
      anchorsFound = data.found;
      lastAnchors = data.anchors || {};
      updateAutoZoneButtons();
      updateAnchorStatus();
      if (autoZoneFromAnchors && data.found && data.zone) {
        autoZonePoints = data.zone;
      }
      redrawAutoOverlay();
    } catch { /* próximo poll tenta de novo */ }
  }

  btnRunAutoDetect.addEventListener('click', async () => {
    if (autoZonePoints.length !== 4) return;
    autoDetectRunHint.textContent = 'Detectando...';
    const body = {
      zone: autoZonePoints,
      canny_low: parseInt(sliderCannyLow.value, 10),
      canny_high: parseInt(sliderCannyHigh.value, 10),
      blur_kernel: 5,
      min_area: parseFloat(sliderMinArea.value),
      max_area: parseFloat(sliderMaxArea.value),
    };
    try {
      const data = await (await fetch('/api/auto_detect/contours', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })).json();
      autoCandidates = data.polygons.map((p, i) => ({
        points: p.points,
        selected: true,
        name: `Vaga ${i + 1}`,
      }));
      autoDetectRunHint.textContent = `${autoCandidates.length} vaga(s) encontrada(s).`;
      renderAutoCandidates();
      redrawAutoOverlay();
    } catch {
      autoDetectRunHint.textContent = 'Erro ao detectar. Tente novamente.';
    }
  });

  function updateAcceptButton() {
    btnAcceptAutoCandidates.disabled = !autoCandidates.some((c) => c.selected && c.name.trim());
  }

  function renderAutoCandidates() {
    autoDetectCandidates.innerHTML = '';
    autoCandidates.forEach((candidate) => {
      const row = document.createElement('div');
      row.className = 'auto-candidate-item';

      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = candidate.selected;
      checkbox.addEventListener('change', () => {
        candidate.selected = checkbox.checked;
        redrawAutoOverlay();
        updateAcceptButton();
      });

      const nameInput = document.createElement('input');
      nameInput.type = 'text';
      nameInput.value = candidate.name;
      nameInput.addEventListener('input', () => {
        candidate.name = nameInput.value;
        updateAcceptButton();
      });

      const area = document.createElement('span');
      area.className = 'candidate-area';
      area.textContent = `${Math.round(polygonArea(candidate.points))} px²`;

      row.appendChild(checkbox);
      row.appendChild(nameInput);
      row.appendChild(area);
      autoDetectCandidates.appendChild(row);
    });
    updateAcceptButton();
  }

  btnAcceptAutoCandidates.addEventListener('click', async () => {
    const selected = autoCandidates.filter((c) => c.selected && c.name.trim());
    for (const candidate of selected) {
      await fetch('/api/spots', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: candidate.name.trim(), points: candidate.points }),
      });
    }
    autoCandidates = [];
    renderAutoCandidates();
    redrawAutoOverlay();
    autoDetectRunHint.textContent = `${selected.length} vaga(s) cadastrada(s).`;
    refreshSpots();
  });

  // Duas tags <img src="/video_feed"> abertas ao mesmo tempo (a principal +
  // a do popup) competem pela mesma conexão/stream e a imagem chega
  // cortada/embaralhada na tela. Por isso, enquanto o popup está aberto, a
  // imagem principal fica pausada (src vazio) e só a do popup consome o
  // stream - restaurada ao fechar, exceto se o usuário já tinha pausado o
  // vídeo manualmente antes de abrir o popup.
  let mainStreamPausedByAutoDetect = false;

  function pauseMainStreamForAutoDetect() {
    toggleStreamBtn.disabled = true;
    if (streamPaused) return; // já estava pausado pelo usuário, nada a fazer
    mainStreamPausedByAutoDetect = true;
    video.src = '';
    toggleStreamBtn.querySelector('.btn-text').textContent = 'Retomar';
    streamIcon.innerHTML = ICONS['play'];
    liveBadge.style.visibility = 'hidden';
  }

  function resumeMainStreamAfterAutoDetect() {
    toggleStreamBtn.disabled = false;
    if (!mainStreamPausedByAutoDetect) return;
    mainStreamPausedByAutoDetect = false;
    video.src = '/video_feed';
    toggleStreamBtn.querySelector('.btn-text').textContent = 'Pausar';
    streamIcon.innerHTML = ICONS['pause'];
    liveBadge.style.visibility = 'visible';
  }

  async function openAutoDetectModal() {
    autoZonePoints = [];
    autoZoneDrawing = false;
    autoZoneFromAnchors = false;
    autoCandidates = [];
    anchorsFound = false;
    lastAnchors = {};
    autoZoneHint.textContent = '';
    autoDetectRunHint.textContent = '';
    autoAnchorStatus.textContent = 'Procurando âncoras...';
    autoAnchorStatus.classList.remove('text-danger', 'text-success');
    initAutoDetectSliders();
    renderAutoCandidates();
    updateAutoZoneButtons();

    if (cameraConfig) {
      autoDetectOverlay.width = cameraConfig.width;
      autoDetectOverlay.height = cameraConfig.height;
      document.getElementById('autoDetectViewport').style.aspectRatio = `${cameraConfig.width} / ${cameraConfig.height}`;
    }
    redrawAutoOverlay();

    setMainCanvasEnabled(false);
    pauseMainStreamForAutoDetect();
    autoDetectVideo.src = '/video_feed';
    try {
      await fetch('/api/auto_detect/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active: true }),
      });
    } catch { /* o popup ainda funciona, só sem pausar a inferência */ }

    autoDetectModal.showModal();
    pollAnchors();
    anchorPollTimer = setInterval(pollAnchors, 1500);
  }

  async function closeAutoDetectModal() {
    autoDetectModal.close();
    autoDetectVideo.src = '';
    if (anchorPollTimer) {
      clearInterval(anchorPollTimer);
      anchorPollTimer = null;
    }
    setMainCanvasEnabled(true);
    resumeMainStreamAfterAutoDetect();
    try {
      await fetch('/api/auto_detect/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active: false }),
      });
    } catch { /* não crítico: a inferência retoma sozinha no próximo reload */ }
  }

  btnAutoDetect.addEventListener('click', openAutoDetectModal);
  closeAutoDetectModalBtn.addEventListener('click', closeAutoDetectModal);
  closeAutoDetectModalFooterBtn.addEventListener('click', closeAutoDetectModal);

  // --- Pause/resume the live MJPEG stream ---
  toggleStreamBtn.addEventListener('click', () => {
    streamPaused = !streamPaused;

    if (streamPaused) {
      video.src = '';
      toggleStreamBtn.querySelector('.btn-text').textContent = 'Retomar';
      streamIcon.innerHTML = ICONS['play'];
      liveBadge.style.visibility = 'hidden';
    } else {
      video.src = '/video_feed';
      toggleStreamBtn.querySelector('.btn-text').textContent = 'Pausar';
      streamIcon.innerHTML = ICONS['pause'];
      liveBadge.style.visibility = 'visible';
    }
  });

  // --- Search: highlight matching vagas in the list ---
  spotSearchInput.addEventListener('input', (e) => {
    searchQuery = e.target.value.trim().toUpperCase();
    document.querySelectorAll('.spot-list-item').forEach((li) => {
      const name = li.querySelector('.spot-list-name').textContent.toUpperCase();
      li.classList.toggle('searched', searchQuery !== '' && name.includes(searchQuery));
    });
  });

  // --- Modals ---
  helpBtn.addEventListener('click', () => helpModal.showModal());
  closeModalBtn.addEventListener('click', () => helpModal.close());
  closeModalFooterBtn.addEventListener('click', () => helpModal.close());

  openSettingsBtn.addEventListener('click', async () => {
    try {
      const status = await (await fetch('/api/status')).json();
      syncSliders(status, true);
    } catch { /* mantém os últimos valores conhecidos */ }
    settingsModal.showModal();
  });
  closeSettingsModalBtn.addEventListener('click', () => settingsModal.close());
  closeSettingsModalFooterBtn.addEventListener('click', () => settingsModal.close());

  // --- Back to top ---
  backTopBtn.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  init();
});
