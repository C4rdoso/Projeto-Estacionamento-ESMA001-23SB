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

  // --- State ---
  let drawing = false;
  let editingId = null;
  let currentPoints = [];
  let intervalInputTouched = false;
  let streamPaused = false;
  let searchQuery = '';
  let lastSpotsSignature = null;
  let lastStats = null;

  // --- Init: size video/canvas to the real camera resolution ---
  async function init() {
    const cfg = await (await fetch('/api/config')).json();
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
