from __future__ import annotations

from app.models.events import EventEnvelope


def channels_for_event(event: EventEnvelope) -> set[str]:
    channels = {"global"}
    if event.case_id:
        channels.add(f"case:{event.case_id}")
    hosp_id = event.payload.get("hospital_id") or event.payload.get("hospitalId")
    if isinstance(hosp_id, str) and hosp_id:
        channels.add(f"hospital:{hosp_id}")
    amb_id = event.payload.get("ambulance_id") or event.payload.get("ambulanceId")
    if isinstance(amb_id, str) and amb_id:
        channels.add(f"ambulance:{amb_id}")
    bench_id = event.payload.get("benchmark_id")
    if isinstance(bench_id, str) and bench_id:
        channels.add(f"benchmark:{bench_id}")
    ev_type = str(event.type)
    if ev_type.startswith("weather.") or ev_type.startswith("flood."):
        channels.add("weather")
    return channels
