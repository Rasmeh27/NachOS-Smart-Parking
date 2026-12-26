from sqlalchemy import create_engine, pool

import app.models  # noqa: F401  (registers the tables)
from alembic import context
from app.core.config import get_config
from app.core.database import Base


def run() -> None:
    url = context.config.get_main_option("sqlalchemy.url") or get_config().sqlalchemy_url
    if context.is_offline_mode():
        context.configure(url=url, target_metadata=Base.metadata, literal_binds=True)
        with context.begin_transaction():
            context.run_migrations()
        return
    engine = create_engine(url, poolclass=pool.NullPool)
    with engine.connect() as connection:
        context.configure(
            connection=connection,
            target_metadata=Base.metadata,
            render_as_batch=engine.dialect.name == "sqlite",
            compare_type=True,
        )
        with context.begin_transaction():
            context.run_migrations()
    engine.dispose()


run()
