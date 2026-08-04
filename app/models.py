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


class AutoDetectSessionIn(BaseModel):
    """Liga/desliga o modo de cadastro automático (pausa a inferência do
    YOLO enquanto o popup de detecção de vagas está aberto)."""
    active: bool


class AutoDetectContoursIn(BaseModel):
    """Parâmetros do algoritmo de detecção de contornos (Canny + convex
    hull), restrito à zona de detecção informada."""
    zone: List[Tuple[float, float]] = Field(min_length=4, max_length=4)
    canny_low: int = Field(default=50, ge=0, le=500)
    canny_high: int = Field(default=150, ge=0, le=500)
    blur_kernel: int = Field(default=5, ge=1, le=31)
    min_area: float = Field(default=5000, ge=0)
    max_area: float = Field(default=200000, gt=0)
