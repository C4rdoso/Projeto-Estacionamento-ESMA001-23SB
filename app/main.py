"""API FastAPI do estacionamento automático."""
import asyncio
import threading
import time
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles

from . import config
from .auto_detector import AutoSpotDetector
from .models import AutoDetectContoursIn, AutoDetectSessionIn, IntervalIn, SettingsIn, Spot, SpotIn
from .settings import SettingsStore
from .spots import SpotStore
from .worker import DetectionWorker

spot_store = SpotStore()
settings_store = SettingsStore()
auto_detector = AutoSpotDetector()
worker: DetectionWorker | None = None
_shutdown_event = threading.Event()


@asynccontextmanager
async def lifespan(app: FastAPI):
    global worker
    worker = DetectionWorker(spot_store, settings_store)
    worker.start()
    yield
    # Sinaliza para o generator do /video_feed parar de vez, senão uma
    # conexão de streaming aberta impede o shutdown limpo.
    _shutdown_event.set()
    worker.stop()


app = FastAPI(title="Estacionamento Automático", lifespan=lifespan)
app.mount("/static", StaticFiles(directory=str(config.BASE_DIR / "app" / "static")), name="static")


@app.get("/")
async def index():
    return FileResponse(str(config.BASE_DIR / "app" / "static" / "index.html"))


@app.get("/api/config")
async def get_config():
    return {"width": config.FRAME_WIDTH, "height": config.FRAME_HEIGHT}


@app.get("/api/spots", response_model=list[Spot])
async def list_spots():
    statuses = worker.latest_statuses() if worker else {}
    return [
        Spot(id=s["id"], name=s["name"], points=s["points"], occupied=statuses.get(s["id"], False))
        for s in spot_store.list()
    ]


@app.post("/api/spots", response_model=Spot)
async def create_spot(spot_in: SpotIn):
    spot = spot_store.create(spot_in.name, spot_in.points)
    return Spot(**spot, occupied=False)


@app.put("/api/spots/{spot_id}", response_model=Spot)
async def update_spot(spot_id: str, spot_in: SpotIn):
    spot = spot_store.update(spot_id, spot_in.name, spot_in.points)
    if spot is None:
        raise HTTPException(status_code=404, detail="Vaga não encontrada")
    return Spot(**spot, occupied=False)


@app.delete("/api/spots/{spot_id}")
async def delete_spot(spot_id: str):
    if not spot_store.delete(spot_id):
        raise HTTPException(status_code=404, detail="Vaga não encontrada")
    return {"deleted": spot_id}


@app.get("/api/status")
async def get_status():
    """Estado da inferência (intervalo, contagem regressiva) e settings atuais."""
    settings = settings_store.get()
    return {
        "interval": worker.get_interval() if worker else config.INFERENCE_INTERVAL_SECONDS,
        "seconds_remaining": worker.seconds_remaining() if worker else 0.0,
        "confidence_threshold": settings["confidence_threshold"],
        "jpeg_quality": settings["jpeg_quality"],
        "capture_fps": settings["capture_fps"],
        "camera_controls": settings["camera_controls"],
    }


@app.post("/api/inference_interval")
async def set_inference_interval(interval_in: IntervalIn):
    if worker is None:
        raise HTTPException(status_code=503, detail="Worker ainda não iniciado")
    worker.set_interval(interval_in.seconds)
    return {"interval": worker.get_interval()}


@app.post("/api/settings/reload")
async def reload_settings():
    """Relê data/settings.json do disco e aplica na câmera/detector imediatamente."""
    if worker is None:
        raise HTTPException(status_code=503, detail="Worker ainda não iniciado")
    return worker.reload_settings()


@app.post("/api/settings")
async def update_settings(settings_in: SettingsIn):
    """Atualiza settings (sliders da tela), persiste em data/settings.json e
    aplica na câmera/detector imediatamente — sem editar o JSON na mão."""
    if worker is None:
        raise HTTPException(status_code=503, detail="Worker ainda não iniciado")
    partial = settings_in.model_dump(exclude_none=True)
    return worker.update_settings(partial)


