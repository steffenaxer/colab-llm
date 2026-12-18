"""Time an OpenAI-compatible server on an agent-shaped workload.

An agent loop resends the whole conversation on every turn, so a server that keeps the prefix in its cache answers later
turns much faster. This sends one long fixed prefix (system prompt plus file contents) and then TURNS follow-ups, each
appending the previous answer, and prints time to first token, total time and decode speed per turn.

usage: [EFFORT=low] BENCH_API_KEY=... agent_turns.py BASE_URL MODEL [PREFIX_TOKENS] [TURNS]
EFFORT is the reasoning_effort passed to the chat template (default low; a bare "off" returns HTTP 500 on llama.cpp).
"""
import json
import os
import sys
import time
import urllib.request

base, model = sys.argv[1:3]
key = os.environ["BENCH_API_KEY"]  # not an argument: arguments end up in the shell history and the process list
prefix_tokens = int(sys.argv[3]) if len(sys.argv) > 3 else 8000
turns = int(sys.argv[4]) if len(sys.argv) > 4 else 5

# Deterministic filler that looks like source code; about 11 tokens per line.
line = "def handler_{i}(request, context):\n    return context.lookup(request.id, default={i})\n"
code = "".join(line.format(i=i) for i in range(prefix_tokens // 11))
messages = [
    {"role": "system", "content": "You are a coding agent. Be concise.\n\nRepository excerpt:\n" + code},
]
questions = [
    "Name the function with the highest default value in one short sentence.",
    "How many functions are defined? Answer with a number only.",
    "Which function comes first? One word.",
    "Which function comes last? One word.",
    "Summarize the pattern of these functions in one sentence.",
]

def ask(messages):
    body = json.dumps({"model": model, "messages": messages, "max_tokens": 96, "stream": True, "temperature": 0,
                       "chat_template_kwargs": {"reasoning_effort": os.environ.get("EFFORT", "low")}}).encode()
    request = urllib.request.Request(base + "/chat/completions", body,
                                     {"Authorization": f"Bearer {key}", "Content-Type": "application/json"})
    began = time.time()
    first = None
    text = ""
    pieces = 0
    with urllib.request.urlopen(request, timeout=600) as response:
        for raw in response:
            raw = raw.decode().strip()
            if not raw.startswith("data:") or raw.endswith("[DONE]"):
                continue
            choices = json.loads(raw[5:]).get("choices")
            if not choices:  # a final usage chunk has none
                continue
            delta = choices[0].get("delta", {})
            piece = delta.get("content") or ""
            if (piece or delta.get("reasoning_content")) and first is None:
                first = time.time()
            text += piece
            pieces += bool(piece or delta.get("reasoning_content"))
    end = time.time()
    first = first or end
    decode_seconds = max(end - first, 1e-6)
    return text, first - began, end - began, pieces / decode_seconds

print(f"prefix about {prefix_tokens} tokens, {turns} turns")
print("turn  first-token  total   decode(pieces/s)")
for turn in range(turns):
    messages.append({"role": "user", "content": questions[turn % len(questions)]})
    text, first_token, total, rate = ask(messages)
    messages.append({"role": "assistant", "content": text})
    print(f"{turn + 1:>4}  {first_token:>9.1f} s  {total:>5.1f} s  {rate:>6.1f}")
