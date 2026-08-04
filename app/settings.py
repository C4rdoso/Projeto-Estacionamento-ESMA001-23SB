"""Parâmetros de qualidade de câmera/inferência, lidos de data/settings.json.

Esses valores podem ser editados manualmente no arquivo e recarregados em
tempo de execução (sem reiniciar o servidor) através do botão na tela /
POST /api/settings/reload.
"""
import json
import threading

from . import config

DEFAULT_SETTINGS = {
    "jpeg_quality": 90,
    "confidence_threshold": 0.4,
    # Taxa de captura/anotação/envio do vídeo ao vivo (independente do
    # intervalo de inferência). Medido ~26 fps de captura+encode a 1280x720
    # no Pi 4; 20 deixa alguma folga de CPU para os ciclos de inferência.
    "capture_fps": 20,
    "camera_controls": {
        "Brightness": 0.0,
        "Contrast": 1.0,
        "Saturation": 1.0,
        "Sharpness": 1.0,
    },
}


class SettingsStore:
    def __init__(self, path=config.SETTINGS_FILE):
        self._path = path
        self._lock = threading.Lock()
        self._settings = self._load()

    def _load(self) -> dict:
        if not self._path.exists():
            self._path.parent.mkdir(parents=True, exist_ok=True)
            with self._path.open("w", encoding="utf-8") as f:
                json.dump(DEFAULT_SETTINGS, f, indent=2, ensure_ascii=False)
            return dict(DEFAULT_SETTINGS)

        with self._path.open("r", encoding="utf-8") as f:
            data = json.load(f)

        merged = json.loads(json.dumps(DEFAULT_SETTINGS))  # cópia profunda
        merged.update(data)
        return merged

    def get(self) -> dict:
        with self._lock:
            return dict(self._settings)

    def reload(self) -> dict:
        """Relê o arquivo do disco e retorna os novos valores."""
        with self._lock:
            self._settings = self._load()
            return dict(self._settings)

    def update(self, partial: dict) -> dict:
        """Aplica uma atualização parcial (ex.: vinda dos sliders da tela),
        persiste em data/settings.json e retorna os valores resultantes."""
        with self._lock:
            merged = dict(self._settings)
            camera_controls = partial.get("camera_controls")
            if camera_controls:
                merged["camera_controls"] = {**merged.get("camera_controls", {}), **camera_controls}
            for key, value in partial.items():
                if key != "camera_controls":
                    merged[key] = value

            with self._path.open("w", encoding="utf-8") as f:
                json.dump(merged, f, indent=2, ensure_ascii=False)

            self._settings = merged
            return dict(merged)