@app.post("/api/auto_detect/session")
async def set_auto_detect_session(session_in: AutoDetectSessionIn):
    """Liga/desliga o modo de cadastro automático: enquanto ativo, pausa a
    inferência do YOLO (o vídeo ao vivo continua) para liberar CPU para a
    detecção de âncoras/contornos rodando no popup."""
    if worker is None:
        raise HTTPException(status_code=503, detail="Worker ainda não iniciado")
    worker.set_inference_enabled(not session_in.active)
    return {"active": session_in.active}


@app.get("/api/auto_detect/anchors")
async def get_auto_detect_anchors(margin: float = -1.5):
    """Detecta as 4 âncoras ArUco (ids 0-3) no frame atual e calcula a zona
    de detecção correspondente, deslocada pela margem informada."""
    if worker is None:
        raise HTTPException(status_code=503, detail="Worker ainda não iniciado")
    frame = worker.get_latest_raw_frame()
    if frame is None:
        raise HTTPException(status_code=503, detail="Frame ainda não disponível")
    # Roda em threadpool: é CPU-bound (ArUco) e bloquear o event loop aqui
    # travaria o /video_feed (e qualquer outra rota) enquanto processa.
    found, anchors, zone = await run_in_threadpool(auto_detector.detect_anchors, frame, margin)
    return {
        "found": found,
        "anchors": {str(marker_id): list(point) for marker_id, point in anchors.items()},
        "zone": zone,
    }


@app.post("/api/auto_detect/contours")
async def run_auto_detect_contours(body: AutoDetectContoursIn):
    """Roda a detecção de contornos (Canny + convex hull) restrita à zona
    enviada, retornando os polígonos candidatos a vaga."""
    if worker is None:
        raise HTTPException(status_code=503, detail="Worker ainda não iniciado")
    frame = worker.get_latest_raw_frame()
    if frame is None:
        raise HTTPException(status_code=503, detail="Frame ainda não disponível")
    # Idem: Canny + contornos é CPU-bound, roda em threadpool para não travar
    # o event loop (e, com ele, o streaming de vídeo) enquanto processa.
    polygons = await run_in_threadpool(
        auto_detector.detect_contours,
        frame, body.zone, body.canny_low, body.canny_high,
        body.blur_kernel, body.min_area, body.max_area,
    )
    return {"polygons": [{"points": p} for p in polygons]}


async def _mjpeg_generator(request: Request):
    """Generator assíncrono (não bloqueia o event loop com time.sleep) que
    verifica a cada iteração se o cliente (a tag <img>) ainda está conectado
    — sem isso, ao trocar/pausar o src do <img> (ex.: abrir/fechar o popup de
    cadastro automático) a conexão antiga nunca era percebida como encerrada
    e ficava presa rodando para sempre, disputando recursos com a próxima
    conexão até o vídeo travar de vez (só resolvia com F5)."""
    boundary = b"frame"
    while not _shutdown_event.is_set():
        if await request.is_disconnected():
            break
        start = time.time()
        jpeg = worker.latest_jpeg() if worker else None
        if jpeg is not None:
            yield (
                b"--" + boundary + b"\r\n"
                b"Content-Type: image/jpeg\r\n"
                b"Content-Length: " + str(len(jpeg)).encode() + b"\r\n\r\n"
                + jpeg + b"\r\n"
            )
        min_interval = 1.0 / (worker.get_capture_fps() if worker else 10)
        elapsed = time.time() - start
        if elapsed < min_interval:
            await asyncio.sleep(min_interval - elapsed)


@app.get("/video_feed")
async def video_feed(request: Request):
    return StreamingResponse(
        _mjpeg_generator(request),
        media_type="multipart/x-mixed-replace; boundary=frame",
    )
