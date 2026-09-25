# pi-splash-provider

Pi package that registers a local [Splash](https://github.com/incoai/splash)
server (incoai/splash) as a model provider, using its OpenAI-compatible
`/v1` API.

## What it does

On Pi startup the extension calls `GET {baseUrl}/models` on the Splash
server and registers every discovered model under a `splash` provider:

- Provider id: `splash` (pick via `/model -> splash/...`)
- 256K context window, zero cost, plain-text input
- No API key needed (Splash binds localhost only)

If Splash is not running when Pi starts, the provider is simply not
registered — start Splash and restart Pi.

## Usage

```bash
# Start Splash first (oMLX typically owns port 8000)
splash serve --model incoai/Qwen3.8-27B-Splash --port 8010

# Then launch Pi and select the model
# /model -> splash/incoai/Qwen3.8-27B-Splash
```

Override the endpoint with `SPLASH_BASE_URL`
(default: `http://127.0.0.1:8010/v1`).

## Install

In `~/.pi/agent/settings.json` `packages`:

```json
"../../tools/pi-splash-provider"
```

## Notes

- Splash only serves its own package format — stock
  `incoai/Qwen3.8-27B-Splash` and `incoai/Qwen3.6-35B-A3B-Splash` today.
  Abliterated/obliterated MLX checkpoints stay on oMLX.
- `reasoning: false` avoids sending thinking-model parameters Splash may
  reject; flip it in `src/index.ts` if thinking output renders oddly.
- Stop Splash properly with `kill -INT $(lsof -tiTCP:8010 -sTCP:LISTEN)`;
  `pkill -f "splash serve"` does not reach the daemonized server.

## Development

```bash
npm install
npm run typecheck
npm test
```
