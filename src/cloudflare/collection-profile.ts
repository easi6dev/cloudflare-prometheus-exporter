import { FREE_TIER_QUERIES, type MetricQueryName } from "./queries";

export const MAX_HOSTNAME_ALLOWLIST_SIZE = 50;

/**
 * Metric query groups enabled by this fork's Business-plan collection profile.
 *
 * Upstream collectors remain implemented so upstream changes are easy to rebase,
 * but only these query groups are scheduled by the account coordinator.
 */
export const ACTIVE_ACCOUNT_COORDINATOR_QUERIES = [
	"http-metrics",
	"adaptive-metrics",
	"edge-country-metrics",
	"colo-metrics",
	"colo-error-metrics",
	"origin-status-metrics",
	"cache-miss-metrics",
	"hostname-http-metrics",
] as const satisfies readonly MetricQueryName[];

/**
 * Per-zone REST collectors enabled by this fork's collection profile.
 */
export const ACTIVE_ZONE_COORDINATOR_QUERIES: readonly MetricQueryName[] = [];

/**
 * Selects scheduled query groups after applying account-tier and hostname gates.
 */
export function selectActiveAccountCoordinatorQueries(options: {
	isFreeTierAccount: boolean;
	hostnameMetricsEnabled: boolean;
}): readonly MetricQueryName[] {
	return ACTIVE_ACCOUNT_COORDINATOR_QUERIES.filter((query) => {
		if (
			options.isFreeTierAccount &&
			!FREE_TIER_QUERIES.includes(query as (typeof FREE_TIER_QUERIES)[number])
		) {
			return false;
		}
		if (query === "hostname-http-metrics" && !options.hostnameMetricsEnabled) {
			return false;
		}
		return true;
	});
}

export const ACTIVE_HTTP_METRIC_NAMES = [
	"cloudflare_zone_requests_total",
	"cloudflare_zone_requests_cached",
	"cloudflare_zone_requests_country_total",
	"cloudflare_zone_requests_status_total",
	"cloudflare_zone_requests_ssl_protocol_total",
	"cloudflare_zone_requests_http_version_total",
	"cloudflare_zone_bandwidth_total",
	"cloudflare_zone_bandwidth_cached_total",
	"cloudflare_zone_bandwidth_country_total",
	"cloudflare_zone_threats_total",
	"cloudflare_zone_threats_country_total",
	"cloudflare_zone_threats_type_total",
	"cloudflare_zone_firewall_events_total",
	"cloudflare_zone_cache_hit_ratio",
] as const;

export const ACTIVE_ADAPTIVE_METRIC_NAMES = [
	"cloudflare_zone_customer_error_4xx_total",
	"cloudflare_zone_customer_error_5xx_total",
	"cloudflare_zone_origin_response_duration_seconds",
	"cloudflare_zone_origin_error_rate",
] as const;

export const ACTIVE_EDGE_COUNTRY_METRIC_NAMES = [
	"cloudflare_zone_requests_status_country_host_total",
	"cloudflare_zone_edge_error_rate",
] as const;

export const ACTIVE_COLO_METRIC_NAMES = [
	"cloudflare_zone_colocation_visits_total",
	"cloudflare_zone_colocation_edge_response_bytes_total",
	"cloudflare_zone_colocation_requests_total",
] as const;

export const ACTIVE_COLO_ERROR_METRIC_NAMES = [
	"cloudflare_zone_colocation_error_visits_total",
	"cloudflare_zone_colocation_error_edge_response_bytes_total",
	"cloudflare_zone_colocation_error_requests_total",
] as const;

export const ACTIVE_ORIGIN_STATUS_METRIC_NAMES = [
	"cloudflare_zone_requests_origin_status_country_host_total",
] as const;

export const ACTIVE_CACHE_MISS_METRIC_NAMES = [
	"cloudflare_zone_cache_miss_origin_duration_seconds",
] as const;

export const ACTIVE_HOSTNAME_METRIC_NAMES = [
	"cloudflare_zone_hostname_requests",
	"cloudflare_zone_hostname_requests_by_status",
	"cloudflare_zone_hostname_cache_status",
	"cloudflare_zone_hostname_edge_ttfb_seconds",
	"cloudflare_zone_hostname_edge_ttfb_p50_seconds",
	"cloudflare_zone_hostname_edge_ttfb_p95_seconds",
	"cloudflare_zone_hostname_origin_response_duration_seconds",
	"cloudflare_zone_hostname_origin_response_duration_p50_seconds",
	"cloudflare_zone_hostname_origin_response_duration_p95_seconds",
] as const;

export const ACTIVE_INTERNAL_METRIC_NAMES = [
	"cloudflare_exporter_up",
	"cloudflare_exporter_errors_total",
	"cloudflare_accounts",
	"cloudflare_zones",
	"cloudflare_zones_filtered",
	"cloudflare_zones_processed",
	"cloudflare_zones_skipped_free_tier",
] as const;

/**
 * Complete metric-family contract for the selected profile (44 maximum).
 * Hostname families are emitted only when hostname collection is configured.
 */
export const ACTIVE_METRIC_NAMES = [
	...ACTIVE_HTTP_METRIC_NAMES,
	...ACTIVE_ADAPTIVE_METRIC_NAMES,
	...ACTIVE_EDGE_COUNTRY_METRIC_NAMES,
	...ACTIVE_COLO_METRIC_NAMES,
	...ACTIVE_COLO_ERROR_METRIC_NAMES,
	...ACTIVE_ORIGIN_STATUS_METRIC_NAMES,
	...ACTIVE_CACHE_MISS_METRIC_NAMES,
	...ACTIVE_HOSTNAME_METRIC_NAMES,
	...ACTIVE_INTERNAL_METRIC_NAMES,
] as const;

const ACTIVE_METRIC_QUERIES: readonly MetricQueryName[] = [
	...ACTIVE_ACCOUNT_COORDINATOR_QUERIES,
	...ACTIVE_ZONE_COORDINATOR_QUERIES,
];

/**
 * Returns whether a query belongs to the active collection profile.
 * Used inside MetricExporter so alarms created by older deployments stop.
 */
export function isActiveMetricQuery(query: string): boolean {
	return (ACTIVE_METRIC_QUERIES as readonly string[]).includes(query);
}

/**
 * Returns whether a metric family belongs to the fixed output contract.
 */
export function isActiveMetricName(name: string): boolean {
	return (ACTIVE_METRIC_NAMES as readonly string[]).includes(name);
}
