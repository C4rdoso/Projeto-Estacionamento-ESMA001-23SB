"""Captura de frames da câmera CSI da Raspberry Pi via picamera2."""
from picamera2 import Picamera2

from . import config


class Camera:
    def __init__(self, width: int = config.FRAME_WIDTH, height: int = config.FRAME_HEIGHT):
        self._picam2 = Picamera2()
        # Pegadinha do picamera2: o formato "RGB888" na verdade entrega os
        # bytes em ordem B, G, R — que é exatamente o que o OpenCV espera.
        # Pedir "BGR888" daria ordem R, G, B (errado para uso com cv2/YOLO).
        video_config = self._picam2.create_video_configuration(
            main={"size": (width, height), "format": "RGB888"}
        )
        self._picam2.configure(video_config)
        self._picam2.start()

    def capture_frame(self):
        """Retorna um frame BGR (numpy array) pronto para uso com OpenCV/YOLO."""
        return self._picam2.capture_array("main")

    def apply_controls(self, controls: dict):
        """Aplica controles de imagem (Brightness, Contrast, Saturation, ...)
        em tempo real, sem precisar reconfigurar/reiniciar o stream."""
        if controls:
            self._picam2.set_controls(controls)

    def close(self):
        self._picam2.stop()
        self._picam2.close()
