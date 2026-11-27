"""Sign-up, sign-in, sessions and lockout (database-backed).

* Passwords are hashed with PBKDF2 (app/core/security.py).
* After `max_failed_logins` wrong passwords the account is locked for
  `lockout_minutes` (brute-force protection).
* Unknown student IDs still run a password hash so response time doesn't
  reveal which IDs exist.
* Self-registration always creates a *student*. Admin and auditor accounts
  are created by scripts/seed_demo.py or `create_user()`.
"""
import hmac
import logging
import secrets
from datetime import timedelta

from sqlalchemy import delete, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import Settings
from app.core.audit import audit
from app.core.security import DUMMY_PASSWORD_HASH, hash_password, hash_token, new_token, verify_password
from app.core.timeutil import as_utc, utcnow
from app.models import AuthSession, User
from app.models.user import ROLES
from app.services.errors import BadRequest, Conflict, Locked, Unauthorized

log = logging.getLogger("app")
_MAX_CODE_ATTEMPTS = 5


def create_user(db: Session, student_id: str, password: str, full_name: str = "", role: str = "student",
                email: str | None = None) -> User:
    """Insert a user (any role). Raises Conflict if the student ID exists. Does not commit."""
    if role not in ROLES:
        raise BadRequest(f"unknown role {role!r}")
    # Sign-in ignores case, so uniqueness must too (one person, one account).
    if db.scalar(select(User.id).where(func.lower(User.student_id) == student_id.lower())) is not None:
        db.rollback()
        raise Conflict("That registration number or email is already registered")
    user = User(student_id=student_id, full_name=full_name, password_hash=hash_password(password), role=role,
                email=email.strip().lower() if email else None)
    db.add(user)
    try:
        db.flush()
    except IntegrityError as error:
        db.rollback()
        raise Conflict("That registration number or email is already registered") from error
    return user


def _issue_session(db: Session, settings: Settings, user: User) -> tuple[str, object]:
    token = new_token()
    expires_at = utcnow() + timedelta(minutes=settings.token_ttl_minutes)
    db.add(AuthSession(token_hash=hash_token(token), user_id=user.id, expires_at=expires_at))
    return token, expires_at


def register(db: Session, settings: Settings, student_id: str, password: str, full_name: str = "",
             email: str | None = None):
    """Create a student account and sign it in. Returns (user, token, expires_at)."""
    user = create_user(db, student_id, password, full_name, "student", email)
    token, expires_at = _issue_session(db, settings, user)
    audit(db, user.id, "user_registered")
    db.commit()
    return user, token, expires_at


def login(db: Session, settings: Settings, student_id: str, password: str):
    """Check credentials. Returns (user, token, expires_at) or raises Unauthorized/Locked."""
    # Sign in with the registration number or the school email (both case-insensitive).
    who = student_id.strip().lower()
    user = db.scalars(select(User).where(or_(func.lower(User.student_id) == who, User.email == who))).first()
    if user is None:
        verify_password(password, DUMMY_PASSWORD_HASH)  # equalise timing
        db.rollback()
        raise Unauthorized("Invalid student ID or password")

    now = utcnow()
    if user.locked_until is not None and as_utc(user.locked_until) > now:
        db.rollback()
        raise Locked("Too many failed sign-in attempts. Try again later.")

    if not verify_password(password, user.password_hash):
        user.failed_logins += 1
        if user.failed_logins >= settings.max_failed_logins:
            user.locked_until = now + timedelta(minutes=settings.lockout_minutes)
            user.failed_logins = 0
            audit(db, user.id, "account_locked")
        db.commit()
        raise Unauthorized("Invalid student ID or password")

    user.failed_logins = 0
    user.locked_until = None
    token, expires_at = _issue_session(db, settings, user)
    if user.role != "student":
        audit(db, user.id, "staff_login", role=user.role)
    db.commit()
    return user, token, expires_at


def user_for_token(db: Session, token: str) -> User | None:
    """Resolve a bearer token to its user, or None if unknown/expired."""
    session = db.get(AuthSession, hash_token(token))
    if session is None or as_utc(session.expires_at) <= utcnow():
        return None
    return db.get(User, session.user_id)


def logout(db: Session, token: str) -> None:
    db.execute(delete(AuthSession).where(AuthSession.token_hash == hash_token(token)))
    db.commit()


def change_password(db: Session, user: User, current_password: str, new_password: str, keep_token: str) -> None:
    """Change the password after checking the current one; signs out every other session."""
    if not verify_password(current_password, user.password_hash):
        db.rollback()
        raise BadRequest("Current password is incorrect")
    if new_password == current_password:
        db.rollback()
        raise BadRequest("Choose a password different from the current one")
    user.password_hash = hash_password(new_password)
    db.execute(delete(AuthSession).where(AuthSession.user_id == user.id, AuthSession.token_hash != hash_token(keep_token)))
    audit(db, user.id, "password_changed")
    db.commit()


def send_email_code(db: Session, settings: Settings, user: User):
    """Create a 6-digit code for the account's email. There is no mail server, so the code is
    written to the server log (and returned when DEV_SHOW_OTP=true). Returns (code, expires_at)."""
    if not user.email:
        db.rollback()
        raise BadRequest("This account has no email address")
    if user.email_verified:
        db.rollback()
        raise Conflict("Email is already verified")
    code = f"{secrets.randbelow(1_000_000):06d}"
    user.email_code_hash = hash_token(code)
    user.email_code_expires = utcnow() + timedelta(minutes=settings.email_code_ttl_minutes)
    user.email_code_attempts = 0
    audit(db, user.id, "email_code_sent")
    db.commit()
    log.warning("EMAIL VERIFICATION CODE for %s <%s>: %s (no mail server configured)", user.student_id, user.email, code)
    return code, user.email_code_expires


def verify_email_code(db: Session, user: User, code: str) -> None:
    if user.email_verified:
        return
    if (not user.email_code_hash or user.email_code_expires is None or as_utc(user.email_code_expires) <= utcnow()
            or user.email_code_attempts >= _MAX_CODE_ATTEMPTS):
        db.rollback()
        raise BadRequest("That code has expired. Request a new one.")
    if not hmac.compare_digest(hash_token(code), user.email_code_hash):
        user.email_code_attempts += 1
        db.commit()
        raise BadRequest("That code is incorrect.")
    user.email_verified = True
    user.email_code_hash = None
    user.email_code_expires = None
    audit(db, user.id, "email_verified")
    db.commit()
