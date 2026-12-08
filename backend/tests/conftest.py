"""Integration tests run against the real Postgres/ClickHouse/Redis from docker-compose.

Each test creates fresh users/projects (unique emails/UUIDs), so runs are isolated without truncation.
"""
import os
import uuid

os.environ.setdefault("EMBEDDED_WORKER", "false")

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402
from app.workers.ingest_worker import drain_once  # noqa: E402


@pytest.fixture(scope="session")
def client():
    with TestClient(app) as c:
        yield c


def flush_ingest() -> None:
    """Drain the Redis stream into ClickHouse synchronously."""
    for _ in range(20):
        if drain_once("pytest", block_ms=50) == 0:
            break


@pytest.fixture
def auth(client):
    def make(name: str = "Tester"):
        email = f"{uuid.uuid4().hex[:10]}@example.com"
        r = client.post("/auth/register", json={"email": email, "password": "correct-horse-1", "name": name})
        assert r.status_code == 201, r.text
        tok = r.json()
        headers = {"Authorization": f"Bearer {tok['access_token']}"}
        orgs = client.get("/auth/me", headers=headers).json()["organizations"]
        return {"headers": headers, "org_id": orgs[0]["id"], "email": email, "tokens": tok}

    return make


@pytest.fixture
def project(client, auth):
    a = auth()
    r = client.post("/projects", json={"organization_id": a["org_id"], "name": "Shop", "domain": "shop.test"}, headers=a["headers"])
    assert r.status_code == 201, r.text
    return {**a, "project": r.json()}
