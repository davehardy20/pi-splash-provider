import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { X509Certificate } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const worktree = fs.realpathSync(fileURLToPath(new URL("..", import.meta.url)));
const project = JSON.parse(
	fs.readFileSync(path.join(worktree, "package.json"), "utf8"),
);
assert.ok(
	process.argv[2] && path.isAbsolute(process.argv[2]),
	"Pass the absolute path to the installed OpenSSL executable.",
);
const openssl = fs.realpathSync(process.argv[2]);
const sdkRoot = path.join(
	worktree,
	"node_modules/@earendil-works/pi-coding-agent",
);
const sdk = JSON.parse(
	fs.readFileSync(path.join(sdkRoot, "package.json"), "utf8"),
);
const sdkRequire = createRequire(path.join(sdkRoot, sdk.exports["."].import));
const semver = sdkRequire("semver");
assert.ok(
	semver.satisfies(
		sdk.version,
		project.devDependencies["@earendil-works/pi-coding-agent"],
	),
);
assert.ok(semver.satisfies(process.versions.node, sdk.engines.node));
const overrides = project.overrides?.["@earendil-works/pi-coding-agent"] ?? {};
const selected = {};
for (const name of ["cross-spawn", "undici", "typebox"]) {
	const requested = overrides[name] ?? sdk.dependencies[name];
	assert.equal(typeof requested, "string");
	const entry = fs.realpathSync(sdkRequire.resolve(name));
	const relative = path.relative(path.join(worktree, "node_modules"), entry);
	assert.ok(
		relative &&
			!path.isAbsolute(relative) &&
			relative !== ".." &&
			!relative.startsWith(`..${path.sep}`),
	);
	let directory = path.dirname(entry);
	while (directory !== path.dirname(directory)) {
		const manifest = path.join(directory, "package.json");
		if (fs.existsSync(manifest)) {
			const value = JSON.parse(fs.readFileSync(manifest, "utf8"));
			if (value.name === name) {
				assert.ok(semver.satisfies(value.version, requested));
				selected[name] = {
					entry,
					root: directory,
					version: value.version,
					sdkDeclaredSpec: sdk.dependencies[name],
					overrideSpec: overrides[name] ?? null,
				};
				break;
			}
		}
		directory = path.dirname(directory);
	}
	assert.ok(selected[name]);
}

const scratch = fs.mkdtempSync(path.join(tmpdir(), "splash-sdk-security-"));
const agents = [];
const servers = [];
const result = {
	sdk: sdk.version,
	selected,
	node: process.version,
	probes: {},
	cleanupComplete: false,
};
const requestCounts = { http: 0, https: 0 };
const abortObserved = new Map();
const childEnv = {
	PATH: [path.dirname(process.execPath), path.dirname(openssl)].join(
		path.delimiter,
	),
	HOME: scratch,
	TMPDIR: scratch,
	TEMP: scratch,
	TMP: scratch,
	LANG: "C.UTF-8",
};
if (process.env.SystemRoot) childEnv.SystemRoot = process.env.SystemRoot;

async function listen(server) {
	const sockets = new Set();
	server.on("connection", (socket) => {
		sockets.add(socket);
		socket.once("close", () => sockets.delete(socket));
	});
	servers.push({ server, sockets });
	await new Promise((resolve, reject) => {
		server.once("error", reject);
		server.listen(0, "127.0.0.1", () => {
			server.off("error", reject);
			resolve();
		});
	});
	return server.address().port;
}

function handler(kind) {
	return (request, response) => {
		requestCounts[kind]++;
		if (request.url === "/abort") {
			abortObserved.get(kind)?.();
			return; // Client cancellation must terminate this socket.
		}
		if (request.url !== "/sdk-probe" || request.method !== "GET") {
			response.writeHead(400).end("unexpected fixture request");
			return;
		}
		response.setHeader("content-type", "application/json");
		response.end(JSON.stringify({ ok: true, route: "/sdk-probe" }));
	};
}

