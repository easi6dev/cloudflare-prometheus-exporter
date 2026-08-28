import { afterEach, describe, expect, it, vi } from "vitest";
import { MetricExporter } from "./MetricExporter";

class AlarmStorage {
	readonly setAlarm = vi.fn().mockResolvedValue(undefined);
	getManyFailures = 0;
	readonly values = new Map<string, unknown>();

	async get(keyOrKeys: string | string[]): Promise<unknown> {
		if (this.getManyFailures > 0) {
			this.getManyFailures--;
			throw new Error("state storage unavailable");
		}
		if (typeof keyOrKeys === "string") return this.values.get(keyOrKeys);
		const result = new Map<string, unknown>();
		for (const key of keyOrKeys) {
			if (this.values.has(key)) result.set(key, this.values.get(key));
		}
		return result;
	}

	async put(entries: Record<string, unknown>): Promise<void> {
		for (const [key, value] of Object.entries(entries)) {
			this.values.set(key, value);
		}
	}

	async delete(keys: string[]): Promise<void> {
		for (const key of keys) this.values.delete(key);
	}
}

function createExporter(
	storage: AlarmStorage,
	envOverrides: Record<string, unknown> = {},
): {
	exporter: MetricExporter;
	ready: Promise<void>;
} {
	let ready = Promise.resolve();
	const ctx = {
		storage,
		blockConcurrencyWhile(callback: () => Promise<void>) {
			ready = callback();
		},
	};
	const env = {
		LOG_FORMAT: "json",
		LOG_LEVEL: "error",
		...envOverrides,
	};
	return {
		exporter: new MetricExporter(
			ctx as unknown as DurableObjectState,
			env as unknown as Env,
		),
		ready,
	};
}

function storedState(): Record<string, unknown> {
	return {
		scopeType: "account",
		scopeId: "account-id",
		queryName: "worker-totals",
		counters: {},
		metrics: [],
		lastIngest: 0,
		accountId: "account-id",
		accountName: "Account",
		zones: [],
		firewallRules: {},
		zoneMetadata: null,
		refreshInterval: 60,
		lastRefresh: 0,
		lastError: null,
		profileDisabled: false,
		lastSslFetch: 0,
	};
}

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

