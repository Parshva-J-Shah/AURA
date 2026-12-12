from __future__ import annotations

import asyncio
import json
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.audit.chain import (
    GENESIS_PREV_HASH,
    canonical_event_json,
    compute_chain_hash,
    serialize_payload,
)
from app.audit.verify import ChainVerificationResult, verify_event_records
from app.models.db import EventORM
from app.models.events import EventEnvelope
from app.models.schemas import Provenance, Role


class EventStore:
    """Append-only hash-chained event store with in-memory fallback if DB fails."""

    def __init__(self, session_factory: async_sessionmaker[AsyncSession] | None = None) -> None:
        self._session_factory = session_factory
        self._lock = asyncio.Lock()
        self._memory_log: list[EventEnvelope] = []
        self._next_seq = 1
        self._chain_tip = GENESIS_PREV_HASH
        self.db_degraded = False

    async def bootstrap_from_db(self) -> None:
        if self._session_factory is None:
            return
        async with self._lock:
            try:
                async with self._session_factory() as session:
                    rows = (
                        (await session.execute(select(EventORM).order_by(EventORM.seq.asc())))
                        .scalars()
                        .all()
                    )
                self._memory_log.clear()
                for r in rows:
                    self._memory_log.append(
                        EventEnvelope(
                            seq=r.seq,
                            id=r.id,
                            type=r.type,
                            sim_ts=r.sim_ts,
                            wall_ts=r.wall_ts,
                            cause_id=r.cause_id,
                            actor_role=r.actor_role,
                            case_id=r.case_id,
                            payload=json.loads(r.payload_json),
                            provenance=Provenance(r.provenance),
                            prev_hash=r.prev_hash,
                            hash=r.hash,
                        )
                    )
                if self._memory_log:
                    last = self._memory_log[-1]
                    self._next_seq = last.seq + 1
                    self._chain_tip = last.hash
                else:
                    self._next_seq = 1
                    self._chain_tip = GENESIS_PREV_HASH
                self.db_degraded = False
            except Exception:
                self.db_degraded = True

    async def append(
        self,
        *,
        event_id: str,
        event_type: str,
        sim_ts: float,
        wall_ts: str,
        actor_role: Role | str = Role.ADMIN,
        case_id: str | None = None,
        cause_id: str | None = None,
        payload: dict[str, Any] | None = None,
        provenance: Provenance = Provenance.SIMULATED,
    ) -> EventEnvelope:
        body = payload or {}
        payload_json = serialize_payload(body)
        role_str = actor_role.value if isinstance(actor_role, Role) else str(actor_role)

        async with self._lock:
            seq = self._next_seq
            prev_hash = self._chain_tip
            canonical = canonical_event_json(
                event_id=event_id,
                sim_ts=sim_ts,
                wall_ts=wall_ts,
                event_type=event_type,
                cause_id=cause_id,
                actor_role=role_str,
                case_id=case_id,
                payload_json=payload_json,
                provenance=provenance.value,
            )
            ev_hash = compute_chain_hash(prev_hash, canonical)

            if self._session_factory is not None:
                try:
                    async with self._session_factory() as session:
                        row = EventORM(
                            seq=seq,
                            id=event_id,
                            sim_ts=sim_ts,
                            wall_ts=wall_ts,
                            type=event_type,
                            cause_id=cause_id,
                            actor_role=role_str,
                            case_id=case_id,
                            payload_json=payload_json,
                            provenance=provenance.value,
                            prev_hash=prev_hash,
                            hash=ev_hash,
                        )
                        session.add(row)
                        await session.commit()
                    self.db_degraded = False
                except Exception:
                    self.db_degraded = True

            env = EventEnvelope(
                seq=seq,
                id=event_id,
                type=event_type,
                sim_ts=sim_ts,
                wall_ts=wall_ts,
                cause_id=cause_id,
                actor_role=role_str,
                case_id=case_id,
                payload=body,
                provenance=provenance,
                prev_hash=prev_hash,
                hash=ev_hash,
            )
            self._memory_log.append(env)
            self._next_seq = seq + 1
            self._chain_tip = ev_hash
            return env

    async def verify_chain(self) -> ChainVerificationResult:
        if self._session_factory is not None and not self.db_degraded:
            try:
                async with self._session_factory() as session:
                    rows = (
                        (await session.execute(select(EventORM).order_by(EventORM.seq.asc())))
                        .scalars()
                        .all()
                    )
                return verify_event_records(rows)
            except Exception:
                self.db_degraded = True

        # Fallback verification over in-memory log
        class _MemRec:
            def __init__(self, e: EventEnvelope) -> None:
                self.seq = e.seq
                self.id = e.id
                self.sim_ts = e.sim_ts
                self.wall_ts = e.wall_ts
                self.type = str(e.type)
                self.cause_id = e.cause_id
                self.actor_role = str(e.actor_role)
                self.case_id = e.case_id
                self.payload_json = serialize_payload(e.payload)
                self.provenance = e.provenance.value
                self.prev_hash = e.prev_hash
                self.hash = e.hash

        return verify_event_records([_MemRec(e) for e in self._memory_log])

    async def list_events(
        self, case_id: str | None = None, up_to_seq: int | None = None
    ) -> list[EventEnvelope]:
        events = list(self._memory_log)
        if self._session_factory is not None and not self.db_degraded:
            try:
                async with self._session_factory() as session:
                    stmt = select(EventORM).order_by(EventORM.seq.asc())
                    if case_id is not None:
                        stmt = stmt.where(EventORM.case_id == case_id)
                    if up_to_seq is not None:
                        stmt = stmt.where(EventORM.seq <= up_to_seq)
                    rows = (await session.execute(stmt)).scalars().all()
                return [
                    EventEnvelope(
                        seq=r.seq,
                        id=r.id,
                        type=r.type,
                        sim_ts=r.sim_ts,
                        wall_ts=r.wall_ts,
                        cause_id=r.cause_id,
                        actor_role=r.actor_role,
                        case_id=r.case_id,
                        payload=json.loads(r.payload_json),
                        provenance=Provenance(r.provenance),
                        prev_hash=r.prev_hash,
                        hash=r.hash,
                    )
                    for r in rows
                ]
            except Exception:
                self.db_degraded = True

        if case_id is not None:
            events = [e for e in events if e.case_id == case_id]
        if up_to_seq is not None:
            events = [e for e in events if e.seq <= up_to_seq]
        return events

    def clear_memory(self) -> None:
        self._memory_log.clear()
        self._next_seq = 1
        self._chain_tip = GENESIS_PREV_HASH

    async def reset_store(self) -> None:
        from sqlalchemy import delete

        async with self._lock:
            self._memory_log.clear()
            self._next_seq = 1
            self._chain_tip = GENESIS_PREV_HASH
            if self._session_factory is not None:
                try:
                    async with self._session_factory() as session:
                        await session.execute(delete(EventORM))
                        await session.commit()
                    self.db_degraded = False
                except Exception:
                    self.db_degraded = True

    @property
    def chain_tip(self) -> str:
        return self._chain_tip

    @property
    def count(self) -> int:
        return len(self._memory_log)
