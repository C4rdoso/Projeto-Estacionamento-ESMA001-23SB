"""Configuração central do projeto (resolução da câmera, modelo, limiares)."""
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent

DATA_DIR = BASE_DIR / "data"
SPOTS_FILE = DATA_DIR / "spots.json"
SETTINGS_FILE = DATA_DIR / "settings.json"

MODELS_DIR = BASE_DIR / "models"
MODEL_PATH = MODELS_DIR / "yolov8n.pt"

FRAME_WIDTH = 640
FRAME_HEIGHT = 480

# IDs das classes COCO usadas pelo YOLOv8 para veículos.
VEHICLE_CLASS_IDS = [2, 3, 5, 7]  # car, motorcycle, bus, truck

# Intervalo padrão entre inferências (segundos). Pode ser alterado em tempo
# de execução pela tela (POST /api/inference_interval).
INFERENCE_INTERVAL_SECONDS = 5.0
INFERENCE_INTERVAL_MIN_SECONDS = 0.5

# Taxa de envio de frames no stream MJPEG para o navegador (a imagem só muda
# de fato a cada ciclo de inferência, isto apenas controla o reenvio do
# último JPEG já pronto).
STREAM_FPS = 5
