"""Thread de captura+inferência periódica: câmera -> YOLO -> anotação -> JPEG.

A inferência roda a um intervalo configurável (padrão 5s, ajustável em tempo
de execução pela tela). Entre um ciclo e outro, o /video_feed reenvia o
último JPEG já anotado — a imagem só muda de fato quando um novo ciclo
termina.
"""
import threading
import time

import cv2
import numpy as np

from . import config
from .camera import Camera
from .detector import VehicleDetector
from .settings import SettingsStore
from .spots import SpotStore, point_in_polygon

OCCUPIED_COLOR = (0, 0, 255)  # vermelho (BGR)
FREE_COLOR = (0, 255, 0)  # verde (BGR)
BOX_COLOR = (0, 255, 255)  # amarelo (BGR)


class DetectionWorker:
    def __init__(self, spot_store: SpotStore, settings_store: SettingsStore):
        self._spot_store = spot_store
        self._settings_store = settings_store
        self._camera = Camera()
        self._detector = VehicleDetector()

        self._lock = threading.Lock()
        self._latest_jpeg = None
        self._latest_statuses = {}
        self._interval = config.INFERENCE_INTERVAL_SECONDS
        self._last_inference_ts = time.time()
        self._stop = False

        self._apply_settings(self._settings_store.get())
        self._thread = threading.Thread(target=self._run, daemon=True)

    def start(self):
        self._thread.start()

    def stop(self):
        self._stop = True
        self._thread.join(timeout=2)
        self._camera.close()

    # --- intervalo de inferência (parametrizado pela tela) ---

    def set_interval(self, seconds: float):
        with self._lock:
            self._interval = max(config.INFERENCE_INTERVAL_MIN_SECONDS, float(seconds))

    def get_interval(self) -> float:
        with self._lock:
            return self._interval

    def seconds_remaining(self) -> float:
        with self._lock:
            interval = self._interval
            last = self._last_inference_ts
        return max(0.0, interval - (time.time() - last))

    # --- configurações de câmera/inferência recarregáveis via JSON ---

    def reload_settings(self) -> dict:
        settings = self._settings_store.reload()
        self._apply_settings(settings)
        return settings

    def _apply_settings(self, settings: dict):
        self._detector.confidence = settings["confidence_threshold"]
        self._jpeg_quality = settings["jpeg_quality"]
        self._camera.apply_controls(settings.get("camera_controls", {}))

    # --- loop principal ---

    def _run(self):
        while not self._stop:
            frame = self._camera.capture_frame()
            boxes = self._detector.detect(frame)
            spots = self._spot_store.list()
            annotated, statuses = self._annotate(frame, boxes, spots)

            ok, jpeg = cv2.imencode(
                ".jpg", annotated, [cv2.IMWRITE_JPEG_QUALITY, self._jpeg_quality]
            )
            if ok:
                with self._lock:
                    self._latest_jpeg = jpeg.tobytes()
                    self._latest_statuses = statuses
                    self._last_inference_ts = time.time()

            # Aguarda o próximo ciclo em pequenos passos, para responder logo
            # a mudanças de intervalo ou a um stop() pedido nesse meio tempo.
            while not self._stop:
                remaining = self.seconds_remaining()
                if remaining <= 0:
                    break
                time.sleep(min(remaining, 0.2))

    def _annotate(self, frame: np.ndarray, boxes, spots):
        annotated = frame.copy()
        statuses = {spot["id"]: False for spot in spots}

        for x1, y1, x2, y2, conf, cls_id in boxes:
            cv2.rectangle(
                annotated, (int(x1), int(y1)), (int(x2), int(y2)), BOX_COLOR, 2
            )
            cx, cy = (x1 + x2) / 2, (y1 + y2) / 2
            for spot in spots:
                if point_in_polygon(cx, cy, spot["points"]):
                    statuses[spot["id"]] = True

        for spot in spots:
            occupied = statuses.get(spot["id"], False)
            color = OCCUPIED_COLOR if occupied else FREE_COLOR
            pts = np.array(spot["points"], dtype=np.int32)
            cv2.polylines(annotated, [pts], isClosed=True, color=color, thickness=2)
            label = f'{spot["name"]}: {"OCUPADA" if occupied else "LIVRE"}'
            origin = (int(pts[0][0]), max(int(pts[0][1]) - 8, 12))
            cv2.putText(
                annotated, label, origin, cv2.FONT_HERSHEY_SIMPLEX, 0.5, color, 1
            )

        return annotated, statuses

    def latest_jpeg(self):
        with self._lock:
            return self._latest_jpeg

    def latest_statuses(self):
        with self._lock:
            return dict(self._latest_statuses)
