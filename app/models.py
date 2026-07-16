"""Modelos pydantic usados pela API de vagas."""
from typing import List, Tuple

from pydantic import BaseModel, Field


class SpotIn(BaseModel):
    name: str
    points: List[Tuple[float, float]] = Field(min_length=3)


class Spot(SpotIn):
    id: str
    occupied: bool = False
