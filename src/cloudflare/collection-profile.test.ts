import { print } from "graphql";
import { describe, expect, it } from "vitest";
import {
	ACTIVE_ACCOUNT_COORDINATOR_QUERIES,
	ACTIVE_ADAPTIVE_METRIC_NAMES,
	ACTIVE_CACHE_MISS_METRIC_NAMES,
	ACTIVE_COLO_ERROR_METRIC_NAMES,
	ACTIVE_COLO_METRIC_NAMES,
	ACTIVE_EDGE_COUNTRY_METRIC_NAMES,
	ACTIVE_HOSTNAME_METRIC_NAMES,
	ACTIVE_HTTP_METRIC_NAMES,
	ACTIVE_INTERNAL_METRIC_NAMES,
	ACTIVE_METRIC_NAMES,
	ACTIVE_ORIGIN_STATUS_METRIC_NAMES,
	ACTIVE_ZONE_COORDINATOR_QUERIES,
	isActiveMetricName,
	isActiveMetricQuery,
	selectActiveAccountCoordinatorQueries,
} from "./collection-profile";
import { ColoMetricsQuery, HTTPMetricsQuery } from "./gql/queries";

describe("Business collection profile", () => {
	it("schedules exactly the eight selected GraphQL query groups", () => {
		expect(ACTIVE_ACCOUNT_COORDINATOR_QUERIES).toEqual([
			"http-metrics",
			"adaptive-metrics",
			"edge-country-metrics",
			"colo-metrics",
			"colo-error-metrics",
			"origin-status-metrics",
			"cache-miss-metrics",
			"hostname-http-metrics",
		]);
		expect(ACTIVE_ZONE_COORDINATOR_QUERIES).toEqual([]);
	});

	it("enables hostname collection only when configured", () => {
		expect(
			selectActiveAccountCoordinatorQueries({
				isFreeTierAccount: false,
				hostnameMetricsEnabled: false,
			}),
		).toHaveLength(7);
		expect(
			selectActiveAccountCoordinatorQueries({
				isFreeTierAccount: false,
				hostnameMetricsEnabled: true,
			}),
		).toEqual(ACTIVE_ACCOUNT_COORDINATOR_QUERIES);
		expect(
			selectActiveAccountCoordinatorQueries({
				isFreeTierAccount: true,
				hostnameMetricsEnabled: true,
			}),
		).toEqual([]);
	});

	it("defines the expected 44 unique metric families", () => {
		expect([
			ACTIVE_HTTP_METRIC_NAMES.length,
			ACTIVE_ADAPTIVE_METRIC_NAMES.length,
			ACTIVE_EDGE_COUNTRY_METRIC_NAMES.length,
			ACTIVE_COLO_METRIC_NAMES.length,
			ACTIVE_COLO_ERROR_METRIC_NAMES.length,
			ACTIVE_ORIGIN_STATUS_METRIC_NAMES.length,
			ACTIVE_CACHE_MISS_METRIC_NAMES.length,
			ACTIVE_HOSTNAME_METRIC_NAMES.length,
			ACTIVE_INTERNAL_METRIC_NAMES.length,
		]).toEqual([14, 4, 2, 3, 3, 1, 1, 9, 7]);
		expect(ACTIVE_METRIC_NAMES).toHaveLength(44);
		expect(new Set(ACTIVE_METRIC_NAMES).size).toBe(44);
	});

	it("rejects upstream product and per-zone REST collectors", () => {
		expect(isActiveMetricQuery("http-metrics")).toBe(true);
		for (const query of [
			"worker-totals",
			"magic-transit",
			"stream-video-playback",
			"images",
			"load-balancer-metrics",
			"ssl-certificates",
			"lb-weight-metrics",
		]) {
			expect(isActiveMetricQuery(query)).toBe(false);
		}
		expect(isActiveMetricName("cloudflare_zone_requests_total")).toBe(true);
		expect(isActiveMetricName("cloudflare_worker_requests_total")).toBe(false);
	});

	it("does not group active queries by dimensions the handlers discard", () => {
		const httpQuery = print(HTTPMetricsQuery).replace(/\s+/g, " ");
		const coloQuery = print(ColoMetricsQuery).replace(/\s+/g, " ");

		expect(httpQuery).not.toContain("dimensions { datetime }");
		expect(coloQuery).toContain(
			"dimensions { clientRequestHTTPHost coloCode }",
		);
		expect(coloQuery).not.toContain("sampleInterval");
		expect(coloQuery).not.toContain("originResponseStatus");
	});
});
