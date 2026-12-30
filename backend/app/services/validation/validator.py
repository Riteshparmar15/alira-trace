"""Strict SVG validation ensuring genuine editable vector output and zero embedded rasters."""

from __future__ import annotations

import re
from collections import Counter
from typing import List

import defusedxml.ElementTree as DefusedET

from app.schemas.api_schemas import SVGValidationReport
from app.services.vectorization.color_utils import extract_svg_palette

_NODE_CMD_RE = re.compile(r"[MmLlHhVvCcSsQqTtAaZz]")
_EXTERNAL_REF_RE = re.compile(r"""(?:href|xlink:href)\s*=\s*["']\s*(?:https?:|//|file:|data:image/)""", re.IGNORECASE)
_BASE64_IMAGE_RE = re.compile(r"data:image/[a-zA-Z0-9.+-]+;base64,", re.IGNORECASE)


def _strip_ns(tag: str) -> str:
    return tag.split("}", 1)[1] if "}" in tag else tag


def validate_svg(svg_text: str) -> SVGValidationReport:
    """Validate XML well-formedness, namespace, viewBox, element counts, and strict no-raster rules."""
    errors: List[str] = []
    warnings: List[str] = []

    if not svg_text or not svg_text.strip():
        return SVGValidationReport(
            valid=False,
            has_svg_namespace=False,
            has_viewbox=False,
            contains_embedded_raster=False,
            contains_external_refs=False,
            element_counts={},
            path_count=0,
            node_count=0,
            unique_colors=0,
            errors=["SVG content is empty."],
        )

    contains_base64 = bool(_BASE64_IMAGE_RE.search(svg_text))
    contains_external = bool(_EXTERNAL_REF_RE.search(svg_text))

    try:
        root = DefusedET.fromstring(svg_text.strip().encode("utf-8"))
    except Exception as exc:
        return SVGValidationReport(
            valid=False,
            has_svg_namespace=False,
            has_viewbox=False,
            contains_embedded_raster=contains_base64,
            contains_external_refs=contains_external,
            element_counts={},
            path_count=0,
            node_count=0,
            unique_colors=0,
            errors=[f"Invalid XML markup: {exc}"],
        )

    has_ns = "http://www.w3.org/2000/svg" in root.tag or "http://www.w3.org/2000/svg" in svg_text[:300]
    if _strip_ns(root.tag).lower() != "svg":
        errors.append("Root element is not <svg>.")
    if not has_ns:
        warnings.append("Missing standard SVG XML namespace (http://www.w3.org/2000/svg).")

    viewbox = root.attrib.get("viewBox")
    width = root.attrib.get("width")
    height = root.attrib.get("height")
    has_viewbox = bool(viewbox)
    if not has_viewbox:
        warnings.append("SVG is missing a viewBox attribute; responsive scaling may be impaired.")

    counts: Counter[str] = Counter()
    total_nodes = 0
    has_image_tag = False

    for elem in root.iter():
        local = _strip_ns(elem.tag).lower()
        counts[local] += 1
        if local == "image":
            has_image_tag = True
        if local == "path":
            d_val = elem.attrib.get("d", "")
            cmds = [c for c in _NODE_CMD_RE.findall(d_val) if c.upper() != "Z"]
            total_nodes += len(cmds)
        elif local == "polygon":
            pts = elem.attrib.get("points", "").strip()
            if pts:
                total_nodes += len(pts.split())
        elif local == "script":
            errors.append("Disallowed <script> element detected in SVG.")

    contains_embedded_raster = contains_base64 or has_image_tag
    if contains_embedded_raster:
        errors.append("Embedded raster image detected inside SVG; genuine vector output required.")
    if contains_external:
        errors.append("External raster or URL reference detected inside SVG.")

    path_count = counts.get("path", 0)
    gradient_count = counts.get("lineargradient", 0) + counts.get("radialgradient", 0)
    vector_primitives = sum(
        counts.get(tag, 0) for tag in ("path", "rect", "circle", "ellipse", "polygon", "polyline", "line")
    )
    if vector_primitives == 0:
        errors.append("SVG contains no vector geometry primitives.")

    palette = extract_svg_palette(svg_text)

    return SVGValidationReport(
        valid=len(errors) == 0,
        has_svg_namespace=has_ns,
        has_viewbox=has_viewbox,
        contains_embedded_raster=contains_embedded_raster,
        contains_external_refs=contains_external,
        element_counts=dict(counts),
        path_count=path_count + counts.get("polygon", 0),
        node_count=total_nodes,
        gradient_count=gradient_count,
        unique_colors=len(palette),
        width=width,
        height=height,
        viewbox=viewbox,
        errors=errors,
        warnings=warnings,
    )
