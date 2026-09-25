/**
 * Splash Provider Pi package
 *
 * Registers a local Splash server (incoai/splash) as a model provider using
 * its OpenAI-compatible /v1 API. Models are discovered from GET /v1/models
 * at startup; if Splash is not running, the provider is simply not
 * registered (restart Pi after starting Splash).
 *
 * Usage:
 *   splash serve --model incoai/Qwen3.8-27B-Splash --port 8010
 *   # then launch pi and pick /model -> splash/incoai/Qwen3.8-27B-Splash
 *
 * Override the endpoint with SPLASH_BASE_URL
 * (default: http://127.0.0.1:8010/v1).
 */

import type {
	ExtensionAPI,
	ProviderModelConfig,
} from "@earendil-works/pi-coding-agent";

const BASE_URL = process.env.SPLASH_BASE_URL ?? "http://127.0.0.1:8010/v1";
const DISCOVERY_TIMEOUT_MS = 2000;

/** Model definition shape accepted by pi.registerProvider (legacy form). */
export type PiModelDef = ProviderModelConfig;

/** Splash serves one model per server process; 256K context per its docs. */
const SPLASH_CONTEXT_WINDOW = 256000;
const SPLASH_MAX_TOKENS = 8192;

interface OpenAiModel {
	id?: unknown;
}

/**
 * Map an OpenAI-style /v1/models payload to Pi model definitions.
 * Entries without a non-empty string id are skipped.
 */
export function toPiModels(payload: unknown): PiModelDef[] {
	if (typeof payload !== "object" || payload === null) return [];
	const data = (payload as { data?: unknown }).data;
	if (!Array.isArray(data)) return [];
	const models: PiModelDef[] = [];
	for (const raw of data) {
		if (typeof raw !== "object" || raw === null) continue;
		const id = (raw as OpenAiModel).id;
		if (typeof id !== "string" || id.length === 0) continue;
		models.push({
			id,
			name: id.split("/").pop() ?? id,
			reasoning: false,
			input: ["text"],
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
			contextWindow: SPLASH_CONTEXT_WINDOW,
			maxTokens: SPLASH_MAX_TOKENS,
		});
	}
	return models;
}

export default async function splashProvider(pi: ExtensionAPI): Promise<void> {
	let models: PiModelDef[] = [];
	try {
		const res = await fetch(`${BASE_URL}/models`, {
			signal: AbortSignal.timeout(DISCOVERY_TIMEOUT_MS),
		});
		if (res.ok) {
			models = toPiModels(await res.json());
		}
	} catch {
		// Splash not running — nothing to register.
	}

	if (models.length === 0) return;

	pi.registerProvider("splash", {
		name: "Splash (local)",
		baseUrl: BASE_URL,
		apiKey: "local", // Splash on localhost requires no real key
		api: "openai-completions",
		models,
	});
}
