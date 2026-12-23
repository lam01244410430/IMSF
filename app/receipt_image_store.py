"""Durable receipt image storage.

Local development keeps images under ``RECEIPT_STORAGE_DIR``. When an
S3-compatible bucket is configured (Altare U3 sets ``S3_ENDPOINT``,
``S3_REGION`` and ``S3_BUCKET`` plus AWS credentials), receipt images are
stored as objects and both web and worker processes can read the same bytes.
"""

import os

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError


class ReceiptImageStoreError(RuntimeError):
    """Object storage is configured but cannot complete the operation."""


class ReceiptImageNotFoundError(ReceiptImageStoreError):
    """The configured object does not exist."""


def object_storage_enabled() -> bool:
    return bool(os.environ.get("S3_BUCKET"))


def receipt_object_key(household_id, receipt_id, ext: str) -> str:
    return f"receipts/{household_id}/{receipt_id}{ext}"


def _s3_client():
    endpoint = os.environ.get("S3_ENDPOINT") or os.environ.get(
        "AWS_ENDPOINT_URL_S3")
    region = os.environ.get("S3_REGION") or os.environ.get("AWS_REGION")
    kwargs = {}
    if endpoint:
        kwargs["endpoint_url"] = endpoint
    if region:
        kwargs["region_name"] = region
    return boto3.client(
        "s3",
        config=Config(
            s3={"addressing_style": "path"},
            connect_timeout=3,
            read_timeout=30,
            retries={"max_attempts": 2},
        ),
        **kwargs,
    )


def _error_code(exc: ClientError) -> str:
    return str(exc.response.get("Error", {}).get("Code", ""))


def _is_not_found(exc: ClientError) -> bool:
    return _error_code(exc) in ("NoSuchKey", "NotFound", "404")


def put_object_image(key: str, content: bytes, content_type: str) -> None:
    try:
        _s3_client().put_object(
            Bucket=os.environ["S3_BUCKET"],
            Key=key,
            Body=content,
            ContentType=content_type,
        )
    except (BotoCoreError, ClientError) as exc:
        raise ReceiptImageStoreError(
            f"cannot store receipt image object {key}: {exc}") from exc


def delete_object_image(key: str) -> None:
    try:
        _s3_client().delete_object(Bucket=os.environ["S3_BUCKET"], Key=key)
    except (BotoCoreError, ClientError) as exc:
        raise ReceiptImageStoreError(
            f"cannot delete receipt image object {key}: {exc}") from exc


def object_image_exists(key: str) -> bool:
    try:
        _s3_client().head_object(Bucket=os.environ["S3_BUCKET"], Key=key)
        return True
    except ClientError as exc:
        if _is_not_found(exc):
            return False
        raise ReceiptImageStoreError(
            f"cannot check receipt image object {key}: {exc}") from exc
    except BotoCoreError as exc:
        raise ReceiptImageStoreError(
            f"cannot check receipt image object {key}: {exc}") from exc


def read_object_image(key: str) -> bytes:
    try:
        response = _s3_client().get_object(
            Bucket=os.environ["S3_BUCKET"], Key=key)
        return response["Body"].read()
    except ClientError as exc:
        if _is_not_found(exc):
            raise ReceiptImageNotFoundError(
                f"receipt image object {key} not found") from exc
        raise ReceiptImageStoreError(
            f"cannot read receipt image object {key}: {exc}") from exc
    except BotoCoreError as exc:
        raise ReceiptImageStoreError(
            f"cannot read receipt image object {key}: {exc}") from exc