describe("MetricExporter state recovery", () => {
	it("schedules recovery when constructor state loading keeps failing", async () => {
		const storage = new AlarmStorage();
		storage.getManyFailures = 2;
		const { exporter, ready } = createExporter(storage);
		await ready;

		await expect(exporter.alarm()).resolves.toBeUndefined();

		expect(storage.setAlarm).toHaveBeenCalledOnce();
	});

	it("backs off only a denied zone chunk while refreshing successful chunks", async () => {
		const storage = new AlarmStorage();
		const zones = Array.from({ length: 11 }, (_, index) => ({
			id: `zone-${index}`,
			name: `zone-${index}.example.com`,
			status: "active",
			plan: { id: "paid", name: "Paid" },
			account: { id: "account-id", name: "Account" },
		}));
		storage.values.set("state", {
			...storedState(),
			queryName: "adaptive-metrics",
			zones,
		});
		const fetch = vi
			.fn<typeof globalThis.fetch>()
			.mockResolvedValueOnce(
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
				),
			)
			.mockResolvedValue(
				new Response(JSON.stringify({ data: { viewer: { zones: [] } } }), {
					headers: { "content-type": "application/json" },
				}),
			);
		vi.stubGlobal("fetch", fetch);
		const consoleLog = vi.spyOn(console, "log").mockImplementation(() => {});
		const rateLimiter = { limit: vi.fn().mockResolvedValue({ success: true }) };
		const { exporter, ready } = createExporter(storage, {
			CLOUDFLARE_API_TOKEN: "token",
			CONFIG_KV: { get: vi.fn().mockResolvedValue(null) },
			CF_API_RATE_LIMITER: rateLimiter,
		});
		await ready;

		await exporter.alarm();
		await exporter.alarm();

		expect(fetch).toHaveBeenCalledTimes(3);
		expect(storage.setAlarm).toHaveBeenCalledTimes(2);
		consoleLog.mockRestore();
		vi.unstubAllGlobals();
	});

	it("stops a legacy inactive query alarm without fetching or rescheduling", async () => {
		const storage = new AlarmStorage();
		storage.values.set("state", storedState());
		const fetch = vi.fn<typeof globalThis.fetch>();
		vi.stubGlobal("fetch", fetch);
		const rateLimiter = { limit: vi.fn().mockResolvedValue({ success: true }) };
		const { exporter, ready } = createExporter(storage, {
			CLOUDFLARE_API_TOKEN: "token",
			CONFIG_KV: { get: vi.fn().mockResolvedValue(null) },
			CF_API_RATE_LIMITER: rateLimiter,
		});
		await ready;

		await expect(exporter.alarm()).resolves.toBeUndefined();

		expect(fetch).not.toHaveBeenCalled();
		expect(rateLimiter.limit).not.toHaveBeenCalled();
		expect(storage.setAlarm).not.toHaveBeenCalled();
		expect(storage.values.get("state")).toMatchObject({
			profileDisabled: true,
		});
	});

	it("stops active query alarms for an account-wide free-tier override", async () => {
		const storage = new AlarmStorage();
		storage.values.set("state", {
			...storedState(),
			queryName: "http-metrics",
			zones: [
				{
					id: "zone-id",
					name: "example.com",
					status: "active",
					plan: { id: "paid", name: "Paid" },
					account: { id: "account-id", name: "Account" },
				},
			],
		});
		const fetch = vi.fn<typeof globalThis.fetch>();
		vi.stubGlobal("fetch", fetch);
		const { exporter, ready } = createExporter(storage, {
			CLOUDFLARE_API_TOKEN: "token",
			CF_FREE_TIER_ACCOUNTS: "account-id",
			CONFIG_KV: { get: vi.fn().mockResolvedValue(null) },
			CF_API_RATE_LIMITER: {
				limit: vi.fn().mockResolvedValue({ success: true }),
			},
		});
		await ready;

		await exporter.alarm();

		expect(fetch).not.toHaveBeenCalled();
		expect(storage.setAlarm).not.toHaveBeenCalled();
		expect(storage.values.get("state")).toMatchObject({
			profileDisabled: true,
		});
	});

	it("stops hostname query alarms when the hostname allowlist is empty", async () => {
		const storage = new AlarmStorage();
		storage.values.set("state", {
			...storedState(),
			queryName: "hostname-http-metrics",
		});
		const fetch = vi.fn<typeof globalThis.fetch>();
		vi.stubGlobal("fetch", fetch);
		const { exporter, ready } = createExporter(storage, {
			CLOUDFLARE_API_TOKEN: "token",
			CONFIG_KV: { get: vi.fn().mockResolvedValue(null) },
			CF_API_RATE_LIMITER: {
				limit: vi.fn().mockResolvedValue({ success: true }),
			},
		});
		await ready;

		await exporter.alarm();

		expect(fetch).not.toHaveBeenCalled();
		expect(storage.setAlarm).not.toHaveBeenCalled();
		expect(storage.values.get("state")).toMatchObject({
			profileDisabled: true,
		});
	});

	it("does not export stale metrics while a query is profile-disabled", async () => {
		const storage = new AlarmStorage();
		storage.values.set("state", {
			...storedState(),
			metrics: [
				{
					name: "cloudflare_zone_requests_total",
					type: "counter",
					help: "Requests",
					values: [{ labels: {}, value: 123 }],
				},
			],
			profileDisabled: true,
		});
		const { exporter, ready } = createExporter(storage);
		await ready;

		await expect(exporter.export()).resolves.toEqual([]);
	});

	it("keeps stale metrics disabled until a re-enabled query refresh succeeds", async () => {
		const storage = new AlarmStorage();
		const zone = {
			id: "zone-id",
			name: "example.com",
			status: "active",
			plan: { id: "paid", name: "Paid" },
			account: { id: "account-id", name: "Account" },
		};
		storage.values.set("state", {
			...storedState(),
			queryName: "http-metrics",
			zones: [zone],
			metrics: [
				{
					name: "cloudflare_zone_requests_total",
					type: "counter",
					help: "Requests",
					values: [{ labels: { zone: "example.com" }, value: 123 }],
				},
			],
			lastRefresh: 1,
			profileDisabled: true,
		});
		const fetch = vi
			.fn<typeof globalThis.fetch>()
			.mockRejectedValueOnce(new Error("Cloudflare temporarily unavailable"))
			.mockResolvedValue(
				new Response(
					JSON.stringify({
						data: {
							viewer: {
								zones: [
									{
										zoneTag: "zone-id",
										httpRequests1mGroups: [{ sum: { requests: 7 } }],
										firewallEventsAdaptiveGroups: [],
									},
								],
							},
						},
					}),
					{ headers: { "content-type": "application/json" } },
				),
			);
		vi.stubGlobal("fetch", fetch);
		vi.spyOn(console, "log").mockImplementation(() => {});
		const { exporter, ready } = createExporter(storage, {
			CLOUDFLARE_API_TOKEN: "token",
			CONFIG_KV: { get: vi.fn().mockResolvedValue(null) },
			CF_API_RATE_LIMITER: {
				limit: vi.fn().mockResolvedValue({ success: true }),
			},
		});
		await ready;

		await exporter.updateZoneContext(
			"account-id",
			"Account",
			[zone],
			{},
			{
				mintime: "2026-01-01T00:00:00.000Z",
				maxtime: "2026-01-01T00:01:00.000Z",
			},
		);

		expect(storage.values.get("state")).toMatchObject({
			profileDisabled: true,
			lastError: "GraphQL error: [Network] Cloudflare temporarily unavailable",
		});
		await expect(exporter.export()).resolves.toEqual([]);

		await exporter.alarm();

		expect(fetch).toHaveBeenCalledTimes(2);
		expect(storage.setAlarm).toHaveBeenCalledTimes(2);
		expect(storage.values.get("state")).toMatchObject({
			profileDisabled: false,
			lastError: null,
		});
		const metrics = await exporter.export();
		const requests = metrics.find(
			(metric) => metric.name === "cloudflare_zone_requests_total",
		);
		expect(requests?.values[0]?.value).toBe(7);
	});

	it("retries alarm bootstrap when a re-enabled query cannot schedule", async () => {
		const storage = new AlarmStorage();
		const zone = {
			id: "zone-id",
			name: "example.com",
			status: "active",
			plan: { id: "paid", name: "Paid" },
			account: { id: "account-id", name: "Account" },
		};
		storage.values.set("state", {
			...storedState(),
			queryName: "http-metrics",
			zones: [zone],
			lastRefresh: 1,
			profileDisabled: true,
		});
		storage.setAlarm.mockRejectedValueOnce(
			new Error("alarm scheduling temporarily unavailable"),
		);
		const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(
			async () =>
				new Response(JSON.stringify({ data: { viewer: { zones: [] } } }), {
					headers: { "content-type": "application/json" },
				}),
		);
		vi.stubGlobal("fetch", fetch);
		const rateLimiter = { limit: vi.fn().mockResolvedValue({ success: true }) };
		const { exporter, ready } = createExporter(storage, {
			CLOUDFLARE_API_TOKEN: "token",
			CONFIG_KV: { get: vi.fn().mockResolvedValue(null) },
			CF_API_RATE_LIMITER: rateLimiter,
		});
		await ready;

		const updateContext = () =>
			exporter.updateZoneContext(
				"account-id",
				"Account",
				[zone],
				{},
				{
					mintime: "2026-01-01T00:00:00.000Z",
					maxtime: "2026-01-01T00:01:00.000Z",
				},
			);

		await expect(updateContext()).rejects.toThrow(
			"alarm scheduling temporarily unavailable",
		);
		expect(storage.values.get("state")).toMatchObject({
			profileDisabled: true,
		});

		await expect(updateContext()).resolves.toBeUndefined();

		expect(fetch).toHaveBeenCalledTimes(2);
		expect(storage.setAlarm).toHaveBeenCalledTimes(2);
		expect(storage.values.get("state")).toMatchObject({
			profileDisabled: false,
		});
	});

	it("does not double-count when the platform retries the same alarm window", async () => {
		const storage = new AlarmStorage();
		const zone = {
			id: "zone-id",
			name: "example.com",
			status: "active",
			plan: { id: "paid", name: "Paid" },
			account: { id: "account-id", name: "Account" },
		};
		storage.values.set("state", {
			...storedState(),
			queryName: "http-metrics",
			zones: [zone],
		});
		storage.setAlarm
			.mockRejectedValueOnce(new Error("ordinary alarm scheduling failed"))
			.mockRejectedValueOnce(new Error("recovery alarm scheduling failed"));
		const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(
			new Response(
				JSON.stringify({
					data: {
						viewer: {
							zones: [
								{
									zoneTag: "zone-id",
									httpRequests1mGroups: [
										{
											sum: { requests: 42 },
										},
									],
									firewallEventsAdaptiveGroups: [],
								},
							],
						},
					},
				}),
				{ headers: { "content-type": "application/json" } },
			),
		);
		vi.stubGlobal("fetch", fetch);
		vi.spyOn(console, "log").mockImplementation(() => {});
		const rateLimiter = { limit: vi.fn().mockResolvedValue({ success: true }) };
		const { exporter, ready } = createExporter(storage, {
			CLOUDFLARE_API_TOKEN: "token",
			CONFIG_KV: { get: vi.fn().mockResolvedValue(null) },
			CF_API_RATE_LIMITER: rateLimiter,
		});
		await ready;

		await expect(exporter.alarm()).rejects.toThrow(
			"recovery alarm scheduling failed",
		);
		await exporter.alarm();

		const metrics = await exporter.export();
		const requests = metrics.find(
			(metric) => metric.name === "cloudflare_zone_requests_total",
		);
		expect(requests?.values[0]?.value).toBe(42);
	});

	it("retries a transient constructor load before initialize can overwrite state", async () => {
		const storage = new AlarmStorage();
		storage.getManyFailures = 1;
		storage.values.set("state", storedState());
		const { exporter, ready } = createExporter(storage);
		await ready;

		await exporter.initialize("account:account-id:worker-totals");

		await expect(exporter.export()).resolves.toEqual([]);
	});
});
