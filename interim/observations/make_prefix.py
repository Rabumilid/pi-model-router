"""Write a deterministic text of about 33,000 tokens (about 132,000 characters at ~4 characters
per token) for O2 and O3. The same bytes every time, so the prefix is identical across runs.
The real token count is what the provider reports (input + cached tokens in the probe log).

    python3 make_prefix.py /out/prefix.txt [chars]
"""

import sys

path = sys.argv[1]
target = int(sys.argv[2]) if len(sys.argv) > 2 else 132_000
lines = ["Reference material for this session. Do not summarise it; it is here only as context.", ""]
i = 0
while sum(len(l) + 1 for l in lines) < target:
    lines.append(f"def ledger_entry_{i:05d}(amount_cents, currency='CAD'):  # entry {i}, batch {i % 97}, account {(i * 7919) % 10007}")
    lines.append(f"    return {{'id': {i}, 'amount_cents': amount_cents, 'currency': currency, 'checksum': {(i * 2654435761) % 4294967296}}}")
    i += 1
open(path, "w", encoding="utf-8").write("\n".join(lines) + "\n")
print(path, sum(len(l) + 1 for l in lines), "characters")
