"""Thread de captura contínua + inferência periódica.

A câmera é capturada e re-anotada em tempo real, a uma taxa alta
(settings.capture_fps), para que o vídeo no /video_feed pareça ao vivo. A
inferência do YOLO (cara, computacionalmente) roda só a cada X segundos
(intervalo configurável pela tela) — entre um ciclo e outro, os frames ao
vivo continuam sendo anotados com o resultado da última inferência.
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
BOX_COLOR = (0, 255, 0)  # amarelo (BGR)


class DetectionWorker:
    def __init__(self, spot_store: SpotStore, settings_store: SettingsStore):
        self._spot_store = spot_store
        self._settings_store = settings_store
        self._camera = Camera()
        self._detector = VehicleDetector()

        self._lock = threading.Lock()
        self._latest_jpeg = None
        self._latest_statuses = {}
        self._latest_raw_frame = None
        self._last_boxes = []
        self._interval = config.INFERENCE_INTERVAL_SECONDS
        self._last_inference_ts = 0.0  # força a 1ª inferência já no primeiro frame
        self._inference_enabled = True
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

    def update_settings(self, partial: dict) -> dict:
        """Aplica e persiste uma atualização parcial (sliders da tela de
        configurações), sem precisar editar data/settings.json na mão."""
        settings = self._settings_store.update(partial)
        self._apply_settings(settings)
        return settings

    def _apply_settings(self, settings: dict):
        self._detector.confidence = settings["confidence_threshold"]
        self._jpeg_quality = settings["jpeg_quality"]
        self._capture_fps = settings["capture_fps"]
        self._camera.apply_controls(settings.get("camera_controls", {}))

    def get_capture_fps(self) -> float:
        return self._capture_fps

    # --- cadastro automático de vagas: pausa a inferência (economiza CPU
    # enquanto o popup está aberto) e expõe o frame bruto (sem anotações)
    # usado pela detecção de âncoras/contornos ---

    def set_inference_enabled(self, enabled: bool):
        with self._lock:
            self._inference_enabled = enabled

    def is_inference_enabled(self) -> bool:
        with self._lock:
            return self._inference_enabled

    def get_latest_raw_frame(self):
        with self._lock:
            return None if self._latest_raw_frame is None else self._latest_raw_frame.copy()

    # --- loop principal: captura ao vivo, inferência periódica ---

    def _run(self):
        while not self._stop:
            loop_start = time.time()
            frame = self._camera.capture_frame()
            frame = cv2.rotate(frame, cv2.ROTATE_90_COUNTERCLOCKWISE)

            with self._lock:
                self._latest_raw_frame = frame

            if self._inference_enabled and self.seconds_remaining() <= 0:
                self._last_boxes = self._detector.detect(frame)
                with self._lock:
                    self._last_inference_ts = time.time()

            spots = self._spot_store.list()
            annotated, statuses = self._annotate(frame, self._last_boxes, spots)

            ok, jpeg = cv2.imencode(
                ".jpg", annotated, [cv2.IMWRITE_JPEG_QUALITY, self._jpeg_quality]
            )
            if ok:
                with self._lock:
                    self._latest_jpeg = jpeg.tobytes()
                    self._latest_statuses = statuses

            min_frame_interval = 1.0 / self._capture_fps
            elapsed = time.time() - loop_start
            if elapsed < min_frame_interval:
                time.sleep(min_frame_interval - elapsed)

    def _annotate(self, frame: np.ndarray, boxes, spots):
        annotated = frame.copy()
        statuses = {spot["id"]: False for spot in spots}

        for x1, y1, x2, y2, conf, cls_id in boxes:
            cv2.rectangle(
                annotated, (int(x1), int(y1)), (int(x2), int(y2)), BOX_COLOR, 1
            )
            score_origin = (int(x1), max(int(y1) - 4, 10))
            self._draw_text(annotated, f"{conf:.2f}", pos=score_origin, font_scale=1, font_thickness=1, text_color=(255, 255, 255))
            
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
            
    def _draw_text(
        self,
        img,
        text,
        font=cv2.FONT_HERSHEY_PLAIN,
        pos=(0, 0),
        font_scale=3,
        font_thickness=2,
        text_color=(0, 255, 0),
        text_color_bg=(0, 0, 0),
    ):
        x, y = pos
        text_size, _ = cv2.getTextSize(
            text, font, font_scale, font_thickness
        )
        text_w, text_h = text_size
    
        cv2.rectangle(
            img,
            pos,
            (x + text_w, y + text_h),
            text_color_bg,
            -1,
        )
    
        cv2.putText(
            img,
            text,
            (x, y + text_h + font_scale - 1),
            font,
            font_scale,
            text_color,
            font_thickness,
        )
    
        return text_size
    
