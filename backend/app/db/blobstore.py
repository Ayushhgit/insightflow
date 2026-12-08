"""Blob storage for session-replay chunks (gzip JSON). Local filesystem or any S3-compatible bucket."""
from __future__ import annotations

import gzip
import json
import os
from functools import lru_cache
from pathlib import Path
from typing import Any, Protocol

from app.core.config import get_settings


class BlobStore(Protocol):
    def put_json(self, key: str, data: Any) -> int: ...
    def get_json(self, key: str) -> Any: ...
    def delete_prefix(self, prefix: str) -> int: ...


def _encode(data: Any) -> bytes:
    return gzip.compress(json.dumps(data, separators=(",", ":")).encode(), compresslevel=6)


class LocalBlobStore:
    def __init__(self, root: str) -> None:
        self.root = Path(root).resolve()
        self.root.mkdir(parents=True, exist_ok=True)

    def _path(self, key: str) -> Path:
        p = (self.root / key).resolve()
        if self.root not in p.parents:
            raise ValueError("invalid blob key")
        return p

    def put_json(self, key: str, data: Any) -> int:
        p = self._path(key)
        p.parent.mkdir(parents=True, exist_ok=True)
        blob = _encode(data)
        tmp = p.with_suffix(".tmp")
        tmp.write_bytes(blob)
        os.replace(tmp, p)
        return len(blob)

    def get_json(self, key: str) -> Any:
        return json.loads(gzip.decompress(self._path(key).read_bytes()))

    def delete_prefix(self, prefix: str) -> int:
        base = self._path(prefix)
        count = 0
        if base.is_dir():
            for f in base.rglob("*"):
                if f.is_file():
                    f.unlink()
                    count += 1
        return count


class S3BlobStore:
    def __init__(self) -> None:
        import boto3

        s = get_settings()
        self.bucket = s.s3_bucket
        self.s3 = boto3.client(
            "s3",
            endpoint_url=s.s3_endpoint_url,
            region_name=s.s3_region,
            aws_access_key_id=s.s3_access_key_id,
            aws_secret_access_key=s.s3_secret_access_key,
        )

    def put_json(self, key: str, data: Any) -> int:
        blob = _encode(data)
        self.s3.put_object(Bucket=self.bucket, Key=key, Body=blob, ContentType="application/json", ContentEncoding="gzip")
        return len(blob)

    def get_json(self, key: str) -> Any:
        obj = self.s3.get_object(Bucket=self.bucket, Key=key)
        return json.loads(gzip.decompress(obj["Body"].read()))

    def delete_prefix(self, prefix: str) -> int:
        count = 0
        paginator = self.s3.get_paginator("list_objects_v2")
        for page in paginator.paginate(Bucket=self.bucket, Prefix=prefix):
            keys = [{"Key": o["Key"]} for o in page.get("Contents", [])]
            if keys:
                self.s3.delete_objects(Bucket=self.bucket, Delete={"Objects": keys})
                count += len(keys)
        return count


@lru_cache
def get_blobstore() -> BlobStore:
    s = get_settings()
    return S3BlobStore() if s.s3_bucket else LocalBlobStore(s.blob_local_dir)
