from __future__ import annotations

import json
from typing import Any

from app.config import BACKEND_ROOT
from app.main import create_app
from app.models.events import EventEnvelope, FrontendBusEvent


def _openapi_type_to_ts(schema: dict[str, Any], schemas: dict[str, Any]) -> str:
    if "$ref" in schema:
        ref = str(schema["$ref"]).split("/")[-1]
        return ref
    if "anyOf" in schema:
        opts = [_openapi_type_to_ts(opt, schemas) for opt in schema["anyOf"]]
        return " | ".join(dict.fromkeys(opts))
    if "enum" in schema:
        return " | ".join(json.dumps(v) for v in schema["enum"])
    t = schema.get("type")
    if t == "string":
        return "string"
    if t in ("integer", "number"):
        return "number"
    if t == "boolean":
        return "boolean"
    if t == "null":
        return "null"
    if t == "array":
        inner = _openapi_type_to_ts(schema.get("items", {}), schemas)
        return f"Array<{inner}>"
    if t == "object":
        return "Record<string, unknown>"
    return "unknown"


def generate_all_artifacts() -> dict[str, str]:
    app = create_app()
    openapi = app.openapi()

    schemas_dir = BACKEND_ROOT / "data" / "schemas"
    schemas_dir.mkdir(parents=True, exist_ok=True)
    integ_dir = BACKEND_ROOT / "integration"
    integ_dir.mkdir(parents=True, exist_ok=True)

    # 1. Publish JSON Schemas under backend/data/schemas/
    ev_schema = EventEnvelope.model_json_schema()
    ev_schema["$schema"] = "https://json-schema.org/draft/2020-12/schema"
    ev_path = schemas_dir / "event-envelope.json"
    ev_path.write_text(json.dumps(ev_schema, indent=2), encoding="utf-8")

    bus_schema = FrontendBusEvent.model_json_schema()
    bus_schema["$schema"] = "https://json-schema.org/draft/2020-12/schema"
    bus_path = schemas_dir / "frontend-bus-event.json"
    bus_path.write_text(json.dumps(bus_schema, indent=2), encoding="utf-8")

    openapi_path = schemas_dir / "openapi.json"
    openapi_path.write_text(json.dumps(openapi, indent=2), encoding="utf-8")

    # 2. Generate TypeScript interfaces into backend/integration/api-types.ts
    components = openapi.get("components", {}).get("schemas", {})
    ts_lines = [
        "// Auto-generated from FastAPI OpenAPI schema by scripts/gen_integration.py.",
        "// Reference artifact only — NEVER copy automatically into src/.",
        "",
    ]
    for name in sorted(components):
        body = components[name]
        if "enum" in body:
            vals = " | ".join(json.dumps(v) for v in body["enum"])
            ts_lines.append(f"export type {name} = {vals};")
            ts_lines.append("")
            continue
        props = body.get("properties", {})
        req_set = set(body.get("required", []))
        ts_lines.append(f"export interface {name} {{")
        for prop_name, prop_schema in sorted(props.items()):
            opt = "" if prop_name in req_set else "?"
            ts_type = _openapi_type_to_ts(prop_schema, components)
            ts_lines.append(f"  {prop_name}{opt}: {ts_type};")
        ts_lines.append("}")
        ts_lines.append("")

    ts_path = integ_dir / "api-types.ts"
    ts_path.write_text("\n".join(ts_lines), encoding="utf-8")

    return {
        "event_envelope": str(ev_path),
        "frontend_bus_event": str(bus_path),
        "openapi": str(openapi_path),
        "api_types_ts": str(ts_path),
    }


def main() -> None:
    out = generate_all_artifacts()
    print(json.dumps(out, indent=2))


if __name__ == "__main__":
    main()
