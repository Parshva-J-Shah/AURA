# Privacy & Security Threat Model (One-Page)

AURA's prototype privacy architecture is **designed to align with the principles of India's Digital Personal Data Protection (DPDP) Act, 2023** (data minimization, purpose limitation, pseudonymisation, and storage limitation). All patient data in the prototype is synthetic.

| Threat Vector | Implemented Mitigation (Current) | Roadmap Mitigation (Production) |
| :--- | :--- | :--- |
| **Spoofed hospital handshake / resource replies** | Signed role-scoped demo JWTs + audit hash chain logging every hospital claim actor & contradiction score adjustment. | Mutual TLS (mTLS) per ABDM-registered facility + Hardware Security Module (HSM) payload signatures. |
| **Replayed mutating API calls** | `Idempotency-Key` deduplication across `POST /v1/cases`, `/v1/holds`, and offline `/v1/crew/sync`. | Distributed Redis idempotency store with short sliding nonce windows. |
| **Family link token enumeration** | Tokenised HMAC-SHA256 case identifiers + signed expiring JWT family tracking tokens scoped strictly to `destination_eta_only` + serializer redaction removing all medical/PII fields. | Short-lived opaque random family session tokens with per-IP rate limiting & CAPTCHA/OTP challenge if abused. |
| **Malicious or compromised crew client** | Explicit server-authoritative hold lock & handshake verification (`rejected_server_authoritative` on offline hold overrides); crew override logged immutably in SHA-256 chain. | Device attestation (Play Integrity / DeviceCheck) and supervisor co-sign workflows. |
| **PII or token leakage in logs** | Centralized `PiiScrubbingJsonFormatter` (`app/logging.py`) scrubbing `+91`/10-digit phones, bearer JWTs, and sensitive keys (`patient_name`, `aadhaar`, `mobile`, `email`). | Log forwarding SIEM DLP scanner + zero raw payload capture on ingress proxies. |
