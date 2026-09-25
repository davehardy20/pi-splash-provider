import { describe, expect, it } from "vitest";

import { toPiModels } from "../src/index.js";

describe("toPiModels", () => {
	it("maps an OpenAI /v1/models payload to Pi model definitions", () => {
		const result = toPiModels({
			data: [{ id: "incoai/Qwen3.8-27B-Splash" }],
		});
		expect(result).toHaveLength(1);
		expect(result[0]).toEqual({
			id: "incoai/Qwen3.8-27B-Splash",
			name: "Qwen3.8-27B-Splash",
			reasoning: false,
			input: ["text"],
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
			contextWindow: 256000,
			maxTokens: 8192,
		});
	});

	it("derives the short name from the last path segment", () => {
		const [model] = toPiModels({ data: [{ id: "a/b/c" }] });
		expect(model?.name).toBe("c");
	});

	it("keeps the full id as name when there is no slash", () => {
		const [model] = toPiModels({ data: [{ id: "plain" }] });
		expect(model?.name).toBe("plain");
	});

	it("skips entries without a non-empty string id", () => {
		const result = toPiModels({
			data: [{ id: "" }, { id: 42 }, {}, null, "junk", { id: "ok" }],
		});
		expect(result).toHaveLength(1);
		expect(result[0]?.id).toBe("ok");
	});

	it("returns empty for non-object or missing-data payloads", () => {
		expect(toPiModels(null)).toEqual([]);
		expect(toPiModels(undefined)).toEqual([]);
		expect(toPiModels("nope")).toEqual([]);
		expect(toPiModels({})).toEqual([]);
		expect(toPiModels({ data: "not-an-array" })).toEqual([]);
		expect(toPiModels({ data: [] })).toEqual([]);
	});
});
