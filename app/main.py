"""API FastAPI do estacionamento automático."""
import threading
import time
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles

from . import config
from .models import IntervalIn, SettingsIn, Spot, SpotIn
from .settings import SettingsStore
from .spots import SpotStore
from .worker import DetectionWorker

spot_store = SpotStore()
settings_store = SettingsStore()
worker: DetectionWorker | None = None
_shutdown_event = threading.Event()


@asynccontextmanager
async def lifespan(app: FastAPI):
    global worker
    worker = DetectionWorker(spot_store, settings_store)
    worker.start()
    yield
    # Sinaliza para o generator do /video_feed (rodando em threadpool) parar
    # de vez, senão uma conexão de streaming aberta impede o shutdown limpo.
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


def _mjpeg_generator():
    boundary = b"frame"
    while not _shutdown_event.is_set():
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
            time.sleep(min_interval - elapsed)


@app.get("/video_feed")
async def video_feed():
    return StreamingResponse(
        _mjpeg_generator(),
        media_type="multipart/x-mixed-replace; boundary=frame",
    )
