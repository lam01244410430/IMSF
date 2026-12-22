"""Database URL normalisation for deployment platforms."""


def normalize_database_url(url: str) -> str:
    """Return a SQLAlchemy URL using the installed psycopg 3 driver.

    Managed Postgres providers commonly expose ``postgresql://`` (or the
    legacy ``postgres://``) scheme. SQLAlchemy treats the bare scheme as the
    psycopg2 driver, while IMSF installs psycopg 3. Preserve every other
    part of the URL, including credentials, host, database and query string.
    """
    if url.startswith("postgresql://"):
        return "postgresql+psycopg://" + url[len("postgresql://"):]
    if url.startswith("postgres://"):
        return "postgresql+psycopg://" + url[len("postgres://"):]
    return url


def alembic_config_database_url(url: str) -> str:
    """Escape a URL for Alembic's ConfigParser-backed main option."""
    return url.replace("%", "%%")
