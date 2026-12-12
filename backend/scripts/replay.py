from __future__ import annotations

import asyncio
from pathlib import Path
from tempfile import TemporaryDirectory

from app.api.chaos import execute_chaos_cascade
from app.config import Settings
from app.deps import build_runtime_container
from app.models.events import DomainEventType
from app.models.schemas import Role


async def run_deterministic_replay(seed: int = 202604) -> tuple[str, int]:
    """Execute identical seeded chaos cascade in an isolated temporary DB and return chain hash."""
    with TemporaryDirectory() as tmp:
        db_url = f"sqlite+aiosqlite:///{(Path(tmp) / 'replay.db').as_posix()}"
        settings = Settings(database_url=db_url, seed=seed)
        container = await build_runtime_container(settings)
        try:
            w = container.world
            w.load_defaults_in_memory()
            await w.emit(
                event_type=DomainEventType.SIM_RESET.value,
                actor_role=Role.DISPATCHER,
                payload={"seed": seed},
            )
            await execute_chaos_cascade(w, event_name="hindmata_flooded")
            await execute_chaos_cascade(w, event_name="second_emergency")
            await execute_chaos_cascade(w, event_name="hospital_b_cath_unavailable")
            return container.event_store.chain_tip, container.event_store.count
        finally:
            await container.close()


def main() -> None:
    hash1, count1 = asyncio.run(run_deterministic_replay(202604))
    hash2, count2 = asyncio.run(run_deterministic_replay(202604))
    match = hash1 == hash2 and count1 == count2
    print(f"Replay 1: events={count1} chain_hash={hash1}")
    print(f"Replay 2: events={count2} chain_hash={hash2}")
    print(f"Deterministic parity: {'PASS' if match else 'FAIL'}")
    if not match:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
