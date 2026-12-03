import logging
import os
import secrets
from typing import Optional
from fastapi import Header, HTTPException, status

logger = logging.getLogger("techstorm.ai.security")
_warned_unconfigured = False


def verify_internal_api_key(
    x_api_key: Optional[str] = Header(default=None, alias="X-API-Key"),
) -> None:
    """Authenticate service-to-service requests using a shared internal API key."""
    global _warned_unconfigured
    expected_key = (os.getenv("AI_ENGINE_API_KEY") or "").strip()

    if not expected_key:
        is_prod = (
            os.getenv("ENVIRONMENT", "").lower() == "production"
            or os.getenv("RENDER", "").lower() == "true"
        )
        if is_prod:
            logger.error("AI_ENGINE_API_KEY is not configured in production; rejecting request.")
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="AI service authentication is not configured.",
            )
        if not _warned_unconfigured:
            logger.warning(
                "AI_ENGINE_API_KEY is not set; allowing unauthenticated requests in non-production mode."
            )
            _warned_unconfigured = True
        return

    if not x_api_key or not secrets.compare_digest(x_api_key.strip(), expected_key):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing internal API key.",
        )
