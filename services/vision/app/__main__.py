import uvicorn

from app.config import get_config
from app.main import create_app, setup_logging

if __name__ == "__main__":
    setup_logging()
    config = get_config()
    uvicorn.run(
        create_app(),
        host=config.vision_host,
        port=config.vision_port,
        access_log=False,
        # An open video stream must not keep the service alive.
        timeout_graceful_shutdown=3,
    )
