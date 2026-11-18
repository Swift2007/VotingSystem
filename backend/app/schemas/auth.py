from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator


class AuthCredentials(BaseModel):
    student_id: str = Field(min_length=1, max_length=64)
    password: str = Field(min_length=8, max_length=128)

    @field_validator("student_id", mode="before")
    @classmethod
    def trim_student_id(cls, value: object) -> object:
        return value.strip() if isinstance(value, str) else value


class RegisterRequest(AuthCredentials):
    full_name: str = Field(default="", max_length=120)
    email: str | None = Field(default=None, max_length=200, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


class LoginRequest(AuthCredentials):
    pass


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    student_id: str
    email: str | None = None
    full_name: str
    role: str
    email_verified: bool = False


class RoleUpdate(BaseModel):
    role: Literal["student", "election_admin", "system_admin", "auditor"]


class AuthResponse(BaseModel):
    access_token: str
    token_type: Literal["bearer"] = "bearer"
    expires_at: datetime
    user: UserResponse


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)


class VerifyEmailRequest(BaseModel):
    code: str = Field(min_length=6, max_length=6, pattern=r"^\d{6}$")


class EmailCodeSent(BaseModel):
    sent: bool = True
    expires_at: datetime
    dev_code: str | None = None  # only when DEV_SHOW_OTP=true
