"""Configuração central do projeto (resolução da câmera, modelo, limiares)."""
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent

DATA_DIR = BASE_DIR / "data"
SPOTS_FILE = DATA_DIR / "spots.json"

MODELS_DIR = BASE_DIR / "models"
MODEL_PATH = MODELS_DIR / "yolov8n.pt"

FRAME_WIDTH = 640
FRAME_HEIGHT = 480

# IDs das classes COCO usadas pelo YOLOv8 para veículos.
VEHICLE_CLASS_IDS = [2, 3, 5, 7]  # car, motorcycle, bus, truck

CONFIDENCE_THRESHOLD = 0.4
JPEG_QUALITY = 80

# Limita quantos ciclos de captura+inferência rodam por segundo (o Pi 4 é limitado).
INFERENCE_FPS_LIMIT = 5
# Taxa de envio de frames no stream MJPEG para o navegador.
STREAM_FPS = 10
