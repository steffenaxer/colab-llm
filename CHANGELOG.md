# Changelog

All notable changes. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## Unreleased

### Added
- A logo and badges in the README; the repository is public under the MIT license.
- `oc-colab doctor` and `oc-colab setup`: check, and install, everything the tool needs (uv, the Colab CLI, an SSH key, sign-in).
- Linux support: the Colab CLI runs in the local shell instead of WSL.
- ESLint and ruff, Node and Python tests on Linux and Windows in CI, Dependabot, a pre-commit hook.

## 0.1.0

First version: allocates a Colab L4 through the official CLI, serves Qwen4-35B-A3B with Strata over an SSH forward, runs opencode,
releases the GPU; balance reserve, hour cap and an in-kernel watchdog; warm mode; measurements of cold start and engines.
