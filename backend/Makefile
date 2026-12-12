ifeq ($(OS),Windows_NT)
  PY := .venv/Scripts/python.exe
else
  PY := .venv/bin/python
endif

.PHONY: dev test lint typecheck seed golden replay bench parity clean

dev:
	$(PY) -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000

test:
	$(PY) -m pytest

lint:
	$(PY) -m ruff check app tests scripts

typecheck:
	$(PY) -m mypy app

seed:
	$(PY) -m scripts.seed

golden:
	$(PY) -m scripts.golden

replay:
	$(PY) -m scripts.replay

bench:
	$(PY) -m pytest tests/benchmark -v

parity:
	$(PY) -m scripts.check_frontend_parity
