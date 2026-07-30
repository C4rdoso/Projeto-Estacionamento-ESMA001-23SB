"""Configuração central do projeto (resolução da câmera, modelo, limiares)."""
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent

DATA_DIR = BASE_DIR / "data"
SPOTS_FILE = DATA_DIR / "spots.json"
SETTINGS_FILE = DATA_DIR / "settings.json"

MODELS_DIR = BASE_DIR / "models"
MODEL_PATH = MODELS_DIR / "yolov8n.pt"

# 800x600: medido ~26 fps de captura+encode no Pi 4 (bem acima do
# capture_fps configurado por padrão em settings.py), com boa nitidez.
FRAME_WIDTH = 800
FRAME_HEIGHT = 800

# IDs das classes COCO usadas pelo YOLOv8 para veículos.
VEHICLE_CLASS_IDS = [0, 2, 3, 5, 7]  # car, motorcycle, bus, truck

# Intervalo padrão entre inferências (segundos). Pode ser alterado em tempo
# de execução pela tela (POST /api/inference_interval). A captura de vídeo
# continua em tempo real (capture_fps em settings.json) independente desse
# intervalo — só a inferência do YOLO roda a cada ciclo.
INFERENCE_INTERVAL_SECONDS = 5.0
INFERENCE_INTERVAL_MIN_SECONDS = 0.5
