# ALIRA TRACE

**Convert. Refine. Scale.** — *Turn Pixels Into Precision.*

A product by **ALIRA DIGITAL**.

ALIRA TRACE is an **all-in-one image-to-SVG vectorization** web application that transforms PNG, JPG, WEBP, logos, metallic emblems, illustrations, and signatures into clean, editable, infinitely scalable **`.svg`** vector files.

---

## Key Features

- **Unified All-in-One Precision Engine**: Automatically combines clean foreground shape extraction, exact circle/arc geometry snapping (Kåsa least-squares), multi-stop `<linearGradient>` / `<radialGradient>` / conic metallic ring reconstruction, and Rust-compiled **VTracer 1.1+** cubic Bézier tracing.
- **Strict Pure SVG Output**: Automated `defusedxml` validation ensures zero embedded raster images, zero base64 blobs, and zero external references.
- **EXIF Orientation Safe**: Transposes rotated JPEGs automatically so the SVG orientation always matches browser display.
- **Live Browser-Measured Accuracy**: Rasterizes the actual generated SVG in-browser to report real **Pixel Match %**, **Colour Accuracy %**, **Shape / Alpha %**, and **PSNR (dB)**.
- **Professional Studio Workspace**: Split / Slider / Vector / Original views, wireframe outline mode (`O`), zoom up to **3200%**, drag-to-pan, Light/Dark/System themes, mobile drawers, undo/redo (`Ctrl+Z`/`Ctrl+Y`), and live colour palette editor.
- **Privacy & Security**: File signature checks, 50 MB / 40 MP limits, 30-minute automatic temp file cleanup, and one-click **Delete My Files**.

---

## Live Deployment

- **Live App (Vercel — Production):** [https://alira-trace.vercel.app](https://alira-trace.vercel.app)
- **GitHub Repository:** [https://github.com/Riteshparmar15/alira-trace](https://github.com/Riteshparmar15/alira-trace)
- Runs **100% in your browser** using the official **`@visioncortex/vtracer` v1.1.0 WebAssembly** engine — **no backend server, no API secrets, and no uploads leaving your device.**
- When running locally with the FastAPI backend (`http://127.0.0.1:8001`) or with `VITE_API_BASE_URL` configured, the app automatically upgrades to the **Server Hybrid Geometry + Gradient Engine** (`render.yaml` blueprint included for optional Render deployment).

---

## Local Development

```powershell
# Terminal 1 — Backend API (http://127.0.0.1:8001, Swagger at /docs)
cd backend
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8001

# Terminal 2 — Frontend Studio (http://localhost:5173)
cd frontend
npm install
npm run dev
```

## Testing

```powershell
python backend/tests/test_engine.py
```

---

*ALIRA TRACE · Convert. Refine. Scale. · A product by ALIRA DIGITAL.*
