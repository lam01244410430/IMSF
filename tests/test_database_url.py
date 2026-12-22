from alembic.config import Config

from app.database_url import (alembic_config_database_url,
                              normalize_database_url)


def test_normalize_bare_postgres_urls_to_psycopg3():
    url = "postgresql://user:secret@example.com:5432/imsf?sslmode=require"
    assert normalize_database_url(url) == (
        "postgresql+psycopg://user:secret@example.com:5432/imsf?sslmode=require"
    )
    assert normalize_database_url("postgres://u:p@example/db") == (
        "postgresql+psycopg://u:p@example/db"
    )


def test_normalize_preserves_explicit_driver_and_other_urls():
    explicit = "postgresql+psycopg://u:p@example/db"
    assert normalize_database_url(explicit) == explicit
    sqlite = "sqlite:///tmp/test.db"
    assert normalize_database_url(sqlite) == sqlite


def test_alembic_config_preserves_percent_encoded_database_url():
    raw = "postgresql://u:p%40ss%25word@example.com:5432/imsf?sslmode=require"
    cfg = Config()
    cfg.set_main_option("sqlalchemy.url", alembic_config_database_url(raw))
    assert cfg.get_main_option("sqlalchemy.url") == raw
