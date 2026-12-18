# Contributing

## Setup

```
git clone https://github.com/steffenaxer/colab-llm && cd colab-llm
npm install          # dev tools
git config core.hooksPath .githooks   # the same lint and tests before every commit
npm run lint
npm test             # Node tests and the Python watchdog tests (Python 3 needed)
```

Node 22 or newer. The pure logic lives in `lib/` and has unit tests; `oc-colab.js` only orchestrates. Parts that talk to Colab
(allocation, SSH, the in-kernel watchdog) can only be checked by a real run: follow the smoke test in
[docs/operations.md](docs/operations.md#smoke-test); it costs about 0.5 compute units.

## Rules that must keep holding

1. Only included compute units are spent: the 100-unit reserve, the hour cap, GPUs with 24 GB or more.
2. The watchdog runs before anything can run unattended, and every exit path releases the GPU or says it could not.
3. The opencode config is restored after use, also after a crash.
4. Anything money-relevant gets a unit test; a measured number cites its raw log in `docs/measurements/`.
5. Docs state facts with a source or a measurement; no status banners, no dates in prose.

## Pull requests

Small, one purpose, with the checklist of the template. CI runs lint and tests on Linux and Windows with Node 22 and 24.
Describe changes in `CHANGELOG.md` under "Unreleased".
