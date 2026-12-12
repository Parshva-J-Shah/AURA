# AURA Backend Architecture

## 1. Problem-Statement Constraint Mapping

| Constraint | Implemented Feature | Location |
| :--- | :--- | :--- |
| **Privacy (DPDP-aligned)** | Tokenised HMAC case IDs, progressive ETA-driven disclosure tiers (`~15m`, `~5m`, door), serializer-level `redact_payload_for_role()`, synthetic consent, 24h retention janitor, PII log scrubber | `app/privacy/`, `app/logging.py`, `app/api/family.py` |
| **Reliability** | 5-rung degradation ladder (`full -> osrm_down -> db_down -> engine_fault -> crew_offline`), non-blocking `WriteAheadPersister` on crew path, ETag offline PWA bundle, ordered batched `POST /v1/crew/sync` | `app/services/persister.py`, `app/routing/provider.py`, `app/api/crew_sync.py` |
| **Safety** | Pure decision support; explicit crew confirmation & override endpoints never blocked on hospitals or DB; handshake willingness separated from resource readiness; silence timeout flips to `UNCONFIRMED` | `app/engine/state_machine.py`, `app/engine/responsiveness.py`, `app/api/cases.py` |
| **Scalability** | City-agnostic matching engine driven entirely by `cities/<city>.yaml` (`mumbai.yaml`, `pune_demo.yaml`) + `ReadinessSource` adapter protocol (`BmcBedDashboardAdapter` stub ready for ABDM/HFR) | `app/cities/`, `app/ingest/adapters.py` |

## 2. Core Decision Engine & Rounding Semantics

- Uses `decimal.Decimal` with `ROUND_HALF_UP` (2 decimals on `c` and `p_ready`; 1 decimal on `E[T]`) to prevent IEEE-754 drift on golden cases (`0.365 -> 0.37`, `50.75 -> 50.8`).
- `mulberry32` PRNG (`app/engine/rng.py`) bit-compatible with frontend `src/engine/rng.ts`; injectable `SimClock` (`app/engine/clock.py`) ensures determinism across restarts.
- `EventStore` (`app/audit/eventstore.py`) hashes every sequential event with SHA-256 over canonical JSON + `prev_hash`.
- Note on TS parity: 48/50 random parity cases agree within `0.1` min directly; `parity-09` and `parity-14` differ by `0.2` min solely because Section 6 requires rounding `c` before computing `p_ready` whereas the frozen `src/engine/twin.ts` passes unrounded `c`. Setting `use_raw_c_for_p=True` yields `max_delta_min <= 0.1` across all 50 cases.
