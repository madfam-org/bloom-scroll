# Bloom Scroll Backend

FastAPI backend for Bloom Scroll / Almanac. Last audited against code and production on 2026-05-28; see [../docs/CURRENT_STATE.md](../docs/CURRENT_STATE.md).

## Current Stack

- Python 3.11+
- FastAPI + Uvicorn
- SQLAlchemy async sessions with `asyncpg`
- PostgreSQL + pgvector for card storage and embeddings
- Redis and Celery are configured; the current Celery ingestion task is scaffolded and returns `not_implemented`
- Sentence-BERT (`sentence-transformers/all-MiniLM-L6-v2`) for 384-dimensional embeddings
- Heavy ML runtime wheels are pinned outside Poetry: production Linux images use `requirements-ml-linux-cpu.txt`, and local embedding work can install `requirements-ml-local.txt`.
- Bias detection is a placeholder in `app/analysis/processor.py`

Milvus appears in dependencies and full local Compose, but current application code stores/query embeddings through PostgreSQL + pgvector.

## Project Structure

```text
backend/
├── app/
│   ├── analysis/      # NLPProcessor for embeddings and placeholder bias scoring
│   ├── api/           # Feed, ingestion, and interaction endpoints
│   ├── core/          # Config, auth helpers, DB, error handlers
│   ├── curation/      # BloomAlgorithm serendipity logic
│   ├── ingestion/     # OWID and Are.na connectors
│   ├── models/        # SQLAlchemy models
│   ├── schemas/       # Pydantic schemas
│   ├── main.py        # FastAPI app
│   └── worker.py      # Celery scaffold
├── alembic/           # Database migrations
├── tests/             # Pytest tests
├── Dockerfile
├── pyproject.toml
├── poetry.lock
├── requirements-ml-linux-cpu.txt
├── requirements-ml-local.txt
└── run_dev.sh
```

## Local Development

Start Postgres and Redis:

```bash
cd ../infrastructure
docker-compose -f docker-compose.dev.yml up -d
```

Install dependencies, migrate, and run:

```bash
cd ../backend
poetry install
python -m pip install -r requirements-ml-local.txt  # optional; needed for real embeddings
poetry run alembic upgrade head
poetry run uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

`./run_dev.sh` performs the same dependency/migration/server flow and expects local Postgres on `localhost:5432`.

## API Surface

The API router is mounted at `/api/v1`.

- `GET /health`
- `GET /api/v1/feed`
- `GET /api/v1/perspective/{card_id}` (placeholder response)
- `POST /api/v1/ingest/owid`
- `POST /api/v1/ingest/owid/all`
- `GET /api/v1/ingest/datasets`
- `POST /api/v1/ingest/openalex`
- `GET /api/v1/ingest/openalex/topics`
- `POST /api/v1/ingest/aesthetics`
- `POST /api/v1/ingest/aesthetics/all`
- `GET /api/v1/ingest/aesthetics/channels`
- `POST /api/v1/interactions/track` (the user comes from the verified token; only the service key names one in `user_id`)
- `GET /api/v1/interactions/recent/{user_id}`

Local docs are available at `http://localhost:8000/docs`. Production-like environments disable `/docs`, `/redoc`, and `/openapi.json`; `scripts/prod-smoke.sh` checks that on `api.almanac.solar`.

## Configuration Notes

- `DATABASE_URL` is normalized to `postgresql+asyncpg://` in `app/core/database.py`.
- Runtime CORS middleware reads `CORS_ALLOWED_ORIGINS` in `app/main.py`. (The old unwired `BACKEND_CORS_ORIGINS` setting was removed 2026-07-16.)
- Mutating endpoints (`POST /api/v1/ingest/*`, `/api/v1/interactions/*`) require either a Janua Bearer token or the `INGEST_API_KEY` service key via `X-API-Key` (used by the production ingestion CronJob). Set `AUTH_ENABLED=false` for tokenless local development.
- Auth helpers verify Janua RS256 tokens with PyJWT using `JANUA_JWKS_URI` (key matched by `kid`, cached `JANUA_JWKS_CACHE_SECONDS`), `JANUA_JWT_ISSUER`, and `JANUA_JWT_AUDIENCE` (fail closed: while it is empty every Janua token is rejected, unless `JANUA_JWT_AUDIENCE_REQUIRED=false` for local dev), with 30 s leeway. An unknown `kid` re-fetches the JWKS once (at most one per 60 s). HS algorithms are available only when explicitly configured for legacy local development. Contract: [../docs/AUTH_TOKEN_VERIFICATION.md](../docs/AUTH_TOKEN_VERIFICATION.md).
- `sqlalchemy` is pinned `<2.1` (2.1 defaults `postgresql://` to psycopg v3 and drops `greenlet`).
- Docs are disabled when `ENV`, `ENVIRONMENT`, or `PYTHON_ENV` is production-like.
- `backend/poetry.lock` is committed for the standard backend dependency graph.
- `requirements-ml-linux-cpu.txt` pins `torch==2.2.2+cpu`, `sentence-transformers==5.5.1`, and `transformers==4.57.6`; `tests/test_dependency_lock.py` guards that Poetry does not reintroduce torch/CUDA packages and that Docker installs the CPU requirements first.
- `backend/Dockerfile` pre-installs CPU-only ML wheels, copies dependency metadata before `app/`, and uses BuildKit cache mounts so app-only edits do not invalidate the heavy ML dependency layers.

## Tests

```bash
poetry run pytest
```

Current backend tests cover health, finite-feed behavior, API validation, Janua JWT verification, OpenAlex normalization, dependency lock safety, and poison-pill ingestion paths.

Focused test command:

```bash
poetry run pytest tests/test_health.py tests/test_feeds.py tests/test_auth.py tests/test_openalex_ingestion.py tests/test_ingestion_gauntlet.py
```
