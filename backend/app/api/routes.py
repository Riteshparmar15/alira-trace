"""REST API v1 routes for ALIRA TRACE."""

from __future__ import annotations

import asyncio
import io
import time
import uuid
from typing import Dict, List, Optional

from fastapi import APIRouter, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import Response

from app.core.config import settings
from app.core.security import detect_optional_decoders, safe_open_image, validate_resource_id
from app.schemas.api_schemas import (
    ConversionResponse,
    ConversionSettings,
    ConversionStats,
    OptimizeSVGRequest,
    ValidateSVGRequest,
)
from app.services.image_analysis.analyzer import analyze_image
from app.services.optimization.optimizer import optimize_svg
from app.services.storage import storage
from app.services.validation.quality import analyze_svg_quality
from app.services.validation.validator import validate_svg
from app.services.vectorization.color_utils import extract_svg_palette
from app.services.vectorization.engine import vectorize_image
from app.services.vectorization.modes import MODE_DEFINITIONS, MODE_PRESETS

router = APIRouter(prefix=settings.api_prefix, tags=["ALIRA TRACE API"])


@router.get("/health")
async def health_check() -> Dict[str, object]:
    """Return service status and runtime engine capabilities."""
    vtracer_ok = False
    vtracer_ver = None
    try:
        import vtracer  # type: ignore
        vtracer_ok = True
        vtracer_ver = getattr(vtracer, "__version__", "installed")
    except ImportError:
        pass

    opencv_ok = False
    opencv_ver = None
    try:
        import cv2  # type: ignore
        opencv_ok = True
        opencv_ver = getattr(cv2, "__version__", "installed")
    except ImportError:
        pass

    return {
        "status": "ok",
        "product": settings.app_name,
        "version": settings.app_version,
        "parent_brand": settings.parent_brand,
        "engines": {
            "vtracer": {"available": vtracer_ok, "version": vtracer_ver},
            "opencv": {"available": opencv_ok, "version": opencv_ver},
        },
        "limits": {
            "max_file_size_mb": settings.max_file_size_bytes // (1024 * 1024),
            "max_megapixels": settings.max_decoded_megapixels,
            "max_batch_files": settings.max_batch_files,
            "retention_minutes": settings.retention_minutes,
        },
    }


@router.get("/formats")
async def list_supported_formats() -> Dict[str, object]:
    """Return actually available input image formats and output export formats."""
    return {
        "input_formats": detect_optional_decoders(),
        "output_formats": [
            {"id": "svg", "label": "SVG", "mime": "image/svg+xml"},
        ],
    }


@router.get("/presets")
async def list_presets() -> Dict[str, object]:
    """Return conversion quality modes and their underlying tracing parameters."""
    return {
        "modes": MODE_DEFINITIONS,
        "parameters": MODE_PRESETS,
    }


@router.post("/images/upload")
async def upload_image(
    file: UploadFile = File(...),
    frame_index: int = Form(default=0),
) -> Dict[str, object]:
    """Upload, validate, safely decode, analyze, and temporarily store an image."""
    data = await file.read()
    try:
        img, meta = safe_open_image(data, frame_index=frame_index)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    analysis = analyze_image(img, meta)
    filename = (file.filename or "image.png").replace("\\", "/").split("/")[-1]
    image_id = storage.save_image(data, filename=filename, meta=meta)
    now = time.time()
    return {
        "image_id": image_id,
        "filename": filename,
        "analysis": analysis.model_dump(),
        "expires_at": now + storage.retention_seconds,
    }


@router.get("/images/{image_id}/preview")
async def preview_source_image(image_id: str, frame_index: int = Query(default=0)) -> Response:
    """Return a clean PNG preview of the uploaded original image."""
    try:
        data, _ = storage.load_image(image_id)
        img, _ = safe_open_image(data, frame_index=frame_index)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return Response(content=buf.getvalue(), media_type="image/png")


@router.post("/images/analyze")
async def analyze_uploaded_image(
    file: UploadFile = File(...),
    frame_index: int = Form(default=0),
) -> Dict[str, object]:
    """Analyze an image without storing it persistently."""
    data = await file.read()
    try:
        img, meta = safe_open_image(data, frame_index=frame_index)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    analysis = analyze_image(img, meta)
    return {"filename": file.filename or "image.png", "analysis": analysis.model_dump()}


