from __future__ import annotations

from collections.abc import Sequence
from typing import TypeVar

T = TypeVar("T")


def _to_signed32(value: int) -> int:
    masked = value & 0xFFFFFFFF
    return masked - 0x100000000 if masked & 0x80000000 else masked


def _imul32(a: int, b: int) -> int:
    return _to_signed32((a & 0xFFFFFFFF) * (b & 0xFFFFFFFF))


class Mulberry32:
    """Deterministic mulberry32 PRNG bit-compatible with frontend src/engine/rng.ts."""

    def __init__(self, seed: int) -> None:
        self.state = seed & 0xFFFFFFFF

    def next_float(self) -> float:
        self.state = _to_signed32((self.state & 0xFFFFFFFF) + 0x6D2B79F5)
        u_state = self.state & 0xFFFFFFFF
        t = _imul32(u_state ^ (u_state >> 15), 1 | u_state)
        u_t = t & 0xFFFFFFFF
        inner = _imul32(u_t ^ (u_t >> 7), 61 | u_t)
        t2 = _to_signed32((u_t + (inner & 0xFFFFFFFF)) & 0xFFFFFFFF) ^ t
        return ((t2 & 0xFFFFFFFF) ^ ((t2 & 0xFFFFFFFF) >> 14)) / 4294967296.0

    def rand_between(self, low: float, high: float) -> float:
        return low + self.next_float() * (high - low)

    def pick_random(self, items: Sequence[T]) -> T:
        if not items:
            raise ValueError("Cannot pick from empty sequence")
        idx = int(self.next_float() * len(items)) % len(items)
        return items[idx]
