"""Applies the SQL files in backend/migrations/ that haven't run yet.

    python -m app.migrate

Each file runs once; its name is remembered in the schema_migrations table.
Works the same on the local Postgres container and on Supabase.
"""
from pathlib import Path

import psycopg

from app.config import settings

MIGRATIONS_DIR = Path(__file__).resolve().parent.parent / "migrations"


def main() -> None:
    with psycopg.connect(settings.database_url, prepare_threshold=None) as conn:
        conn.execute("create table if not exists schema_migrations "
                     "(name text primary key, applied_at timestamptz not null default now())")
        done = {row[0] for row in conn.execute("select name from schema_migrations")}
        for path in sorted(MIGRATIONS_DIR.glob("*.sql")):
            if path.name in done:
                continue
            print(f"applying {path.name}")
            with conn.transaction():
                conn.execute(path.read_text(encoding="utf-8"))
                conn.execute("insert into schema_migrations (name) values (%s)", (path.name,))
        print("database is up to date")


if __name__ == "__main__":
    main()