@router.post("/conversions", response_model=ConversionResponse)
async def create_conversion(
    file: Optional[UploadFile] = File(default=None),
    image_id: Optional[str] = Form(default=None),
    settings_json: Optional[str] = Form(default=None),
) -> ConversionResponse:
    """Run a genuine raster-to-vector conversion from an uploaded file or previously stored image_id."""
    if file is None and not image_id:
        raise HTTPException(status_code=400, detail="Provide either an image file or an existing image_id.")

    if settings_json:
        try:
            req_settings = ConversionSettings.model_validate_json(settings_json)
        except Exception as exc:
            raise HTTPException(status_code=422, detail=f"Invalid conversion settings: {exc}") from exc
    else:
        req_settings = ConversionSettings()

    if file is not None:
        data = await file.read()
        filename = (file.filename or "image.png").replace("\\", "/").split("/")[-1]
        try:
            img, meta = safe_open_image(data, frame_index=req_settings.frame_index)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        stored_image_id = storage.save_image(data, filename=filename, meta=meta)
    else:
        try:
            data, record = storage.load_image(str(image_id))
            filename = str(record.get("filename", "image.png"))
            img, meta = safe_open_image(data, frame_index=req_settings.frame_index)
            stored_image_id = str(image_id)
        except FileNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    analysis = analyze_image(img, meta)

    try:
        svg_output, effective_settings, elapsed_ms, engine_used, strategies_applied = await asyncio.wait_for(
            asyncio.to_thread(vectorize_image, img, meta, req_settings),
            timeout=settings.processing_timeout_seconds,
        )
    except asyncio.TimeoutError as exc:
        raise HTTPException(status_code=504, detail="Conversion timed out. Try lowering detail level or image size.") from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Vectorization failed: {exc}") from exc

    validation = validate_svg(svg_output)
    quality = analyze_svg_quality(img, svg_output, validation.path_count, validation.node_count)
    palette = extract_svg_palette(svg_output)
    svg_bytes = len(svg_output.encode("utf-8"))
    orig_bytes = int(meta["byte_size"])

    conv_id = uuid.uuid4().hex
    now = time.time()
    expires_at = now + storage.retention_seconds

    stats = ConversionStats(
        original_size_bytes=orig_bytes,
        svg_size_bytes=svg_bytes,
        size_ratio=round(svg_bytes / max(1, orig_bytes), 3),
        width=int(meta["width"]),
        height=int(meta["height"]),
        color_count=len(palette),
        path_count=validation.path_count,
        node_count=validation.node_count,
        processing_time_ms=elapsed_ms,
        palette=palette,
    )

    resp = ConversionResponse(
        id=conv_id,
        image_id=stored_image_id,
        filename=filename,
        status="completed",
        mode=req_settings.mode,
        engine_used=engine_used,
        strategies_applied=strategies_applied,
        settings=effective_settings,
        analysis=analysis,
        stats=stats,
        validation=validation,
        quality=quality,
        svg=svg_output,
        created_at=now,
        expires_at=expires_at,
    )

    record_dict = resp.model_dump(exclude={"svg"})
    storage.save_conversion(record_dict, svg_output)
    return resp


@router.get("/conversions/{conv_id}")
async def get_conversion(conv_id: str) -> Dict[str, object]:
    """Retrieve a completed conversion result by ID."""
    try:
        record = storage.load_conversion(conv_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not record:
        raise HTTPException(status_code=404, detail="Conversion not found or expired.")
    return record


@router.get("/conversions/{conv_id}/preview")
async def preview_conversion(conv_id: str) -> Response:
    """Serve raw SVG inline for browser preview."""
    try:
        record = storage.load_conversion(conv_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not record:
        raise HTTPException(status_code=404, detail="Conversion not found or expired.")
    return Response(content=str(record["svg"]), media_type="image/svg+xml")


@router.get("/conversions/{conv_id}/download")
async def download_conversion(
    conv_id: str,
    fmt: str = Query(default="svg", pattern="^svg$"),
) -> Response:
    """Download conversion output strictly as an SVG file."""
    try:
        record = storage.load_conversion(conv_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not record:
        raise HTTPException(status_code=404, detail="Conversion not found or expired.")

    base_name = str(record.get("filename", "alira-trace")).rsplit(".", 1)[0]
    svg_text = str(record["svg"])
    return Response(
        content=svg_text.encode("utf-8"),
        media_type="image/svg+xml",
        headers={"Content-Disposition": f'attachment; filename="{base_name}.svg"'},
    )


@router.delete("/conversions/{conv_id}")
async def delete_conversion(conv_id: str) -> Dict[str, object]:
    """Immediately delete a conversion result from temporary storage."""
    try:
        deleted = storage.delete_conversion(conv_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"deleted": deleted, "id": conv_id}


@router.delete("/files/purge")
async def delete_my_files(
    image_ids: Optional[List[str]] = Query(default=None),
    conversion_ids: Optional[List[str]] = Query(default=None),
) -> Dict[str, object]:
    """User-triggered privacy purge to delete temporary images and conversions."""
    try:
        for iid in image_ids or []:
            validate_resource_id(iid)
        for cid in conversion_ids or []:
            validate_resource_id(cid)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    result = storage.purge_all(image_ids=image_ids, conversion_ids=conversion_ids)
    return {"status": "purged", **result}


@router.post("/svg/optimize")
async def optimize_svg_endpoint(req: OptimizeSVGRequest) -> Dict[str, object]:
    """Optimize an arbitrary SVG string and return updated validation metrics."""
    try:
        optimized = optimize_svg(
            req.svg,
            precision=req.precision,
            remove_metadata=req.remove_metadata,
            minify=req.minify,
            pretty_print=req.pretty_print,
            responsive=req.responsive,
            group_by_color=req.group_by_color,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    validation = validate_svg(optimized)
    return {
        "svg": optimized,
        "original_size_bytes": len(req.svg.encode("utf-8")),
        "optimized_size_bytes": len(optimized.encode("utf-8")),
        "validation": validation.model_dump(),
    }


@router.post("/svg/validate")
async def validate_svg_endpoint(req: ValidateSVGRequest) -> Dict[str, object]:
    """Validate SVG markup for genuine vector geometry and absence of embedded rasters."""
    return validate_svg(req.svg).model_dump()
