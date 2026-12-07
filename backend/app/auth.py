"""Who is calling the API?

Renters/website: send the Supabase login token ("JWT") as  Authorization: Bearer <token>.
  A JWT is a signed note from Supabase saying "this is user X". We check the signature,
  so nobody can fake it. Two kinds of Supabase projects exist:
    - legacy: signed with a shared secret (set SUPABASE_JWT_SECRET)
    - new:    signed with a private key; we fetch the public keys (JWKS) from Supabase
Agents: send their host secret key as  Authorization: Bearer <secret>. We compare its
  SHA-256 hash with the one stored in the hosts table.
"""
import hashlib
import secrets
from dataclasses import dataclass

import jwt
from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app import db
from app.config import settings

bearer = HTTPBearer(auto_error=False)
_jwks_client = None


@dataclass
class User:
    id: str
    email: str
    is_admin: bool


def _decode_supabase_jwt(token: str) -> dict:
    global _jwks_client
    options = {"require": ["sub", "exp"]}
    if settings.supabase_jwt_secret:
        return jwt.decode(token, settings.supabase_jwt_secret, algorithms=["HS256"],
                          audience="authenticated", options=options)
    if _jwks_client is None:
        _jwks_client = jwt.PyJWKClient(f"{settings.supabase_url}/auth/v1/.well-known/jwks.json",
                                       cache_keys=True)
    key = _jwks_client.get_signing_key_from_jwt(token).key
    return jwt.decode(token, key, algorithms=["ES256", "RS256"],
                      audience="authenticated", options=options)


def current_user(creds: HTTPAuthorizationCredentials | None = Depends(bearer)) -> User:
    if creds is None:
        raise HTTPException(401, "Please log in")
    try:
        claims = _decode_supabase_jwt(creds.credentials)
    except jwt.PyJWTError as exc:
        raise HTTPException(401, f"Invalid login token: {exc}")

    user_id, email = claims["sub"], claims.get("email") or ""
    with db.transaction() as cur:
        # First visit: remember the user in our own users table
        cur.execute(
            """insert into users (id, email) values (%s, %s)
               on conflict (id) do update set email = excluded.email
               returning is_admin""",
            (user_id, email),
        )
        is_admin = cur.fetchone()["is_admin"]
    return User(id=user_id, email=email, is_admin=is_admin)


def hash_secret(secret: str) -> str:
    return hashlib.sha256(secret.encode()).hexdigest()


def new_host_key() -> tuple[str, str]:
    """A fresh agent key and its hash. Show the key once; store only the hash."""
    secret = "hk_" + secrets.token_urlsafe(32)
    return secret, hash_secret(secret)


def require_admin(user: User = Depends(current_user)) -> User:
    if not user.is_admin:
        raise HTTPException(403, "Admins only")
    return user


def current_host(creds: HTTPAuthorizationCredentials | None = Depends(bearer)) -> dict:
    if creds is None:
        raise HTTPException(401, "Missing host key")
    with db.transaction() as cur:
        cur.execute("select * from hosts where secret_key_hash = %s",
                    (hash_secret(creds.credentials),))
        host = cur.fetchone()
    if host is None:
        raise HTTPException(401, "Unknown host key")
    if host["status"] == "disabled":
        raise HTTPException(403, "Host is disabled")
    return host
