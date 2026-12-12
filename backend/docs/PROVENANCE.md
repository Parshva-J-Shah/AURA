# Real vs Simulated Data Provenance

Global disclaimer: **Hospital capability/availability data in this prototype is simulated to a documented schema. Not live hospital data.**

| Category | Source | Provenance Tag | Notes |
| :--- | :--- | :--- | :--- |
| Mumbai map hospital pins & road corridors | OpenStreetMap snapshot (`data/osm_snapshot.json`) | `real` (geo only) | Illustrative scenario uses Hospitals A/B/C; real map pins carry `simulated` readiness statuses. |
| Hospital & ward reference table | BMC / MCGM CSV (`data/bmc_hospitals.csv`) | `real` (reference) | Open data excludes equipment/specialists/live beds. |
| Chronic waterlogging points | BMC monsoon flood list (`data/flood_spots.geojson`) | `real` (`approximate: true`) | Coordinates snapped to road segments; delay penalties are `assumption`. |
| Hourly congestion curve | TomTom-inspired curve (`cities/mumbai.yaml`) | `assumption` | Calibrated (~2.03x evening rush); tunable. |
| Bed / specialist / equipment claims & replies | Simulated feed daemon + personas | `simulated` | Structured to documented `data/schemas/hospital-feed.json`. |
| Ambulance telemetry, SMS outbox & benchmarks | Seeded deterministic engine | `simulated` / `derived` | Never claims "lives saved"; reports `simulation result` metrics honestly. |
