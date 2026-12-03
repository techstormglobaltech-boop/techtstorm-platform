import logging
import os
from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.api.endpoints import (
    blog,
    code_reviewer,
    course_generator,
    newsletter,
    quiz,
    reports,
)
from app.api.security import verify_internal_api_key

logging.basicConfig(
    level=os.getenv("LOG_LEVEL", "INFO").upper(),
    format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
)

app = FastAPI(title="TechStorm AI Engine", version="1.2.0")

raw_origins = (os.getenv("ALLOWED_ORIGINS") or "").strip()
allowed_origins = [o.strip() for o in raw_origins.split(",") if o.strip()]

if allowed_origins:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=allowed_origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["Content-Type", "X-API-Key"],
    )


@app.get("/")
def read_root():
    return {"status": "ok", "service": "techstorm-ai"}


auth_dependencies = [Depends(verify_internal_api_key)]

app.include_router(
    course_generator.router,
    prefix="/api/v1/course",
    tags=["course"],
    dependencies=auth_dependencies,
)
app.include_router(
    reports.router,
    prefix="/api/v1/reports",
    tags=["reports"],
    dependencies=auth_dependencies,
)
app.include_router(
    quiz.router,
    prefix="/api/v1/quiz",
    tags=["quiz"],
    dependencies=auth_dependencies,
)
app.include_router(
    newsletter.router,
    prefix="/api/v1/newsletter",
    tags=["newsletter"],
    dependencies=auth_dependencies,
)
app.include_router(
    code_reviewer.router,
    prefix="/api/v1/code-review",
    tags=["code-review"],
    dependencies=auth_dependencies,
)
app.include_router(
    blog.router,
    prefix="/api/v1/blog",
    tags=["blog"],
    dependencies=auth_dependencies,
)
