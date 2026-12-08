"""Redis fixed-window rate limiter. Fails open if Redis is unavailable (logged), so tracking never blocks."""
import logging
import time

from fastapi import HTTPException, status

from app.db.redis import get_redis

log = logging.getLogger(__name__)


def check_rate_limit(bucket: str, limit: int, window_s: int = 60) -> None:
    key = f"rl:{bucket}:{int(time.time() // window_s)}"
    try:
        r = get_redis()
        pipe = r.pipeline()
        pipe.incr(key)
        pipe.expire(key, window_s + 1)
        count, _ = pipe.execute()
    except Exception:  # noqa: BLE001
        log.warning("rate limiter unavailable; allowing request")
        return
    if int(count) > limit:
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS, "Rate limit exceeded", headers={"Retry-After": str(window_s)}
        )
