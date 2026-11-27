"""/auth: register, login, logout, current user."""
from typing import Annotated

from fastapi import APIRouter, Depends, Request, status
from fastapi.security import HTTPAuthorizationCredentials

from app.core.deps import AppSettings, CurrentUser, DbSession, bearer_scheme
from app.schemas.auth import (
    AuthResponse, ChangePasswordRequest, EmailCodeSent, LoginRequest, RegisterRequest, UserResponse, VerifyEmailRequest,
)
from app.services import auth as auth_service

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/register", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
def register(payload: RegisterRequest, request: Request, db: DbSession, settings: AppSettings) -> AuthResponse:
    """Create a *student* account and sign in."""
    request.app.state.limiter.check(request, "register")
    user, token, expires_at = auth_service.register(db, settings, payload.student_id, payload.password, payload.full_name, payload.email)
    return AuthResponse(access_token=token, expires_at=expires_at, user=UserResponse.model_validate(user))


@router.post("/login", response_model=AuthResponse)
def login(payload: LoginRequest, request: Request, db: DbSession, settings: AppSettings) -> AuthResponse:
    request.app.state.limiter.check(request, "login")
    user, token, expires_at = auth_service.login(db, settings, payload.student_id, payload.password)
    return AuthResponse(access_token=token, expires_at=expires_at, user=UserResponse.model_validate(user))


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(
    user: CurrentUser,
    db: DbSession,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer_scheme)],
) -> None:
    auth_service.logout(db, credentials.credentials)


@router.get("/me", response_model=UserResponse)
def get_current_user(user: CurrentUser) -> UserResponse:
    return UserResponse.model_validate(user)


@router.post("/change-password", status_code=status.HTTP_204_NO_CONTENT)
def change_password(
    payload: ChangePasswordRequest,
    request: Request,
    user: CurrentUser,
    db: DbSession,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer_scheme)],
) -> None:
    """Change your own password. Other sessions are signed out; this one stays."""
    request.app.state.limiter.check(request, "password")
    auth_service.change_password(db, user, payload.current_password, payload.new_password, credentials.credentials)


@router.post("/email/send-code", response_model=EmailCodeSent)
def send_email_code(request: Request, user: CurrentUser, db: DbSession, settings: AppSettings) -> EmailCodeSent:
    """Issue a 6-digit email verification code (logged on the server; no mail server yet)."""
    request.app.state.limiter.check(request, "email-code")
    code, expires_at = auth_service.send_email_code(db, settings, user)
    return EmailCodeSent(expires_at=expires_at, dev_code=code if settings.dev_show_otp else None)


@router.post("/email/verify", response_model=UserResponse)
def verify_email(payload: VerifyEmailRequest, request: Request, user: CurrentUser, db: DbSession) -> UserResponse:
    request.app.state.limiter.check(request, "email-verify")
    auth_service.verify_email_code(db, user, payload.code)
    db.refresh(user)
    return UserResponse.model_validate(user)
