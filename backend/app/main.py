"""FastAPI application entrypoint for ALIRA TRACE."""

from __future__ import annotations

import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.routes import router as api_router
from app.core.config import settings
from app.services.storage import storage

logging.basicConfig(level=logging.INFO, format="%(asctime)s | %(levelname)s | %(name)s | %(message)s")
logger = logging.getLogger("alira_trace")


async def _cleanup_loop() -> None:
    while True:
        try:
            removed = storage.cleanup_expired()
            if removed:
                logger.info("Cleaned up %d expired temporary storage entries.", removed)
        except Exception as exc:
            logger.warning("Storage cleanup error: %s", exc)
        await asyncio.sleep(300)


@asynccontextmanager
async def lifespan(app: FastAPI):
    task = asyncio.create_task(_cleanup_loop())
    logger.info("ALIRA TRACE API v%s started (retention=%d min).", settings.app_version, settings.retention_minutes)
    try:
        yield
    finally:
        task.cancel()


app = FastAPI(
    title="ALIRA TRACE API",
    description="Professional image-to-vector conversion engine & REST API by ALIRA DIGITAL.",
    version=settings.app_version,
    lifespan=lifespan,
    docs_url="/docs",
    redoc_url="/redoc",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    logger.exception("Unhandled error on %s %s: %s", request.method, request.url.path, exc)
    return JSONResponse(status_code=500, content={"detail": "Internal server error."})


app.include_router(api_router)


@app.get("/")
async def root() -> dict[str, str]:
    return {
        "product": settings.app_name,
        "tagline": "Convert. Refine. Scale.",
        "parent_brand": settings.parent_brand,
        "docs": "/docs",
        "health": f"{settings.api_prefix}/health",
    }
