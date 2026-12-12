export class ApiOracle {
  constructor(baseUrl = 'http://127.0.0.1:8000') {
    this.baseUrl = baseUrl;
    this.tokens = new Map();
  }

  async getToken(role = 'dispatcher') {
    if (this.tokens.has(role)) return this.tokens.get(role);
    const res = await fetch(`${this.baseUrl}/v1/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role, actor_id: `qa-oracle-${role}` }),
    });
    if (!res.ok) throw new Error(`demo-login(${role}) failed HTTP ${res.status}`);
    const data = await res.json();
    this.tokens.set(role, data.access_token);
    return data.access_token;
  }

  async fetchJson(path, { method = 'GET', role = 'dispatcher', body = undefined, headers = {}, skipAuth = false } = {}) {
    const reqHeaders = { ...headers };
    if (body !== undefined) {
      reqHeaders['Content-Type'] = 'application/json';
    }
    if (!skipAuth) {
      const tok = await this.getToken(role);
      reqHeaders.Authorization = `Bearer ${tok}`;
    }
    const res = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers: reqHeaders,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = { raw: text };
    }
    return { status: res.status, ok: res.ok, json, headers: Object.fromEntries(res.headers.entries()) };
  }

  async getHealth() {
    return (await this.fetchJson('/health', { skipAuth: true })).json;
  }

  async getReady() {
    return (await this.fetchJson('/ready', { skipAuth: true })).json;
  }

  async getSimState() {
    return (await this.fetchJson('/v1/sim/state')).json;
  }

  async getRecommend(caseId = 'case-demo-01') {
    return (await this.fetchJson(`/v1/cases/${encodeURIComponent(caseId)}/recommend`, { method: 'POST' })).json;
  }

  async getExplain(caseId = 'case-demo-01') {
    return (await this.fetchJson(`/v1/cases/${encodeURIComponent(caseId)}/explain`)).json;
  }

  async getHospitals() {
    return (await this.fetchJson('/v1/hospitals')).json;
  }

  async getHospital(hospitalId) {
    return (await this.fetchJson(`/v1/hospitals/${encodeURIComponent(hospitalId)}`)).json;
  }

  async getCases() {
    return (await this.fetchJson('/v1/cases')).json;
  }

  async getHolds(hospitalId = null) {
    const q = hospitalId ? `?hospital_id=${encodeURIComponent(hospitalId)}` : '';
    return (await this.fetchJson(`/v1/holds${q}`)).json;
  }

  async getKpis(filters = {}) {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(filters)) {
      if (v !== null && v !== undefined && v !== '') q.set(k, String(v));
    }
    const qs = q.toString();
    return (await this.fetchJson(`/v1/kpis${qs ? `?${qs}` : ''}`, { role: 'judge' })).json;
  }

  async getAuditVerify() {
    return (await this.fetchJson('/v1/audit/verify')).json;
  }

  async getCaseAudit(caseId = 'case-demo-01', role = 'dispatcher') {
    return (await this.fetchJson(`/v1/audit/cases/${encodeURIComponent(caseId)}?role=${role}`)).json;
  }

  async getAdminStats() {
    return (await this.fetchJson('/v1/admin/stats')).json;
  }

  async getFamilyTrack(token) {
    return this.fetchJson(`/v1/track/${encodeURIComponent(token)}`, { skipAuth: true });
  }
}
