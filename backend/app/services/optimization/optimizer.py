"""SVG optimizer: viewBox normalization, precision cleanup, metadata stripping, minify/pretty, colour grouping."""

from __future__ import annotations

import re
import xml.etree.ElementTree as ET
from collections import defaultdict
from typing import Dict, List, Optional
from xml.dom import minidom

import defusedxml.ElementTree as DefusedET

SVG_NS = "http://www.w3.org/2000/svg"
ET.register_namespace("", SVG_NS)

_NUM_RE = re.compile(r"-?\d+\.\d+")


def _strip_ns(tag: str) -> str:
    if "}" in tag:
        return tag.split("}", 1)[1]
    return tag


def _round_numbers(text: str, precision: int) -> str:
    fmt = f"{{:.{precision}f}}"

    def _repl(m: re.Match[str]) -> str:
        val = float(m.group(0))
        s = fmt.format(val)
        if "." in s:
            s = s.rstrip("0").rstrip(".")
        return "0" if s == "-0" else s

    return _NUM_RE.sub(_repl, text)


def _group_paths_by_color(root: ET.Element) -> None:
    """Group top-level <path> elements by fill colour for cleaner Figma/Illustrator editing."""
    paths_by_fill: Dict[str, List[ET.Element]] = defaultdict(list)
    other_children: List[ET.Element] = []

    for child in list(root):
        local = _strip_ns(child.tag)
        if local == "path":
            fill = (child.attrib.get("fill") or "none").strip().upper()
            paths_by_fill[fill].append(child)
        else:
            other_children.append(child)

    if len(paths_by_fill) <= 1:
        return

    for child in list(root):
        root.remove(child)

    for child in other_children:
        root.append(child)

    for fill_color, elems in paths_by_fill.items():
        grp = ET.Element(f"{{{SVG_NS}}}g")
        grp.attrib["data-color"] = fill_color
        if fill_color != "NONE":
            grp.attrib["fill"] = fill_color
        for elem in elems:
            if "fill" in elem.attrib and fill_color != "NONE":
                del elem.attrib["fill"]
            grp.append(elem)
        root.append(grp)


def optimize_svg(
    svg_text: str,
    default_width: Optional[int] = None,
    default_height: Optional[int] = None,
    precision: int = 2,
    remove_metadata: bool = True,
    minify: bool = False,
    pretty_print: bool = False,
    responsive: bool = True,
    group_by_color: bool = False,
    output_width: Optional[int] = None,
    output_height: Optional[int] = None,
) -> str:
    """Safely parse, normalize, clean, and format an SVG string."""
    if not svg_text or not svg_text.strip():
        raise ValueError("SVG content is empty.")

    # Parse using defusedxml to block XXE/entity bombs
    try:
        root = DefusedET.fromstring(svg_text.strip().encode("utf-8"))
    except Exception as exc:
        raise ValueError(f"Malformed SVG XML: {exc}") from exc

    # Remove comments / metadata / editor cruft
    if remove_metadata:
        for parent in list(root.iter()):
            for child in list(parent):
                if _strip_ns(child.tag).lower() in ("metadata", "desc"):
                    parent.remove(child)

    # Ensure SVG namespace
    if not root.tag.startswith(f"{{{SVG_NS}}}"):
        root.tag = f"{{{SVG_NS}}}svg"

    # Normalize viewBox & dimensions
    w_attr = root.attrib.get("width")
    h_attr = root.attrib.get("height")
    vb_attr = root.attrib.get("viewBox")

    def _parse_dim(val: Optional[str], fallback: int) -> int:
        if not val:
            return fallback
        m = re.match(r"^\s*([0-9]+(?:\.[0-9]+)?)", val)
        return max(1, int(round(float(m.group(1))))) if m else fallback

    nat_w = _parse_dim(w_attr, default_width or 512)
    nat_h = _parse_dim(h_attr, default_height or 512)

    if not vb_attr:
        root.attrib["viewBox"] = f"0 0 {nat_w} {nat_h}"

    if output_width is not None:
        root.attrib["width"] = str(output_width)
    elif not responsive:
        root.attrib["width"] = str(nat_w)
    else:
        root.attrib.pop("width", None)

    if output_height is not None:
        root.attrib["height"] = str(output_height)
    elif not responsive:
        root.attrib["height"] = str(nat_h)
    else:
        root.attrib.pop("height", None)

    # Round floating point coordinates in path data and remove empty paths
    # Never delete paths nested inside <clipPath> or <defs>
    for parent in list(root.iter()):
        parent_local = _strip_ns(parent.tag).lower()
        for child in list(parent):
            local = _strip_ns(child.tag).lower()
            if local == "path":
                d_val = child.attrib.get("d", "").strip()
                if not d_val:
                    parent.remove(child)
                    continue
                child.attrib["d"] = _round_numbers(d_val, precision)
                if "transform" in child.attrib and child.attrib["transform"].strip() in ("", "translate(0,0)", "translate(0.0,0.0)"):
                    del child.attrib["transform"]
            elif local == "polygon" and parent_local != "defs":
                pts = child.attrib.get("points", "").strip()
                if pts:
                    child.attrib["points"] = _round_numbers(pts, precision)

    if group_by_color:
        _group_paths_by_color(root)

    # Serialize back to clean XML string
    raw_out = ET.tostring(root, encoding="unicode", xml_declaration=False)

    # Strip unnecessary namespace prefixes
    raw_out = raw_out.replace("ns0:", "").replace(":ns0", "")

    if minify:
        raw_out = re.sub(r">\s+<", "><", raw_out)
        raw_out = re.sub(r"\s{2,}", " ", raw_out)
        return raw_out.strip()

    if pretty_print:
        try:
            reparsed = minidom.parseString(raw_out.encode("utf-8"))
            pretty = reparsed.toprettyxml(indent="  ")
            # Drop XML declaration line for clean inline SVG
            lines = [ln for ln in pretty.splitlines() if not ln.startswith("<?xml")]
            return "\n".join(lines).strip()
        except Exception:
            return raw_out.strip()

    return raw_out.strip()
