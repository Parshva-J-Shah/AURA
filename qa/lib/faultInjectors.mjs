import http from 'node:http';

/**
 * Simulates a slow/failing OSRM HTTP server locally if needed for clean non-degraded testing.
 */
export function startMockOsrmServer(port = 15000) {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ code: 'Ok', routes: [{ duration: 900, distance: 5000, geometry: null }] }));
  });
  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => resolve({
      url: `http://127.0.0.1:${port}`,
      close: () => new Promise((r) => server.close(r)),
    }));
  });
}

const offlineCdpSessions = new WeakMap();

export async function injectOfflinePacketLoss(context, offline = true) {
  await context.setOffline(offline);
  for (const page of context.pages()) {
    if (page.isClosed()) continue;
    let cdp = offlineCdpSessions.get(page);
    if (!cdp) {
      cdp = await context.newCDPSession(page);
      offlineCdpSessions.set(page, cdp);
    }
    await cdp.send('Network.emulateNetworkConditions', {
      offline,
      latency: 0,
      downloadThroughput: offline ? 0 : -1,
      uploadThroughput: offline ? 0 : -1,
    });
    if (!offline) {
      await cdp.detach().catch(() => {});
      offlineCdpSessions.delete(page);
    }
  }
}

export async function injectSlow3G(context) {
  const page = context.pages()[0];
  if (!page) return null;
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 400,
    downloadThroughput: (400 * 1024) / 8,
    uploadThroughput: (400 * 1024) / 8,
  });
  return cdp;
}

export async function installClockSkewInitScript(context, skewMs = 10 * 60 * 1000) {
  await context.addInitScript((offset) => {
    const OrigDate = window.Date;
    class SkewedDate extends OrigDate {
      constructor(...args) {
        if (args.length === 0) {
          super(OrigDate.now() + offset);
        } else {
          super(...args);
        }
      }
      static now() {
        return OrigDate.now() + offset;
      }
    }
    window.Date = SkewedDate;
  }, skewMs);
}

/**
 * Opens N concurrent WebSocket clients against ws://127.0.0.1:8000/ws
 * and measures fan-out propagation latency on an injected chaos event.
 */
export async function runWsFanoutBurst({ clientCount = 50, wsUrl = 'ws://127.0.0.1:8000/ws?role=dispatcher&format=bus&since_seq=1', apiBase = 'http://127.0.0.1:8000', eventCount = 20 }) {
  const sockets = [];
  const connected = [];

  for (let i = 0; i < clientCount; i++) {
    connected.push(
      new Promise((resolve, reject) => {
        const ws = new WebSocket(`${wsUrl}&client=${i}`);
        ws.addEventListener('open', () => {
          sockets.push({ ws, receivedAt: [] });
          resolve();
        });
        ws.addEventListener('error', (e) => reject(e));
      }),
    );
  }
  await Promise.all(connected);

  // Measure single event broadcast delivery across all N sockets
  const perClientDelivery = new Array(clientCount).fill(null);
  let tSent = 0;
  const allGotEvent = new Promise((resolve) => {
    let count = 0;
    sockets.forEach((s, idx) => {
      s.ws.addEventListener('message', (ev) => {
        const txt = String(ev.data);
        if (txt.includes('hindmata_flooded') && perClientDelivery[idx] === null) {
          perClientDelivery[idx] = performance.now() - tSent;
          count += 1;
          if (count === clientCount) resolve();
        }
      });
    });
    setTimeout(resolve, 5000);
  });

  tSent = performance.now();
  await fetch(`${apiBase}/v1/chaos/hindmata_flooded`, { method: 'POST' });
  await allGotEvent;

  // Additional burst triggers for stress
  const burstStart = performance.now();
  await Promise.all(
    Array.from({ length: eventCount }, (_, idx) =>
      fetch(`${apiBase}/v1/weather`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          weather_mode: idx % 2 === 0 ? 'heavyRain' : 'overcast',
          rainfall_mm_hr: idx % 2 === 0 ? 55 : 0,
        }),
      }),
    ),
  );
  const burstElapsedMs = performance.now() - burstStart;

  for (const s of sockets) {
    try { s.ws.close(); } catch {}
  }

  const validLat = perClientDelivery.filter((x) => x !== null);
  const sorted = [...validLat].sort((a, b) => a - b);
  return {
    clientCount,
    deliveredCount: validLat.length,
    fanoutP50Ms: sorted.length ? Number(sorted[Math.floor(sorted.length * 0.5)].toFixed(2)) : null,
    fanoutMaxMs: sorted.length ? Number(sorted[sorted.length - 1].toFixed(2)) : null,
    burstRequests: eventCount,
    burstElapsedMs: Number(burstElapsedMs.toFixed(1)),
  };
}
