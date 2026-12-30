"""Temporary storage manager with automatic TTL expiration and user deletion."""

from __future__ import annotations

import json
import shutil
import threading
import time
import uuid
from pathlib import Path
from typing import Dict, List, Optional, Tuple

from app.core.config import settings
from app.core.security import validate_resource_id


class TempStorage:
    def __init__(self, base_dir: Path, retention_minutes: int = 30) -> None:
        self.base_dir = base_dir
        self.images_dir = base_dir / "images"
        self.conversions_dir = base_dir / "conversions"
        self.retention_seconds = retention_minutes * 60
        self._lock = threading.Lock()
        self.images_dir.mkdir(parents=True, exist_ok=True)
        self.conversions_dir.mkdir(parents=True, exist_ok=True)

    def save_image(self, data: bytes, filename: str, meta: Dict[str, object]) -> str:
        image_id = uuid.uuid4().hex
        now = time.time()
        entry_dir = self.images_dir / image_id
        entry_dir.mkdir(parents=True, exist_ok=True)
        (entry_dir / "source.bin").write_bytes(data)
        record = {
            "id": image_id,
            "filename": filename,
            "created_at": now,
            "expires_at": now + self.retention_seconds,
            "meta": meta,
        }
        (entry_dir / "meta.json").write_text(json.dumps(record), encoding="utf-8")
        return image_id

    def load_image(self, image_id: str) -> Tuple[bytes, Dict[str, object]]:
        safe_id = validate_resource_id(image_id)
        entry_dir = self.images_dir / safe_id
        bin_path = entry_dir / "source.bin"
        meta_path = entry_dir / "meta.json"
        if not bin_path.exists() or not meta_path.exists():
            raise FileNotFoundError("Image not found or expired.")
        record = json.loads(meta_path.read_text(encoding="utf-8"))
        if time.time() > float(record.get("expires_at", 0)):
            self.delete_image(safe_id)
            raise FileNotFoundError("Image has expired and was removed.")
        return bin_path.read_bytes(), record

    def delete_image(self, image_id: str) -> bool:
        safe_id = validate_resource_id(image_id)
        entry_dir = self.images_dir / safe_id
        if entry_dir.exists():
            shutil.rmtree(entry_dir, ignore_errors=True)
            return True
        return False

    def save_conversion(self, conversion_data: Dict[str, object], svg_content: str) -> str:
        conv_id = str(conversion_data["id"])
        validate_resource_id(conv_id)
        entry_dir = self.conversions_dir / conv_id
        entry_dir.mkdir(parents=True, exist_ok=True)
        (entry_dir / "output.svg").write_text(svg_content, encoding="utf-8")
        (entry_dir / "record.json").write_text(json.dumps(conversion_data), encoding="utf-8")
        return conv_id

    def load_conversion(self, conv_id: str) -> Optional[Dict[str, object]]:
        safe_id = validate_resource_id(conv_id)
        entry_dir = self.conversions_dir / safe_id
        rec_path = entry_dir / "record.json"
        svg_path = entry_dir / "output.svg"
        if not rec_path.exists() or not svg_path.exists():
            return None
        record = json.loads(rec_path.read_text(encoding="utf-8"))
        if time.time() > float(record.get("expires_at", 0)):
            self.delete_conversion(safe_id)
            return None
        record["svg"] = svg_path.read_text(encoding="utf-8")
        return record

    def delete_conversion(self, conv_id: str) -> bool:
        safe_id = validate_resource_id(conv_id)
        entry_dir = self.conversions_dir / safe_id
        if entry_dir.exists():
            shutil.rmtree(entry_dir, ignore_errors=True)
            return True
        return False

    def purge_all(self, image_ids: Optional[List[str]] = None, conversion_ids: Optional[List[str]] = None) -> Dict[str, int]:
        deleted_images = 0
        deleted_conversions = 0
        with self._lock:
            if image_ids is None and conversion_ids is None:
                for p in self.images_dir.iterdir():
                    if p.is_dir():
                        shutil.rmtree(p, ignore_errors=True)
                        deleted_images += 1
                for p in self.conversions_dir.iterdir():
                    if p.is_dir():
                        shutil.rmtree(p, ignore_errors=True)
                        deleted_conversions += 1
            else:
                for iid in image_ids or []:
                    if self.delete_image(iid):
                        deleted_images += 1
                for cid in conversion_ids or []:
                    if self.delete_conversion(cid):
                        deleted_conversions += 1
        return {"deleted_images": deleted_images, "deleted_conversions": deleted_conversions}

    def cleanup_expired(self) -> int:
        now = time.time()
        removed = 0
        with self._lock:
            for directory, meta_name in ((self.images_dir, "meta.json"), (self.conversions_dir, "record.json")):
                for entry in directory.iterdir():
                    if not entry.is_dir():
                        continue
                    meta_path = entry / meta_name
                    expired = False
                    if not meta_path.exists():
                        expired = (now - entry.stat().st_mtime) > self.retention_seconds
                    else:
                        try:
                            data = json.loads(meta_path.read_text(encoding="utf-8"))
                            expired = now > float(data.get("expires_at", 0))
                        except Exception:
                            expired = True
                    if expired:
                        shutil.rmtree(entry, ignore_errors=True)
                        removed += 1
        return removed


storage = TempStorage(settings.storage_dir, settings.retention_minutes)
