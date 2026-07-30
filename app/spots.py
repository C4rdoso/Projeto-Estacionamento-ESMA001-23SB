"""Armazenamento e geometria das vagas de estacionamento (polígonos)."""
import json
import threading
import uuid
from typing import List, Optional, Tuple

from . import config


def point_in_polygon(x: float, y: float, points: List[Tuple[float, float]]) -> bool:
    """Ray casting: True se (x, y) está dentro do polígono definido por points."""
    inside = False
    n = len(points)
    j = n - 1
    for i in range(n):
        xi, yi = points[i]
        xj, yj = points[j]
        intersects = ((yi > y) != (yj > y)) and (
            x < (xj - xi) * (y - yi) / (yj - yi + 1e-9) + xi
        )
        if intersects:
            inside = not inside
        j = i
    return inside


class SpotStore:
    """Guarda as vagas em memória e persiste em disco (data/spots.json)."""

    def __init__(self, path=config.SPOTS_FILE):
        self._path = path
        self._lock = threading.Lock()
        self._spots = self._load()

    def _load(self) -> List[dict]:
        if not self._path.exists():
            return []
        with self._path.open("r", encoding="utf-8") as f:
            return json.load(f)

    def _save(self):
        self._path.parent.mkdir(parents=True, exist_ok=True)
        with self._path.open("w", encoding="utf-8") as f:
            json.dump(self._spots, f, indent=2, ensure_ascii=False)

    def list(self) -> List[dict]:
        with self._lock:
            return [dict(spot) for spot in self._spots]

    def create(self, name: str, points: List[Tuple[float, float]]) -> dict:
        print(points)
        spot = {"id": uuid.uuid4().hex[:8], "name": name, "points": points}
        with self._lock:
            self._spots.append(spot)
            self._save()
        return spot

    def update(self, spot_id: str, name: str, points: List[Tuple[float, float]]) -> Optional[dict]:
        with self._lock:
            for spot in self._spots:
                if spot["id"] == spot_id:
                    spot["name"] = name
                    spot["points"] = points
                    self._save()
                    return dict(spot)
        return None

    def delete(self, spot_id: str) -> bool:
        with self._lock:
            before = len(self._spots)
            self._spots = [s for s in self._spots if s["id"] != spot_id]
            if len(self._spots) != before:
                self._save()
                return True
        return False
