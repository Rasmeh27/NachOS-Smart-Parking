from datetime import datetime
from typing import Annotated

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, PlainSerializer
from pydantic.alias_generators import to_camel

from app.core.clock import iso_z, to_utc

UtcDatetime = Annotated[
    datetime, AfterValidator(to_utc), PlainSerializer(iso_z, return_type=str, when_used="json")
]
Ratio = Annotated[float, Field(ge=0, le=1)]


class ApiModel(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel, populate_by_name=True, serialize_by_alias=True
    )
