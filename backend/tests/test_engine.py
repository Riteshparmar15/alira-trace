"""End-to-end tests verifying genuine SVG vectorization, no embedded rasters, and API endpoints."""

from __future__ import annotations

import io
import sys
from pathlib import Path

from fastapi.testclient import TestClient
from PIL import Image, ImageDraw

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.main import app  # noqa: E402
from app.schemas.api_schemas import ConversionSettings  # noqa: E402
from app.services.image_analysis.analyzer import analyze_image  # noqa: E402
from app.services.validation.validator import validate_svg  # noqa: E402
from app.services.vectorization.engine import vectorize_image  # noqa: E402


def _make_logo_png_bytes() -> bytes:
    img = Image.new("RGBA", (256, 256), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([16, 16, 240, 240], radius=48, fill=(9, 9, 11, 255))
    d.polygon([(128, 52), (60, 196), (196, 196)], fill=(99, 91, 255, 255))
    d.ellipse([104, 130, 152, 178], fill=(255, 255, 255, 255))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def _make_signature_bytes() -> bytes:
    img = Image.new("RGBA", (320, 140), (255, 255, 255, 255))
    d = ImageDraw.Draw(img)
    d.line([(20, 90), (80, 35), (140, 95), (210, 45), (290, 85)], fill=(0, 0, 0, 255), width=6)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def run_all() -> None:
    print("=== ALIRA TRACE Engine & API Verification ===")

    # 1. Core logo vectorization
    logo_bytes = _make_logo_png_bytes()
    logo_img = Image.open(io.BytesIO(logo_bytes)).convert("RGBA")
    meta = {"width": 256, "height": 256, "megapixels": 0.065, "format": "PNG", "byte_size": len(logo_bytes)}
    analysis = analyze_image(logo_img, meta)
    print(f"[1] Analysis: {analysis.classification} | rec={analysis.recommended_mode} | alpha={analysis.has_alpha}")

    for mode in ("smart_auto", "logo_precision", "web_optimized", "ultra_precision"):
        svg, effective, ms, engine_used, strategies = vectorize_image(logo_img, meta, ConversionSettings(mode=mode))  # type: ignore[arg-type]
        report = validate_svg(svg)
        assert report.valid, f"Mode {mode} produced invalid SVG: {report.errors}"
        assert not report.contains_embedded_raster, f"Mode {mode} embedded a raster!"
        assert not report.contains_external_refs, f"Mode {mode} contains external refs!"
        assert report.path_count > 0, f"Mode {mode} produced zero vector paths!"
        print(f"    Mode={mode:16s} | eng={engine_used:22s} | paths={report.path_count:3d} | nodes={report.node_count:4d} | grads={report.gradient_count:2d} | size={len(svg):6d}B | {ms}ms")

    # 2. Monochrome signature tracing
    sig_bytes = _make_signature_bytes()
    sig_img = Image.open(io.BytesIO(sig_bytes)).convert("RGBA")
    sig_meta = {"width": 320, "height": 140, "megapixels": 0.045, "format": "PNG", "byte_size": len(sig_bytes)}
    svg_bw, _, ms_bw, eng_bw, _ = vectorize_image(sig_img, sig_meta, ConversionSettings(mode="logo_precision", color_mode="bw"))
    rep_bw = validate_svg(svg_bw)
    assert rep_bw.valid and rep_bw.path_count > 0 and not rep_bw.contains_embedded_raster
    print(f"[2] Signature BW trace ({eng_bw}): paths={rep_bw.path_count} | nodes={rep_bw.node_count} | size={len(svg_bw)}B | {ms_bw}ms")

    # 3. REST API end-to-end
    client = TestClient(app)
    h = client.get("/api/v1/health")
    assert h.status_code == 200
    print(f"[3] Health: {h.json()['engines']}")

    resp = client.post(
        "/api/v1/conversions",
        files={"file": ("logo.png", logo_bytes, "image/png")},
        data={"settings_json": '{"mode":"smart_auto"}'},
    )
    assert resp.status_code == 200, resp.text
    payload = resp.json()
    conv_id = payload["id"]
    assert payload["validation"]["valid"] is True
    assert payload["validation"]["contains_embedded_raster"] is False
    print(f"[4] API Convert OK: id={conv_id[:8]} eng={payload['engine_used']} strategies={payload['strategies_applied']} paths={payload['stats']['path_count']} size={payload['stats']['svg_size_bytes']}B")

    # 4. SVG-only download check (non-SVG formats must be rejected)
    dl_svg = client.get(f"/api/v1/conversions/{conv_id}/download?fmt=svg")
    assert dl_svg.status_code == 200 and b"<svg" in dl_svg.content
    dl_bad = client.get(f"/api/v1/conversions/{conv_id}/download?fmt=pdf")
    assert dl_bad.status_code == 422
    print(f"[5] SVG-only Download OK: SVG={len(dl_svg.content)}B (PDF rejected with 422)")

    # 5. Delete / Purge
    purge = client.delete(f"/api/v1/files/purge?image_ids={payload['image_id']}&conversion_ids={conv_id}")
    assert purge.status_code == 200 and purge.json()["deleted_conversions"] == 1
    print("[6] Privacy purge OK")

    # 6. Reject invalid file
    bad = client.post("/api/v1/conversions", files={"file": ("fake.png", b"not an image at all", "image/png")})
    assert bad.status_code == 400
    print("[7] Security invalid-file rejection OK")

    # 7. Verify EXIF orientation is transposed (fixes 90-degree rotated JPEGs!)
    exif_img = Image.new("RGB", (120, 240), (200, 30, 30))
    exif = exif_img.getexif()
    exif[274] = 6  # Rotate 90° CW -> browser displays as 240x120 landscape
    exif_buf = io.BytesIO()
    exif_img.save(exif_buf, format="JPEG", exif=exif.tobytes())
    r_exif = client.post(
        "/api/v1/conversions",
        files={"file": ("rotated.jpg", exif_buf.getvalue(), "image/jpeg")},
        data={"settings_json": '{"mode":"smart_auto","detail_level":10}'},
    )
    assert r_exif.status_code == 200, r_exif.text
    ex_p = r_exif.json()
    assert ex_p["stats"]["width"] == 240 and ex_p["stats"]["height"] == 120, f"EXIF not transposed: {ex_p['stats']}"
    assert ex_p["settings"]["detail_level"] == 10, f"detail_level overwritten: {ex_p['settings']}"
    assert ex_p["settings"]["layer_difference"] == 2, f"layer_difference not maximized: {ex_p['settings']}"
    client.delete(f"/api/v1/files/purge?image_ids={ex_p['image_id']}&conversion_ids={ex_p['id']}")
    print("[8] EXIF orientation transpose + detail_level=10 preservation OK")

    print("=== ALL CHECKS PASSED ===")


if __name__ == "__main__":
    run_all()
