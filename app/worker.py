"""Thread de captura contínua: câmera -> YOLO -> anotação -> JPEG compartilhado.

Roda em uma única thread para que múltiplos clientes HTTP conectados ao
/video_feed compartilhem o mesmo frame anotado, em vez de disparar uma
inferência YOLO por cliente.
"""
import threading
import time

import cv2
import numpy as np

from . import config
from .camera import Camera
from .detector import VehicleDetector
from .spots import SpotStore, point_in_polygon

OCCUPIED_COLOR = (0, 0, 255)  # vermelho (BGR)
FREE_COLOR = (0, 255, 0)  # verde (BGR)
BOX_COLOR = (0, 255, 255)  # amarelo (BGR)


class DetectionWorker:
    def __init__(self, spot_store: SpotStore):
        self._spot_store = spot_store
        self._camera = Camera()
        self._detector = VehicleDetector()
        self._lock = threading.Lock()
        self._latest_jpeg = None
        self._latest_statuses = {}
        self._stop = False
        self._thread = threading.Thread(target=self._run, daemon=True)

    def start(self):
        self._thread.start()

    def stop(self):
        self._stop = True
        self._thread.join(timeout=2)
        self._camera.close()

    def _run(self):
        min_interval = 1.0 / config.INFERENCE_FPS_LIMIT
        while not self._stop:
            start = time.time()
            frame = self._camera.capture_frame()
            boxes = self._detector.detect(frame)
            spots = self._spot_store.list()
            annotated, statuses = self._annotate(frame, boxes, spots)

            ok, jpeg = cv2.imencode(
                ".jpg", annotated, [cv2.IMWRITE_JPEG_QUALITY, config.JPEG_QUALITY]
            )
            if ok:
                with self._lock:
                    self._latest_jpeg = jpeg.tobytes()
                    self._latest_statuses = statuses

            elapsed = time.time() - start
            if elapsed < min_interval:
                time.sleep(min_interval - elapsed)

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
