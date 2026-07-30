/**
 * Estacione Fácil UFABC - Client Controller
 * O vídeo em /video_feed já vem anotado pelo backend (polígonos das vagas
 * coloridos por status + caixas de detecção). Este script cuida de:
 *  - overlay interativo (canvas) para desenhar/editar polígonos de vagas
 *  - estatísticas e lista de vagas cadastradas (via /api/spots e /api/status)
 *  - controles do rodapé (pausar vídeo, configurações, busca, ajuda)
 */

document.addEventListener('DOMContentLoaded', () => {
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
  const settingsView = document.getElementById('settings-view');

  // --- State ---
  let drawing = false;
  let editingId = null;
  let currentPoints = [];
  let intervalInputTouched = false;
  let streamPaused = false;
  let searchQuery = '';

  // --- Init: size video/canvas to the real camera resolution ---
  async function init() {
    const cfg = await (await fetch('/api/config')).json();
    canvas.width = cfg.width;
    canvas.height = cfg.height;
    cameraViewport.style.aspectRatio = `${cfg.width} / ${cfg.height}`;
    cameraResolution.textContent = `UFABC CAM-01 • ${cfg.width}x${cfg.height}`;

    refreshSpots();
    setInterval(refreshSpots, 1000);

    refreshStatus();
    setInterval(refreshStatus, 500);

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

    statTotalVagas.textContent = total;
    statVagasLivres.textContent = free;
    statVagasOcupadas.textContent = occupied;
    statPercentOcupada.textContent = `${percent}%`;
    occupancyProgressBar.style.width = `${percent}%`;
    animateBox(vagasLivresBox);
    animateBox(vagasOcupadasBox);
    animateBox(percentBox);

    alertBadge.classList.toggle('status-alert-badge-active', occupied > 0);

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
      editBtn.innerHTML = '<i data-lucide="pencil"></i>';
      editBtn.addEventListener('click', () => startEditing(spot));

      const delBtn = document.createElement('button');
      delBtn.title = 'Remover';
      delBtn.innerHTML = '<i data-lucide="trash-2"></i>';
      delBtn.addEventListener('click', () => removeSpot(spot));

      actions.appendChild(editBtn);
      actions.appendChild(delBtn);

      li.appendChild(nameSpan);
      li.appendChild(statusSpan);
      li.appendChild(actions);
      spotsList.appendChild(li);
    });

    if (window.lucide) lucide.createIcons();
  }

  // --- Status polling (countdown + settings snapshot) ---
  function renderSettings(settings) {
    settingsView.innerHTML = '';
    const entries = [
      ['Qualidade JPEG', settings.jpeg_quality],
      ['Limiar de confiança', settings.confidence_threshold],
      ['Taxa de captura (fps)', settings.capture_fps],
      ['Controles de câmera', JSON.stringify(settings.camera_controls)],
    ];
    entries.forEach(([label, value]) => {
      const li = document.createElement('li');
      li.textContent = `${label}: ${value}`;
      settingsView.appendChild(li);
    });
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
    renderSettings(status);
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
    renderSettings(settings);
    setTimeout(() => (settingsHint.textContent = ''), 3000);
  });

  // --- Pause/resume the live MJPEG stream ---
  toggleStreamBtn.addEventListener('click', () => {
    streamPaused = !streamPaused;

    if (streamPaused) {
      video.src = '';
      toggleStreamBtn.querySelector('.btn-text').textContent = 'Retomar';
      streamIcon.setAttribute('data-lucide', 'play');
      liveBadge.style.visibility = 'hidden';
    } else {
      video.src = '/video_feed';
      toggleStreamBtn.querySelector('.btn-text').textContent = 'Pausar';
      streamIcon.setAttribute('data-lucide', 'pause');
      liveBadge.style.visibility = 'visible';
    }

    if (window.lucide) lucide.createIcons();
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

  openSettingsBtn.addEventListener('click', () => settingsModal.showModal());
  closeSettingsModalBtn.addEventListener('click', () => settingsModal.close());
  closeSettingsModalFooterBtn.addEventListener('click', () => settingsModal.close());

  // --- Back to top ---
  backTopBtn.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  init();
});
