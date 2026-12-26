"""Statistics from observed data only. Percentages are over the time each spot could be seen."""

from collections import defaultdict
from collections.abc import Iterable, Iterator
from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

from app.core.database import Database
from app.models import SessionRow
from app.repositories import records
from app.schemas import Stats
from app.schemas.contract import AlertStat, DailyStat, HourlyStat, TurnoverStat, ZoneStat

HOUR = timedelta(hours=1)


def _mean(values: Iterable[float]) -> float | None:
    items = list(values)
    return round(sum(items) / len(items), 1) if items else None


def _percent(occupied: float, observed: float) -> float | None:
    return round(100 * occupied / observed, 1) if observed > 0 else None


def split_by_hour(
    start: datetime, end: datetime, tz: ZoneInfo
) -> Iterator[tuple[date, int, float]]:
    """Cuts a UTC range at the local hours: (local date, hour, seconds)."""
    cursor = start
    while cursor < end:
        local = cursor.astimezone(tz)
        into_hour = timedelta(
            minutes=local.minute, seconds=local.second, microseconds=local.microsecond
        )
        # Advancing in UTC keeps the length right across daylight-saving changes.
        stop = min(end, cursor + HOUR - into_hour)
        yield local.date(), local.hour, (stop - cursor).total_seconds()
        cursor = stop


def _complete_durations(
    sessions: Iterable[SessionRow], start: datetime, end: datetime
) -> list[float]:
    """Only stays whose arrival and departure were both seen have a real duration."""
    return [
        (row.ended_at - row.started_at).total_seconds()
        for row in sessions
        if row.end_reason == "departure" and row.arrival_known and start <= row.ended_at < end
    ]


class StatsService:
    def __init__(self, database: Database, tz: ZoneInfo) -> None:
        self._database = database
        self._tz = tz

    def compute(self, start: datetime, end: datetime, zone_id: str | None, now: datetime) -> Stats:
        with self._database.session() as db:
            spots = [
                (row.spot.id, row.spot.zone_id, row.spot.zone.camera_id)
                for row in records.spot_states(db)
                if zone_id is None or row.spot.zone_id == zone_id
            ]
            zone_of = {spot: zone for spot, zone, _ in spots}
            cameras = {camera for _, _, camera in spots}
            sessions = [
                row
                for row in records.sessions_overlapping(db, start, end)
                if zone_id is None or row.zone_id == zone_id
            ]
            intervals = [
                row
                for row in records.intervals_overlapping(db, start, end)
                if row.spot_id in zone_of
            ]
            alerts = [
                row
                for row in records.alerts_created(db, start, end)
                if zone_id is None
                or (
                    set(row.spot_ids) & zone_of.keys() if row.spot_ids else row.camera_id in cameras
                )
            ]

        occupied: dict[tuple[str, date, int], float] = defaultdict(float)
        observed: dict[tuple[str, date, int], float] = defaultdict(float)
        for row in intervals:
            for day, hour, seconds in split_by_hour(
                max(row.started_at, start), min(row.ended_at, end), self._tz
            ):
                observed[row.spot_id, day, hour] += seconds
                if row.occupied:
                    occupied[row.spot_id, day, hour] += seconds

        def ratio(**match: object) -> float | None:
            def total(source: dict[tuple[str, date, int], float]) -> float:
                return sum(
                    seconds
                    for (spot, day, _), seconds in source.items()
                    if match.get("zone") in (None, zone_of[spot])
                    and match.get("day") in (None, day)
                )

            return _percent(total(occupied), total(observed))

        started = [row for row in sessions if start <= row.started_at < end]
        entries = [row for row in started if row.arrival_known]
        entry_slots = [row.started_at.astimezone(self._tz) for row in entries]
        exits = [
            row for row in sessions if row.end_reason == "departure" and start <= row.ended_at < end
        ]
        moment = min(end, now)
        active = [
            row
            for row in sessions
            if row.started_at <= moment and (row.ended_at is None or row.ended_at > moment)
        ]

        first, last = start.astimezone(self._tz).date(), end.astimezone(self._tz)
        # An end exactly at local midnight does not include the day that starts there.
        final = (last - timedelta(microseconds=1)).date()
        days = [first + timedelta(days=offset) for offset in range((final - first).days + 1)]
        zones = list(dict.fromkeys(zone for _, zone, _ in spots))

        return Stats(
            from_=start,
            to=end,
            zone_id=zone_id,
            entries=len(entries),
            exits=len(exits),
            active_sessions=len(active),
            avg_duration_sec=_mean(_complete_durations(sessions, start, end)),
            occupancy_pct=ratio(),
            hourly=[
                HourlyStat(
                    hour=hour,
                    entries=sum(1 for at in entry_slots if at.hour == hour),
                    avg_occupied=self._average_occupied(hour, occupied, observed),
                )
                for hour in range(24)
            ],
            daily=[
                DailyStat(
                    date=day.isoformat(),
                    entries=sum(1 for at in entry_slots if at.date() == day),
                    occupancy_pct=ratio(day=day),
                )
                for day in days
            ],
            by_zone=[
                ZoneStat(
                    zone_id=zone,
                    entries=sum(1 for row in entries if row.zone_id == zone),
                    avg_duration_sec=_mean(
                        _complete_durations(
                            (row for row in sessions if row.zone_id == zone), start, end
                        )
                    ),
                    occupancy_pct=ratio(zone=zone),
                )
                for zone in zones
            ],
            turnover=[
                TurnoverStat(
                    spot_id=spot,
                    zone_id=zone,
                    sessions=sum(1 for row in started if row.spot_id == spot),
                    avg_duration_sec=_mean(
                        _complete_durations(
                            (row for row in sessions if row.spot_id == spot), start, end
                        )
                    ),
                )
                for spot, zone, _ in spots
            ],
            alerts=AlertStat(
                total=len(alerts),
                open=sum(1 for row in alerts if row.status == "open"),
                dismissed=sum(1 for row in alerts if row.status == "dismissed"),
                confirmed=sum(1 for row in alerts if row.status == "confirmed"),
            ),
        )

    @staticmethod
    def _average_occupied(
        hour: int,
        occupied: dict[tuple[str, date, int], float],
        observed: dict[tuple[str, date, int], float],
    ) -> float:
        """Expected occupied spots at that hour: the sum of each spot's own occupancy rate."""
        busy: dict[str, float] = defaultdict(float)
        seen: dict[str, float] = defaultdict(float)
        for (spot, _, slot), seconds in observed.items():
            if slot == hour:
                seen[spot] += seconds
                busy[spot] += occupied.get((spot, _, slot), 0.0)
        return round(sum(busy[spot] / seconds for spot, seconds in seen.items() if seconds > 0), 2)


def default_range(now: datetime) -> tuple[datetime, datetime]:
    return now.astimezone(UTC) - timedelta(days=7), now
