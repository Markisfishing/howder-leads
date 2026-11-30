"""資料庫連線與 session。"""

from collections.abc import Iterator
from functools import lru_cache

from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import NullPool

from app.config import get_settings


@lru_cache
def get_engine() -> Engine:
    settings = get_settings()
    if settings.db_null_pool:  # 雲端函式用完即關，不佔用資料庫的連線數
        return create_engine(settings.database_url, poolclass=NullPool)
    return create_engine(settings.database_url, pool_pre_ping=True)


def get_db() -> Iterator[Session]:
    session = sessionmaker(bind=get_engine(), expire_on_commit=False)()
    try:
        yield session
    finally:
        session.close()
