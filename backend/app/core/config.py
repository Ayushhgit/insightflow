from functools import lru_cache

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Environment-driven configuration. See .env.example for documentation."""

    model_config = SettingsConfigDict(env_file=(".env", "../.env"), extra="ignore")

    app_env: str = "development"
    log_level: str = "INFO"
    public_api_url: str = "http://localhost:8000"
    cors_origins: list[str] = Field(default_factory=lambda: ["http://localhost:5173", "http://localhost:8080"])

    database_url: str = "postgresql+psycopg://insightflow:insightflow@localhost:5433/insightflow"

    clickhouse_host: str = "localhost"
    clickhouse_port: int = 8123
    clickhouse_user: str = "insightflow"
    clickhouse_password: str = "insightflow"
    clickhouse_database: str = "insightflow"

    redis_url: str = "redis://localhost:6380/0"
    ingest_stream: str = "insightflow:ingest"
    ingest_group: str = "ingest-workers"
    # Run the stream consumer inside the API process (dev convenience). In production run
    # `python -m app.workers.ingest_worker` as separate processes and set this false.
    embedded_worker: bool = True
    worker_batch_size: int = 500
    worker_block_ms: int = 1000

    jwt_secret: str = "dev-insecure-change-me-please-32bytes!!"
    jwt_algorithm: str = "HS256"
    access_token_minutes: int = 30
    refresh_token_days: int = 30

    # Blob storage for replay chunks: local filesystem by default, any S3-compatible store when bucket set.
    blob_local_dir: str = "./data/blobs"
    s3_bucket: str | None = None
    s3_endpoint_url: str | None = None
    s3_region: str = "us-east-1"
    s3_access_key_id: str | None = None
    s3_secret_access_key: str | None = None

    rate_limit_auth_per_minute: int = 20
    rate_limit_ingest_per_minute: int = 6000
    max_ingest_body_bytes: int = 5 * 1024 * 1024
    max_events_per_batch: int = 500

    anthropic_api_key: str | None = None
    ai_model: str = "claude-opus-5-5"

    sdk_dist_dir: str = "../sdk/dist"
    trust_proxy_country_header: bool = True


DEV_JWT_SECRET = "dev-insecure-change-me-please-32bytes!!"


@lru_cache
def get_settings() -> Settings:
    s = Settings()
    if s.app_env == "production" and (s.jwt_secret == DEV_JWT_SECRET or len(s.jwt_secret) < 32):
        raise RuntimeError("JWT_SECRET must be set to a random value of at least 32 characters in production")
    return s
