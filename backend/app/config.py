from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_ROOT = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    """Typed backend runtime configuration anchored strictly inside backend/."""

    model_config = SettingsConfigDict(
        env_prefix="AURA_",
        env_file=str(BACKEND_ROOT / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    env: str = "development"
    host: str = "127.0.0.1"
    port: int = 8000

    # Storage: SQLite inside backend/data/aura.db by default
    database_url: str = Field(
        default_factory=lambda: (
            f"sqlite+aiosqlite:///{(BACKEND_ROOT / 'data' / 'aura.db').as_posix()}"
        )
    )
    bus_backend: str = "memory"  # memory | redis
    redis_url: str = "redis://localhost:6379/0"
    osrm_url: str = ""

    # Security / tokens (demo-grade only; never store real PII)
    jwt_secret: str = "aura-demo-jwt-secret-not-for-prod"
    token_secret: str = "aura-demo-hmac-secret-not-for-prod"
    cors_origins: list[str] = Field(
        default_factory=lambda: [
            "http://localhost:5173",
            "http://127.0.0.1:5173",
            "http://localhost:4173",
        ]
    )
    max_request_bytes: int = 1_048_576
    rate_limit_per_min: int = 240

    # Simulation defaults
    seed: int = 202604
    city: str = "mumbai"
    retention_hours: int = 24
    replay_buffer_size: int = 2000

    @property
    def data_dir(self) -> Path:
        return BACKEND_ROOT / "data"

    @property
    def fixtures_dir(self) -> Path:
        return BACKEND_ROOT / "fixtures"

    @property
    def resolved_database_url(self) -> str:
        """Ensure relative SQLite URLs still resolve inside backend/, never repo root."""
        prefix = "sqlite+aiosqlite:///./"
        if self.database_url.startswith(prefix):
            rel = self.database_url[len(prefix) :]
            return f"sqlite+aiosqlite:///{(BACKEND_ROOT / rel).as_posix()}"
        return self.database_url


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    settings = Settings()
    settings.data_dir.mkdir(parents=True, exist_ok=True)
    return settings
