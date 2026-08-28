import { describe, expect, it } from "vitest";
import { ErrorCode } from "../lib/errors";
import { CloudflareMetricsClient } from "./client";
import { ACTIVE_HTTP_METRIC_NAMES } from "./collection-profile";

function createClient(fetch: typeof globalThis.fetch): CloudflareMetricsClient {
	return new CloudflareMetricsClient({
		apiToken: "test-token",
		queryLimit: 100,
		scrapeDelaySeconds: 300,
		timeWindowSeconds: 60,
		fetch,
	});
}

describe("CloudflareMetricsClient", () => {
	it.each([
		"worker-totals",
		"logpush-account",
		"magic-transit",
		"magic-transit-slo",
		"magic-transit-traffic",
		"magic-firewall-samples",
		"network-analytics",
		"stream-video-playback",
		"stream-live-inputs",
	] as const)("surfaces %s access denial instead of reporting an empty refresh", async (query) => {
		const fetch: typeof globalThis.fetch = async () =>
			new Response(
				JSON.stringify({
					errors: [
						{
							message: "account does not have access to the path",
							extensions: { code: "FORBIDDEN" },
						},
					],
				}),
				{ headers: { "content-type": "application/json" } },
			);
		const client = createClient(fetch);

		await expect(
			client.getAccountMetrics(query, "account-id", "Account", {
				mintime: "2026-01-01T00:00:00.000Z",
				maxtime: "2026-01-01T00:01:00.000Z",
			}),
		).rejects.toMatchObject({ code: ErrorCode.GRAPHQL_FIELD_ACCESS });
	});

	it("allows a successful query with no observations", async () => {
		const fetch: typeof globalThis.fetch = async () =>
			new Response(JSON.stringify({ data: { viewer: { accounts: [] } } }), {
				headers: { "content-type": "application/json" },
			});
		const client = createClient(fetch);

		await expect(
			client.getAccountMetrics("network-analytics", "account-id", "Account", {
				mintime: "2026-01-01T00:00:00.000Z",
				maxtime: "2026-01-01T00:01:00.000Z",
			}),
		).resolves.toEqual([]);
	});

	it("requests and emits exactly the 14 selected HTTP metric families", async () => {
		let requestBody = "";
		const fetch: typeof globalThis.fetch = async (input, init) => {
			requestBody =
				typeof init?.body === "string"
					? init.body
					: input instanceof Request
						? await input.clone().text()
						: "";

			return new Response(
				JSON.stringify({
					data: {
						viewer: {
							zones: [
								{
									zoneTag: "zone-id",
									httpRequests1mGroups: [
										{
											sum: {
												requests: 100,
												cachedRequests: 40,
												bytes: 1000,
												cachedBytes: 400,
												countryMap: [
													{
														clientCountryName: "SG",
														requests: 100,
														bytes: 1000,
														threats: 2,
													},
												],
												responseStatusMap: [
													{ edgeResponseStatus: 200, requests: 100 },
												],
												threatPathingMap: [
													{ threatPathingName: "user.ban.ip", requests: 2 },
												],
												threats: 2,
												clientHTTPVersionMap: [
													{ clientHTTPProtocol: "HTTP/2", requests: 100 },
												],
												clientSSLMap: [
													{ clientSSLProtocol: "TLSv1.3", requests: 100 },
												],
											},
										},
									],
									firewallEventsAdaptiveGroups: [
										{
											count: 3,
											dimensions: {
												action: "block",
												source: "firewallRules",
												ruleId: "rule-id",
												clientRequestHTTPHost: "api.example.com",
												clientCountryName: "SG",
											},
										},
									],
								},
							],
						},
					},
				}),
				{ headers: { "content-type": "application/json" } },
			);
		};
		const client = createClient(fetch);

		const metrics = await client.getZoneMetrics(
			"http-metrics",
			["zone-id"],
			[
				{
					id: "zone-id",
					name: "example.com",
					status: "active",
					plan: { id: "paid", name: "Paid" },
					account: { id: "account-id", name: "Account" },
				},
			],
			{ "rule-id": "Block abusive clients" },
			{
				mintime: "2026-01-01T00:00:00.000Z",
				maxtime: "2026-01-01T00:01:00.000Z",
			},
		);

		expect(metrics.map((metric) => metric.name).sort()).toEqual(
			[...ACTIVE_HTTP_METRIC_NAMES].sort(),
		);
		expect(
			metrics.find(
				(metric) => metric.name === "cloudflare_zone_cache_hit_ratio",
			)?.values,
		).toEqual([{ labels: { zone: "example.com" }, value: 0.4 }]);
		expect(
			metrics.find(
				(metric) => metric.name === "cloudflare_zone_firewall_events_total",
			)?.values[0]?.labels,
		).toMatchObject({
			rule: "Block abusive clients",
			host: "api.example.com",
			country: "SG",
		});

		const query = (JSON.parse(requestBody) as { query: string }).query;
		for (const excludedField of [
			"uniques",
			"browserMap",
			"contentTypeMap",
			"encryptedBytes",
			"encryptedRequests",
			"pageViews",
			"ipClassMap",
			"botScore",
			"botScoreSrcName",
		]) {
			expect(query).not.toContain(excludedField);
		}
	});

	it("does not retry HTTP queries when a selected field is denied", async () => {
		let calls = 0;
		const fetch: typeof globalThis.fetch = async () => {
			calls++;
			return new Response(
				JSON.stringify({
					errors: [
						{
							message: "zone does not have access to the field",
							extensions: { code: "FORBIDDEN" },
						},
					],
				}),
				{ headers: { "content-type": "application/json" } },
			);
		};
		const client = createClient(fetch);

		await expect(
			client.getZoneMetrics(
				"http-metrics",
				["zone-id"],
				[
					{
						id: "zone-id",
						name: "example.com",
						status: "active",
						plan: { id: "paid", name: "Paid" },
						account: { id: "account-id", name: "Account" },
					},
				],
				{},
				{
					mintime: "2026-01-01T00:00:00.000Z",
					maxtime: "2026-01-01T00:01:00.000Z",
				},
			),
		).rejects.toMatchObject({ code: ErrorCode.GRAPHQL_FIELD_ACCESS });
		expect(calls).toBe(1);
	});

	it.each([
		{
			httpStatusGroup: false,
			expected: [
				{ labels: { status: "200", zone: "example.com" }, value: 3 },
				{ labels: { status: "204", zone: "example.com" }, value: 2 },
			],
		},
		{
			httpStatusGroup: true,
			expected: [{ labels: { status: "2xx", zone: "example.com" }, value: 5 }],
		},
	])("respects HTTP status grouping when set to $httpStatusGroup", async ({
		httpStatusGroup,
		expected,
	}) => {
		const fetch: typeof globalThis.fetch = async () =>
			new Response(
				JSON.stringify({
					data: {
						viewer: {
							zones: [
								{
									zoneTag: "zone-id",
									httpRequests1mGroups: [
										{
											sum: {
												requests: 5,
												responseStatusMap: [
													{ edgeResponseStatus: 200, requests: 3 },
													{ edgeResponseStatus: 204, requests: 2 },
												],
											},
										},
									],
									firewallEventsAdaptiveGroups: [],
								},
							],
						},
					},
				}),
				{ headers: { "content-type": "application/json" } },
			);
		const client = createClient(fetch);

		const metrics = await client.getZoneMetrics(
			"http-metrics",
			["zone-id"],
			[
				{
					id: "zone-id",
					name: "example.com",
					status: "active",
					plan: { id: "paid", name: "Paid" },
					account: { id: "account-id", name: "Account" },
				},
			],
			{},
			{
				mintime: "2026-01-01T00:00:00.000Z",
				maxtime: "2026-01-01T00:01:00.000Z",
			},
			undefined,
			undefined,
			httpStatusGroup,
		);

		expect(
			metrics.find(
				(metric) => metric.name === "cloudflare_zone_requests_status_total",
			)?.values,
		).toEqual(expected);
	});

	it.each([
		"http-metrics",
		"adaptive-metrics",
		"edge-country-metrics",
		"colo-metrics",
		"colo-error-metrics",
		"request-method-metrics",
		"health-check-metrics",
		"load-balancer-metrics",
		"logpush-zone",
		"origin-status-metrics",
		"cache-miss-metrics",
		"hostname-http-metrics",
	] as const)("surfaces %s access denial for exporter backoff", async (query) => {
		const fetch: typeof globalThis.fetch = async () =>
			new Response(
				JSON.stringify({
					errors: [
						{
							message: "zone does not have access to the path",
							extensions: { code: "FORBIDDEN" },
						},
					],
				}),
				{ headers: { "content-type": "application/json" } },
			);
		const client = createClient(fetch);

		await expect(
			client.getZoneMetrics(
				query,
				["zone-id"],
				[
					{
						id: "zone-id",
						name: "example.com",
						status: "active",
						plan: { id: "paid", name: "Paid" },
						account: { id: "account-id", name: "Account" },
					},
				],
				{},
				{
					mintime: "2026-01-01T00:00:00.000Z",
					maxtime: "2026-01-01T00:01:00.000Z",
				},
				query === "hostname-http-metrics"
					? new Set(["example.com"])
					: undefined,
			),
		).rejects.toMatchObject({ code: ErrorCode.GRAPHQL_FIELD_ACCESS });
	});
});
