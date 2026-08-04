"""Modelos pydantic usados pela API de vagas."""
from typing import Dict, List, Optional, Tuple

from pydantic import BaseModel, Field


class SpotIn(BaseModel):
    name: str
    points: List[Tuple[float, float]] = Field(min_length=3)


class Spot(SpotIn):
    id: str
    occupied: bool = False


class IntervalIn(BaseModel):
    seconds: float = Field(gt=0)


class SettingsIn(BaseModel):
    """Atualização parcial de data/settings.json (só os campos enviados mudam)."""
    jpeg_quality: Optional[int] = Field(default=None, ge=1, le=100)
    confidence_threshold: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    capture_fps: Optional[float] = Field(default=None, gt=0)
    camera_controls: Optional[Dict[str, float]] = None
