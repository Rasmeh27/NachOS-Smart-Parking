import logging

import uvicorn

from app.core.config import get_config
from app.main import create_app

if __name__ == "__main__":
    logging.basicConfig(
        level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s"
    )
    logging.getLogger("alembic").setLevel(logging.WARNING)
    config = get_config()
    uvicorn.run(
        create_app(config),
        host=config.api_host,
        port=config.api_port,
        access_log=False,
        # Open WebSockets must not keep the process alive after Ctrl+C.
        timeout_graceful_shutdown=3,
    )
