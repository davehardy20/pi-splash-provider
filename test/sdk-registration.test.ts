import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it, vi } from "vitest";

it("queues a provider through the actual SDK loader with offline model discovery", async () => {
	const root = mkdtempSync(join(tmpdir(), "splash-sdk-registration-"));
	const agent = join(root, "agent");
	mkdirSync(agent);
	const endpoint = "http://127.0.0.1:35291/v1";
	vi.stubEnv("SPLASH_BASE_URL", endpoint);
	const discovery = vi.fn(async (input: Parameters<typeof fetch>[0]) => {
		expect(String(input)).toBe(`${endpoint}/models`);
		return new Response(JSON.stringify({ data: [{ id: "fixture/model" }] }));
	});
	vi.stubGlobal("fetch", discovery);
	try {
		const { discoverAndLoadExtensions } = await import(
			"@earendil-works/pi-coding-agent"
		);
		const entry = fileURLToPath(new URL("../src/index.ts", import.meta.url));
		const loaded = await discoverAndLoadExtensions([entry], root, agent);
		expect(loaded.errors).toEqual([]);
		expect(loaded.extensions).toHaveLength(1);
		expect(discovery).toHaveBeenCalledOnce();
		expect(loaded.runtime.pendingProviderRegistrations).toHaveLength(1);
		expect(loaded.runtime.pendingProviderRegistrations[0]).toMatchObject({
			name: "splash",
			config: {
				baseUrl: endpoint,
				api: "openai-completions",
				models: [{ id: "fixture/model", input: ["text"] }],
			},
		});
	} finally {
		vi.unstubAllGlobals();
		vi.unstubAllEnvs();
		rmSync(root, { recursive: true, force: true });
	}
});