const errorCode = (error) => error?.code ?? error?.cause?.code;

async function checkAbort(undici, kind, url, dispatcher) {
	const controller = new AbortController();
	const signal = AbortSignal.any([
		controller.signal,
		AbortSignal.timeout(2000),
	]);
	const observed = new Promise((resolve) => abortObserved.set(kind, resolve));
	const start = performance.now();
	const pending = undici.request(url, { dispatcher, signal });
	try {
		await Promise.race([
			observed,
			pending.then(() => {
				throw new Error("Abort fixture unexpectedly responded");
			}),
		]);
		controller.abort();
		await assert.rejects(
			pending,
			(error) =>
				error?.name === "AbortError" ||
				["UND_ERR_ABORTED", "ABORT_ERR"].includes(errorCode(error)),
		);
		const elapsed = performance.now() - start;
		assert.ok(elapsed < 2500);
		return Math.round(elapsed);
	} finally {
		controller.abort();
		abortObserved.delete(kind);
	}
}

try {
	const literal = [
		"space value",
		'quote"value',
		"apostrophe'value",
		"$(no-command)",
		"semi;colon",
		"& literal",
	];
	const spawn = sdkRequire("cross-spawn");
	const processResult = spawn.sync(
		process.execPath,
		[
			"-e",
			"process.stdout.write(JSON.stringify(process.argv.slice(1)))",
			"--",
			...literal,
		],
		{
			encoding: "utf8",
			shell: false,
			timeout: 2000,
			maxBuffer: 4096,
			env: childEnv,
			cwd: scratch,
		},
	);
	assert.ok(processResult.error === null || processResult.error === undefined);
	assert.equal(processResult.status, 0);
	assert.equal(processResult.signal, null);
	assert.equal(processResult.stderr, "");
	assert.deepEqual(JSON.parse(processResult.stdout), literal);
	result.probes.process = {
		pass: true,
		literalArgumentCount: literal.length,
		shell: false,
		status: processResult.status,
	};

	const { Type } = await import(
		pathToFileURL(sdkRequire.resolve("typebox")).href
	);
	const { Compile } = await import(
		pathToFileURL(sdkRequire.resolve("typebox/compile")).href
	);
	const compiled = Compile(
		Type.Object({ name: Type.String(), count: Type.Integer() }),
	);
	assert.equal(compiled.Check({ name: "fixture", count: 2 }), true);
	assert.equal(compiled.Check({ name: 7, count: "two" }), false);
	assert.equal(compiled.Check({ name: "fixture" }), false);
	result.probes.schema = {
		pass: true,
		positive: true,
		wrongTypesRejected: true,
		missingRequiredRejected: true,
	};

	const undici = sdkRequire("undici");
	const httpAgent = new undici.Agent({
		connect: { timeout: 1000 },
		maxResponseSize: 4096,
	});
	agents.push(httpAgent);
	const httpPort = await listen(http.createServer(handler("http")));
	const plain = await undici.request(`http://127.0.0.1:${httpPort}/sdk-probe`, {
		dispatcher: httpAgent,
		signal: AbortSignal.timeout(2000),
	});
	assert.equal(plain.statusCode, 200);
	assert.deepEqual(await plain.body.json(), { ok: true, route: "/sdk-probe" });
	const abortElapsedMs = await checkAbort(
		undici,
		"http",
		`http://127.0.0.1:${httpPort}/abort`,
		httpAgent,
	);
	result.probes.http = {
		pass: true,
		explicitNonProxyAgent: true,
		boundedResponse: true,
		abortElapsedMs: Math.round(abortElapsedMs),
	};

	const keyFile = path.join(scratch, "fixture-key.pem");
	const certificateFile = path.join(scratch, "fixture-cert.pem");
	result.openssl = {
		path: fs.realpathSync(openssl),
		version: execFileSync(openssl, ["version"], {
			encoding: "utf8",
			env: childEnv,
			cwd: scratch,
			timeout: 2000,
		}).trim(),
	};
	execFileSync(
		openssl,
		[
			"req",
			"-x509",
			"-newkey",
			"rsa:2048",
			"-nodes",
			"-sha256",
			"-days",
			"1",
			"-subj",
			"/CN=localhost",
			"-addext",
			"subjectAltName=DNS:localhost,IP:127.0.0.1",
			"-keyout",
			keyFile,
			"-out",
			certificateFile,
		],
		{ env: childEnv, cwd: scratch, timeout: 5000, stdio: "ignore" },
	);
	const certificate = fs.readFileSync(certificateFile);
	const tlsPort = await listen(
		https.createServer(
			{ key: fs.readFileSync(keyFile), cert: certificate },
			handler("https"),
		),
	);
	const untrusted = new undici.Agent({
		connect: { timeout: 1000, rejectUnauthorized: true },
		maxResponseSize: 4096,
	});
	const trusted = new undici.Agent({
		connect: { timeout: 1000, ca: certificate, rejectUnauthorized: true },
		maxResponseSize: 4096,
	});
	const mismatch = new undici.Agent({
		connect: {
			timeout: 1000,
			ca: certificate,
			rejectUnauthorized: true,
			servername: "wrong.invalid",
		},
		maxResponseSize: 4096,
	});
	agents.push(untrusted, trusted, mismatch);
	await assert.rejects(
		undici.request(`https://127.0.0.1:${tlsPort}/sdk-probe`, {
			dispatcher: untrusted,
			signal: AbortSignal.timeout(2000),
		}),
		(error) =>
			["DEPTH_ZERO_SELF_SIGNED_CERT", "SELF_SIGNED_CERT_IN_CHAIN"].includes(
				errorCode(error),
			),
	);
	const encrypted = await undici.request(
		`https://127.0.0.1:${tlsPort}/sdk-probe`,
		{ dispatcher: trusted, signal: AbortSignal.timeout(2000) },
	);
	assert.equal(encrypted.statusCode, 200);
	assert.deepEqual(await encrypted.body.json(), {
		ok: true,
		route: "/sdk-probe",
	});
	await assert.rejects(
		undici.request(`https://127.0.0.1:${tlsPort}/sdk-probe`, {
			dispatcher: mismatch,
			signal: AbortSignal.timeout(2000),
		}),
		(error) => errorCode(error) === "ERR_TLS_CERT_ALTNAME_INVALID",
	);
	const tlsAbortElapsedMs = await checkAbort(
		undici,
		"https",
		`https://127.0.0.1:${tlsPort}/abort`,
		trusted,
	);
	assert.equal(requestCounts.http, 2);
	assert.equal(requestCounts.https, 2); // Untrusted and hostname-mismatch attempts never reached HTTP.
	result.probes.tls = {
		pass: true,
		trustedPrivateCaAccepted: true,
		untrustedCertificateRejected: true,
		hostnameMismatchRejected: true,
		abort: true,
		abortElapsedMs: tlsAbortElapsedMs,
		certificateFingerprint: new X509Certificate(certificate).fingerprint256,
	};
} finally {
	const destroyed = await Promise.allSettled(
		agents.map((agent) => agent.destroy()),
	);
	for (const { server, sockets } of servers) {
		for (const socket of sockets) socket.destroy();
		server.closeAllConnections();
		if (server.listening) await new Promise((resolve) => server.close(resolve));
	}
	fs.rmSync(scratch, { recursive: true, force: true });
	assert.ok(destroyed.every((value) => value.status === "fulfilled"));
	assert.ok(!fs.existsSync(scratch));
	result.cleanupComplete = true;
}

assert.ok(Object.values(result.probes).every((probe) => probe.pass));
console.log(JSON.stringify(result, null, 2));
