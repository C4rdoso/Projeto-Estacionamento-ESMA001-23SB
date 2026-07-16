"""Detecção de veículos usando YOLOv8n (CPU only) via ultralytics."""
from ultralytics import YOLO

from . import config


class VehicleDetector:
    def __init__(
        self,
        model_path=config.MODEL_PATH,
        confidence: float = config.CONFIDENCE_THRESHOLD,
        class_ids=config.VEHICLE_CLASS_IDS,
    ):
        config.MODELS_DIR.mkdir(parents=True, exist_ok=True)
        self.model = YOLO(str(model_path))
        self.confidence = confidence
        self.class_ids = list(class_ids)

    def detect(self, frame_bgr):
        """Retorna uma lista de (x1, y1, x2, y2, confidence, class_id) para cada veículo."""
        results = self.model.predict(
            frame_bgr,
            conf=self.confidence,
            classes=self.class_ids,
            device="cpu",
            verbose=False,
        )
        boxes = []
        for result in results:
            for box in result.boxes:
                x1, y1, x2, y2 = box.xyxy[0].tolist()
                conf = float(box.conf[0])
                cls_id = int(box.cls[0])
                boxes.append((x1, y1, x2, y2, conf, cls_id))
        return boxes
