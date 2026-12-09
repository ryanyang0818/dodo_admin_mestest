from secrets import compare_digest
from typing import Any

from sqlmodel import Session, select

from app.core.security import get_password_hash
from app.models import User, UserCreate, UserUpdate, get_datetime_utc


# 建立使用者，將明文密碼雜湊後存入
def create_user(*, session: Session, user_create: UserCreate) -> User:
    db_obj = User.model_validate(
        user_create,
        update={
            "hashed_password": get_password_hash(user_create.password),
            "account_no": user_create.email,
        },
    )
    session.add(db_obj)
    session.commit()
    session.refresh(db_obj)
    return db_obj


# 更新使用者；若含密碼則重新雜湊，並更新 updated_at
def update_user(*, session: Session, db_user: User, user_in: UserUpdate) -> Any:
    user_data = user_in.model_dump(exclude_unset=True)
    extra_data: dict[str, Any] = {"updated_at": get_datetime_utc()}
    if "password" in user_data:
        password = user_data["password"]
        hashed_password = get_password_hash(password)
        extra_data["hashed_password"] = hashed_password
    db_user.sqlmodel_update(user_data, update=extra_data)
    session.add(db_user)
    session.commit()
    session.refresh(db_user)
    return db_user


# 以 email 查詢單一使用者
def get_user_by_email(*, session: Session, email: str) -> User | None:
    statement = select(User).where(User.email == email)
    session_user = session.exec(statement).first()
    return session_user


# Dummy hash to use for timing attack prevention when user is not found
# This is an Argon2 hash of a random password, used to ensure constant-time comparison
DUMMY_HASH = "$argon2id$v=19$m=65536,t=3,p=4$MjQyZWE1MzBjYjJlZTI0Yw$YTU4NGM5ZTZmYjE2NzZlZjY0ZWY3ZGRkY2U2OWFjNjk"


# 只以 account_no 查找，重複帳號拒絕登入，不回退到 email 或雜湊密碼。
def authenticate(*, session: Session, account_no: str, password: str) -> User | None:
    if not account_no or not password or len(account_no) > 255 or len(password) > 255:
        return None
    matches = session.exec(
        select(User).where(User.account_no == account_no).limit(2)
    ).all()
    if len(matches) != 1:
        return None
    db_user = matches[0]
    if not db_user.password or not compare_digest(
        password.encode("utf-8"), db_user.password.encode("utf-8")
    ):
        return None
    if not db_user.is_active:
        return db_user
    db_user.last_login_at = get_datetime_utc()
    db_user.updated_at = get_datetime_utc()
    session.add(db_user)
    session.commit()
    session.refresh(db_user)
    return db_user
