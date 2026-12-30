"""Application configuration for ALIRA TRACE backend."""

from __future__ import annotations

import os
from pathlib import Path
from typing import List

from pydantic import BaseModel


class Settings(BaseModel):
    app_name: str = "ALIRA TRACE"
    app_version: str = "1.0.0"
    api_prefix: str = "/api/v1"
    parent_brand: str = "ALIRA DIGITAL"
    environment: str = os.getenv("ALIRA_ENV", "development")

    # Upload & safety limits
    max_file_size_bytes: int = int(os.getenv("ALIRA_MAX_FILE_SIZE_MB", "50")) * 1024 * 1024
    max_decoded_megapixels: float = float(os.getenv("ALIRA_MAX_MEGAPIXELS", "40.0"))
    max_batch_files: int = int(os.getenv("ALIRA_MAX_BATCH_FILES", "20"))
    processing_timeout_seconds: int = int(os.getenv("ALIRA_PROCESSING_TIMEOUT_S", "60"))

    # Temporary storage & privacy
    storage_dir: Path = Path(
        os.getenv(
            "ALIRA_STORAGE_DIR",
            str(Path(__file__).resolve().parents[2] / "tmp_storage"),
        )
    )
    retention_minutes: int = int(os.getenv("ALIRA_RETENTION_MINUTES", "30"))

    # CORS
    cors_origins: List[str] = [
        origin.strip()
        for origin in os.getenv(
            "ALIRA_CORS_ORIGINS",
            "http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173,http://localhost:3000",
        ).split(",")
        if origin.strip()
    ]


settings = Settings()
settings.storage_dir.mkdir(parents=True, exist_ok=True)
