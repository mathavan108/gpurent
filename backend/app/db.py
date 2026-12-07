"""Database connection pool.

Usage:
    with db.transaction() as cur:
        cur.execute("select ...", (param,))
        row = cur.fetchone()          # rows come back as dicts
Everything inside the `with` block is one transaction: all of it is saved, or none of it.
"""
from contextlib import contextmanager

from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from app.config import settings

pool = ConnectionPool(
    settings.database_url,
    min_size=1,
    max_size=10,
    open=False,  # opened when the app starts
    # prepare_threshold=None: needed for Supabase's connection pooler
    kwargs={"row_factory": dict_row, "prepare_threshold": None},
)


@contextmanager
def transaction():
    with pool.connection() as conn:
        with conn.transaction():
            with conn.cursor() as cur:
                yield cur
