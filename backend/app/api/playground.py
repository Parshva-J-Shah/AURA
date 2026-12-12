from __future__ import annotations

from fastapi import APIRouter
from fastapi.responses import HTMLResponse

router = APIRouter(tags=["playground"])

_PLAYGROUND_HTML = """<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>AURA Backend Interactive Judge Playground</title>
  <style>
    body {
      font-family: system-ui, -apple-system, sans-serif;
      background: #070B14; color: #E8EEFF; margin: 0; padding: 24px;
    }
    .grid {
      display: grid; grid-template-columns: 1fr 1fr; gap: 16px;
      max-width: 1200px; margin: auto;
    }
    .card {
      background: #0E1626; border: 1px solid #1E2E4A;
      border-radius: 12px; padding: 16px;
    }
    button {
      background: #22D3EE; color: #070B14; font-weight: 700;
      border: none; border-radius: 8px; padding: 8px 12px; margin: 4px; cursor: pointer;
    }
    button.warn { background: #FFB020; }
    button.danger { background: #FF3D57; color: white; }
    pre {
      background: #070B14; border: 1px solid #1E2E4A; padding: 12px;
      border-radius: 8px; overflow: auto; max-height: 380px; font-size: 12px;
    }
    .badge {
      display: inline-block; background: #152038; color: #2EE59D;
      padding: 3px 8px; border-radius: 99px; font-size: 12px;
    }
  </style>
</head>
<body>
  <div style="max-width:1200px; margin:auto 0 16px;">
    <h1>AURA Backend API & Event Playground
      <span class="badge">SIMULATION PROTOTYPE</span>
    </h1>
    <p>Hospital capability/availability data is simulated to a documented schema.
       Decision support only.</p>
  </div>
  <div class="grid">
    <div class="card">
      <h3>Quick Actions</h3>
      <button onclick="callApi('GET', '/health')">GET /health</button>
      <button onclick="callApi('GET', '/ready')">GET /ready</button>
      <button onclick="callApi('GET', '/v1/cases/case-demo-01/explain')">
        Explain Golden Case
      </button>
      <button class="warn" onclick="callApi('POST', '/v1/chaos/hindmata_flooded')">
        Chaos #1: Hindmata Flood
      </button>
      <button class="warn" onclick="callApi('POST', '/v1/chaos/second_emergency')">
        Chaos #2: 2nd Emergency
      </button>
      <button class="danger" onclick="callApi('POST', '/v1/chaos/hospital_b_cath_unavailable')">
        Chaos #3: Divert to C
      </button>
      <button onclick="callApi('POST', '/v1/sim/reset?seed=202604')">Reset Golden Seed</button>
      <button onclick="callApi('GET', '/v1/audit/verify')">Verify SHA-256 Chain</button>
      <button onclick="callApi('POST', '/v1/benchmark/run', {total_cases: 1000})">
        Run 1,000-Case Bench
      </button>
      <h4>REST Response</h4>
      <pre id="out">Click any action above...</pre>
    </div>
    <div class="card">
      <h3>Live WebSocket Stream (/ws?format=native)</h3>
      <pre id="wslog">Connecting to ws://.../ws...</pre>
    </div>
  </div>
<script>
async function callApi(method, path, body) {
  const opts = { method, headers: { 'Content-Type': 'application/json' } };
  if (body) opts.body = JSON.stringify(body);
  const res = await fetch(path, opts);
  const json = await res.json();
  document.getElementById('out').textContent = JSON.stringify(json, null, 2);
}
const proto = location.protocol === 'https:' ? 'wss' : 'ws';
const ws = new WebSocket(`${proto}://${location.host}/ws?role=judge&since_seq=1`);
const logEl = document.getElementById('wslog');
ws.onmessage = (ev) => {
  logEl.textContent = ev.data + '\\n---\\n' + logEl.textContent.slice(0, 4000);
};
</script>
</body>
</html>"""


@router.get("/playground", response_class=HTMLResponse, summary="Interactive HTML API sandbox")
async def get_playground() -> HTMLResponse:
    return HTMLResponse(content=_PLAYGROUND_HTML)
