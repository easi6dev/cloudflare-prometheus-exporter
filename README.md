# Cloudflare Prometheus Exporter

[![Cloudflare Prometheus Exporter](https://github.com/user-attachments/assets/33794cd1-f03d-4382-9bb6-83d77cd01de5)](https://github.com/easi6dev/cloudflare-prometheus-exporter)

Export Cloudflare metrics to Prometheus. Built on Cloudflare Workers with Durable Objects for stateful metric accumulation.

[![Deploy to Cloudflare Workers](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/easi6dev/cloudflare-prometheus-exporter)

## Features

- **44-metric Business profile** - 28 selected zone metrics, 9 optional hostname metrics, and 7 exporter metrics
- **Cloudflare Workers** - serverless edge deployment
- **Durable Objects** - stateful counter accumulation for proper Prometheus semantics
- **Background refresh** - alarms fetch data every 60s; scrapes return cached data instantly
- **Rate limiting** - 200 req/10s with exponential backoff
- **Multi-account** - automatically discovers and exports all accessible accounts/zones
- **Runtime config API** - change settings without redeployment via REST endpoints
- **Configurable** - zone filtering, metric denylist, label exclusion, custom metrics path, and more

## Quick Start

### One-Click Deploy

Click the deploy button above and provide the required `CLOUDFLARE_API_TOKEN`,
`BASIC_AUTH_USER`, and `BASIC_AUTH_PASSWORD` secrets during setup. The GitHub
Actions deployment below is recommended for this fork.

### Manual Deployment

```bash
git clone https://github.com/easi6dev/cloudflare-prometheus-exporter.git
cd cloudflare-prometheus-exporter
bun install
```

Create an ignored `.env.worker-secrets` file:

```dotenv
CLOUDFLARE_API_TOKEN=your-analytics-token
BASIC_AUTH_USER=your-scrape-user
BASIC_AUTH_PASSWORD=your-scrape-password
```

Then authenticate and deploy the code and secrets atomically:

```bash
bunx wrangler login
bunx wrangler deploy --secrets-file .env.worker-secrets
```

### GitHub Actions Deployment

The `Check` workflow runs linting, type checks, tests, generated Worker type
validation, and `wrangler deploy --dry-run` for every pull request update. A
push to `main` deploys the Worker only after those checks pass.

Make these organization secrets available to this repository:

| Secret | Purpose |
|--------|---------|
| `ORG_CLOUDFLARE_ACCOUNT_ID` | Cloudflare account that owns the Worker |
| `ORG_CLOUDFLARE_API_TOKEN` | Shared token used both to deploy the Worker and query Cloudflare Analytics |

Create a GitHub Environment named `production` and add these exporter-specific
secrets:

| Secret | Purpose |
|--------|---------|
| `CLOUDFLARE_EXPORTER_BASIC_AUTH_USER` | Username used by Prometheus or VictoriaMetrics |
| `CLOUDFLARE_EXPORTER_BASIC_AUTH_PASSWORD` | Password used by Prometheus or VictoriaMetrics |

GitHub Actions uses `ORG_CLOUDFLARE_API_TOKEN` for Wrangler authentication and
uploads the same value to the Worker as its `CLOUDFLARE_API_TOKEN` runtime
secret. The token therefore needs both Worker deployment permissions and the
Analytics read permissions listed below. Do not reuse it as the Basic Auth
password.

Wrangler automatically provisions `CONFIG_KV` on the first deployment and
keeps the same namespace attached on later deployments. The Durable Object
bindings and initial SQLite class migration are declared in `wrangler.jsonc`.
With the default route settings, the metrics endpoint is:

```text
https://cloudflare-prometheus-exporter.<workers-subdomain>.workers.dev/metrics
```

## Configuration

Configuration is resolved in order: **KV overrides** → **env vars** → **defaults**. Use the [Runtime Config API](#runtime-config-api) for dynamic changes without redeployment.

### Environment Variables

Set in `wrangler.jsonc` or via `wrangler secret put`:

| Variable | Default | Description |
|----------|---------|-------------|
| `CLOUDFLARE_API_TOKEN` | - | Cloudflare Analytics API token (required secret) |
| `QUERY_LIMIT` | 10000 | Max results per GraphQL query |
| `SCRAPE_DELAY_SECONDS` | 300 | Delay before fetching metrics (data propagation) |
| `TIME_WINDOW_SECONDS` | 60 | Query time window |
| `METRIC_REFRESH_INTERVAL_SECONDS` | 60 | Background refresh interval |
| `LOG_LEVEL` | info | Log level (debug/info/warn/error) |
| `LOG_FORMAT` | json | Log format (pretty/json) |
| `ACCOUNT_LIST_CACHE_TTL_SECONDS` | 600 | Account list cache TTL |
| `ZONE_LIST_CACHE_TTL_SECONDS` | 1800 | Zone list cache TTL |
| `SSL_CERTS_CACHE_TTL_SECONDS` | 1800 | Retained for upstream compatibility; SSL collection is inactive in this profile |
| `HEALTH_CHECK_CACHE_TTL_SECONDS` | 10 | Health check cache TTL |
| `EXCLUDE_HOST` | false | Exclude host labels from metrics |
| `CF_HTTP_STATUS_GROUP` | false | Group HTTP status codes (2xx, 4xx, etc.) |
| `DISABLE_UI` | false | Disable landing page (returns 404) |
| `DISABLE_CONFIG_API` | false | Disable config API endpoints (returns 404) |
| `METRICS_DENYLIST` | - | Comma-separated list of metrics to exclude |
| `CF_ACCOUNTS` | - | Comma-separated account IDs to include (default: all) |
| `CF_ZONES` | - | Comma-separated zone IDs to include (default: all) |
| `CF_FREE_TIER_ACCOUNTS` | - | Comma-separated account-wide overrides; disables all active query groups for listed accounts |
| `HOST_METRICS_ALLOWLIST` | - | Comma-separated hostnames for hostname-level metrics (max 50). Empty disables. Adds 1 GraphQL call per 10-zone chunk and refresh cycle. `EXCLUDE_HOST=true` also disables. |
| `HOST_METRICS_DELAY_SECONDS` | 60 | Ingestion delay for hostname metrics (seconds). Lower values = fresher data for alerting but risk incomplete data. Independent from `SCRAPE_DELAY_SECONDS`. |
| `METRICS_PATH` | /metrics | Custom path for metrics endpoint |
| `BASIC_AUTH_USER` | - | Username for HTTP Basic Auth (required secret) |
| `BASIC_AUTH_PASSWORD` | - | Password for HTTP Basic Auth (required secret) |

### Creating an API Token

Create a custom token in the [Cloudflare dashboard](https://dash.cloudflare.com/profile/api-tokens).

**Manual setup**:

| Permission | Access | Required |
|------------|--------|----------|
| Zone > Analytics | Read | Yes |
| Account > Account Analytics | Read | Yes |
| Zone > Zone | Read | Yes |
| Zone > Firewall Services | Read | Optional; enriches legacy firewall rule names |
| Zone > Zone WAF | Read | Optional; enriches ruleset names |

## Endpoints

| Path | Method | Description |
|------|--------|-------------|
| `/` | GET | Landing page (disable: `DISABLE_UI`) |
| `/metrics` | GET | Prometheus metrics |
| `/health` | GET | Health check (`{"status":"healthy"}`) |
| `/config` | GET | Get all runtime config (disable: `DISABLE_CONFIG_API`) |
| `/config` | DELETE | Reset all config to env defaults (disable: `DISABLE_CONFIG_API`) |
| `/config/:key` | GET | Get single config value (disable: `DISABLE_CONFIG_API`) |
| `/config/:key` | PUT | Set config override (persisted in KV) (disable: `DISABLE_CONFIG_API`) |
| `/config/:key` | DELETE | Reset config key to env default (disable: `DISABLE_CONFIG_API`) |

## Prometheus Configuration

```yaml
scrape_configs:
  - job_name: 'cloudflare'
    scrape_interval: 60s
    scrape_timeout: 30s
    scheme: https
    metrics_path: /metrics
    basic_auth:
      username: 'your-username'
      password: 'your-password'
    static_configs:
      - targets: ['your-worker.your-subdomain.workers.dev']
```

## Runtime Config API

Override configuration at runtime without redeployment. Overrides persist in KV and take precedence over `wrangler.jsonc` env vars.

### Config Keys

| Key | Type | Description |
|-----|------|-------------|
| `queryLimit` | number | Max results per GraphQL query |
| `scrapeDelaySeconds` | number | Delay before fetching metrics |
| `timeWindowSeconds` | number | Query time window |
| `metricRefreshIntervalSeconds` | number | Background refresh interval |
| `accountListCacheTtlSeconds` | number | Account list cache TTL |
| `zoneListCacheTtlSeconds` | number | Zone list cache TTL |
| `sslCertsCacheTtlSeconds` | number | Retained for upstream compatibility; SSL collection is inactive in this profile |
| `healthCheckCacheTtlSeconds` | number | Health check cache TTL |
| `logFormat` | `"json"` \| `"pretty"` | Log format |
| `logLevel` | `"debug"` \| `"info"` \| `"warn"` \| `"error"` | Log level |
| `cfAccounts` | string \| null | Comma-separated account IDs (null = all) |
| `cfZones` | string \| null | Comma-separated zone IDs (null = all) |
| `cfFreeTierAccounts` | string | Account-wide overrides; disables all active query groups for listed account IDs |
| `metricsDenylist` | string | Comma-separated metrics to exclude |
| `excludeHost` | boolean | Exclude host labels |
| `httpStatusGroup` | boolean | Group HTTP status codes |
| `hostMetricsAllowlist` | string | Comma-separated hostnames for hostname-level metrics |
| `hostMetricsDelaySeconds` | number | Ingestion delay for hostname metrics (seconds) |

### Examples

```bash
# Get all config
curl https://your-worker.workers.dev/config

# Get single value
curl https://your-worker.workers.dev/config/logLevel

# Set override
curl -X PUT https://your-worker.workers.dev/config/logLevel \
  -H "Content-Type: application/json" \
  -d '{"value": "debug"}'

# Filter to specific zones
curl -X PUT https://your-worker.workers.dev/config/cfZones \
  -H "Content-Type: application/json" \
  -d '{"value": "zone-id-1,zone-id-2"}'

# Reset to env default
curl -X DELETE https://your-worker.workers.dev/config/logLevel

# Reset all overrides
curl -X DELETE https://your-worker.workers.dev/config
```

## Active Collection Profile

This fork schedules a fixed Business-plan profile. The source of truth is
[`src/cloudflare/collection-profile.ts`](src/cloudflare/collection-profile.ts).

- 28 selected zone metric families
- 9 hostname metric families, enabled only when `HOST_METRICS_ALLOWLIST` is non-empty and `EXCLUDE_HOST=false`
- 7 exporter-internal metric families
- 44 families maximum; 35 maximum when hostname collection is disabled

The exporter schedules these eight GraphQL query groups:

| Query group | Metric families | Condition |
|-------------|----------------:|-----------|
| `http-metrics` | 14 | Always for paid zones |
| `adaptive-metrics` | 4 | Always for paid zones |
| `edge-country-metrics` | 2 | Always for paid zones |
| `colo-metrics` | 3 | Always for paid zones |
| `colo-error-metrics` | 3 | Always for paid zones |
| `origin-status-metrics` | 1 | Always for paid zones |
| `cache-miss-metrics` | 1 | Always for paid zones |
| `hostname-http-metrics` | 9 | Hostname collection enabled |

No account-product query groups or per-zone SSL/load-balancer REST collectors are
scheduled. Their upstream implementations remain in the source tree to simplify
future rebases, but the active-profile guard prevents them from fetching or
rescheduling alarms.

`METRICS_DENYLIST` can hide additional families from Prometheus output, but it is
applied after collection and therefore does not reduce Cloudflare API calls.
The fixed 44-family allowlist is also enforced immediately before serialization,
so retained upstream collectors cannot add an unselected family to `/metrics`.

### Selected Zone Metrics

| Metric | Type | Labels |
|--------|------|--------|
| `cloudflare_zone_requests_total` | counter | zone |
| `cloudflare_zone_requests_cached` | gauge | zone |
| `cloudflare_zone_requests_country_total` | counter | zone, country |
| `cloudflare_zone_requests_status_total` | counter | zone, status |
| `cloudflare_zone_requests_ssl_protocol_total` | counter | zone, ssl_protocol |
| `cloudflare_zone_requests_http_version_total` | counter | zone, http_version |
| `cloudflare_zone_bandwidth_total` | counter | zone |
| `cloudflare_zone_bandwidth_cached_total` | counter | zone |
| `cloudflare_zone_bandwidth_country_total` | counter | zone, country |
| `cloudflare_zone_threats_total` | counter | zone |
| `cloudflare_zone_threats_country_total` | counter | zone, country |
| `cloudflare_zone_threats_type_total` | counter | zone, type |
| `cloudflare_zone_firewall_events_total` | counter | zone, action, source, rule, host, country |
| `cloudflare_zone_cache_hit_ratio` | gauge | zone |
| `cloudflare_zone_customer_error_4xx_total` | counter | zone, status, country, host |
| `cloudflare_zone_customer_error_5xx_total` | counter | zone, status, country, host |
| `cloudflare_zone_origin_response_duration_seconds` | gauge | zone, status, country, host |
| `cloudflare_zone_origin_error_rate` | gauge | zone |
| `cloudflare_zone_requests_status_country_host_total` | counter | zone, edge_status, country, host |
| `cloudflare_zone_edge_error_rate` | gauge | zone |
| `cloudflare_zone_colocation_visits_total` | counter | zone, colo, host |
| `cloudflare_zone_colocation_edge_response_bytes_total` | counter | zone, colo, host |
| `cloudflare_zone_colocation_requests_total` | counter | zone, colo, host |
| `cloudflare_zone_colocation_error_visits_total` | counter | zone, colo, host, status |
| `cloudflare_zone_colocation_error_edge_response_bytes_total` | counter | zone, colo, host, status |
| `cloudflare_zone_colocation_error_requests_total` | counter | zone, colo, host, status |
| `cloudflare_zone_requests_origin_status_country_host_total` | counter | zone, origin_status, country, host |
| `cloudflare_zone_cache_miss_origin_duration_seconds` | gauge | zone, country, host |

### Hostname Metrics

Hostname metrics use a fixed one-minute window and are emitted only for allowlisted
hosts. The allowlist supports at most 50 hostnames.

| Metric | Type | Labels |
|--------|------|--------|
| `cloudflare_zone_hostname_requests` | gauge | zone, host |
| `cloudflare_zone_hostname_requests_by_status` | gauge | zone, host, status |
| `cloudflare_zone_hostname_cache_status` | gauge | zone, host, cache_status |
| `cloudflare_zone_hostname_edge_ttfb_seconds` | gauge | zone, host |
| `cloudflare_zone_hostname_edge_ttfb_p50_seconds` | gauge | zone, host |
| `cloudflare_zone_hostname_edge_ttfb_p95_seconds` | gauge | zone, host |
| `cloudflare_zone_hostname_origin_response_duration_seconds` | gauge | zone, host |
| `cloudflare_zone_hostname_origin_response_duration_p50_seconds` | gauge | zone, host |
| `cloudflare_zone_hostname_origin_response_duration_p95_seconds` | gauge | zone, host |

### Exporter Metrics

| Metric | Type | Labels |
|--------|------|--------|
| `cloudflare_exporter_up` | gauge | - |
| `cloudflare_exporter_errors_total` | counter | account_id, error_code |
| `cloudflare_accounts` | gauge | - |
| `cloudflare_zones` | gauge | - |
| `cloudflare_zones_filtered` | gauge | - |
| `cloudflare_zones_processed` | gauge | - |
| `cloudflare_zones_skipped_free_tier` | gauge | - |

Actual output can contain fewer families when there is no matching traffic.
`cloudflare_exporter_errors_total` is emitted only when an account export error is
present.

## Free Tier Zone Limitations

The active GraphQL query groups are treated as paid-tier collectors. During normal
plan-based filtering, zones identified as Free are skipped while paid zones in the
same account keep collecting. Adding an account ID to `CF_FREE_TIER_ACCOUNTS` is a
stronger account-wide override and disables every active query group for that
account, regardless of the individual zone plans. This profile has no SSL or
load-balancer REST fallback for Free zones.

Monitor the detected count with `cloudflare_zones_skipped_free_tier`. Exporter
inventory and health families remain available even when no paid-zone data is
returned. The skipped-zone gauge counts zones identified as Free by plan; it does
not count paid zones suppressed by the account-wide override.

## Architecture

```text
Prometheus / VictoriaMetrics
            |
            | GET /metrics
            v
MetricCoordinator (one global Durable Object)
  - discovers accounts
  - fans out cached exports
            |
            v
AccountMetricCoordinator (one per account)
  - caches zones and firewall rule names
  - enables 7 GraphQL groups, plus hostname metrics when configured
            |
            v
MetricExporter (one per active query group and account)
  - queries paid zones in chunks of 10
  - accumulates counters and caches metric snapshots
  - refreshes on an independent Durable Object alarm
```

There are at most eight active, scheduled `MetricExporter` alarm loops per account
for this profile and no active per-zone SSL or load-balancer exporters. Durable
Object storage created by an older deployment can remain after its alarm stops.

The regular refresh groups are:

```text
http-metrics
adaptive-metrics
edge-country-metrics
colo-metrics
colo-error-metrics
origin-status-metrics
cache-miss-metrics
hostname-http-metrics  # conditional
```

For each refresh, the GraphQL call count is approximately
`active_query_groups × ceil(paid_zones / 10)`. With hostname collection disabled,
`active_query_groups` is 7; with it enabled, the value is 8. Account discovery,
zone discovery, and firewall rule-name enrichment use separate REST calls on their
configured cache intervals.

Prometheus scrapes normally read cached Durable Object snapshots rather than
waiting for every GraphQL query. Account discovery can still make a REST call when
its cache is stale. The `/health` endpoint has its own cached API probes and is
independent of the metric collection profile.

MetricExporter checks the active profile, `CF_FREE_TIER_ACCOUNTS`, and hostname
gates before every refresh. This is also a migration guard: Durable Objects
created by an older deployment for inactive product, SSL, or load-balancer queries
stop after their next alarm without making another Cloudflare data request or
scheduling another alarm. Runtime-disabled queries restart when the coordinator
next pushes context after they are enabled again.

Counter series are retained for five missed refreshes before being pruned. Metric
snapshots are persisted in bounded chunks with a 16 MiB total safety limit.
Product-access failures back off the affected zone chunk, and unexpected alarm
failures schedule a recovery alarm.

## Development

```bash
bun install          # Install dependencies
bun run dev          # Run locally (port 8787)
bun run check        # Lint + format check
bun run test         # Run tests
bun run typecheck    # Type-check without emitting files
bun run cf-typecheck # Verify generated Worker types are current
bun run deploy:dry-run # Validate and build without uploading
bun run deploy       # Deploy to Cloudflare
```

## Tech Stack

- **[Hono](https://hono.dev/)** - Web framework
- **[urql](https://formidable.com/open-source/urql/)** - GraphQL client
- **[gql.tada](https://gql-tada.0no.co/)** - Type-safe GraphQL
- **[Zod](https://zod.dev/)** - Schema validation
- **[DataLoader](https://github.com/graphql/dataloader)** - Request batching
- **[Cloudflare SDK](https://developers.cloudflare.com/api/)** - REST API client
- **[Cloudflare KV](https://developers.cloudflare.com/kv/)** - Runtime config persistence

## License

MIT
