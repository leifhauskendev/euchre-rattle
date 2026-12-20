#!/usr/bin/env python3
"""Times the engine on random deals, and checks alpha-beta against plain minimax.

Build the engine first with `bazel build //cli`, then run `python3 tools/bench.py`.
For each hand size it deals random positions at the start of a trick, solves them
with `solve`, and for the small sizes also with `slow`, which must agree.
"""

import random
import subprocess
import sys
import time

ENGINE = "bazel-bin/cli/cli"
RANKS = "9TJQKA"
SUITS = "CDHS"
DECK = [r + s for s in SUITS for r in RANKS]


def deal(size, pfeffer, rng):
    cards = rng.sample(DECK, 24)
    hands = [cards[k * size:(k + 1) * size] for k in range(4)]
    out = "-"
    if pfeffer:
        out = str(rng.randrange(4))
        hands[int(out)] = []
    leader = rng.choice([s for s in range(4) if str(s) != out])
    trump = rng.choice("CDHSN")
    words = ["".join(h) or "-" for h in hands]
    return f"{trump} {leader} {out} {' '.join(words)}"


def run(command, positions):
    text = "".join(f"{command} {p}\n" for p in positions)
    start = time.perf_counter()
    done = subprocess.run([ENGINE], input=text.encode(), capture_output=True, check=True)
    seconds = time.perf_counter() - start
    return done.stdout.decode().split("\n")[: len(positions)], seconds


def main():
    rng = random.Random(1)
    print("cards   kind      deals   solve, per deal   slow, per deal   agree")
    for size in range(1, 7):
        for pfeffer in (False, True):
            count = 200 if size <= 4 else 20 if size == 5 else 3
            positions = [deal(size, pfeffer, rng) for _ in range(count)]
            fast, fast_s = run("solve", positions)
            if any(not line.isdigit() for line in fast):
                print("unexpected answer:", fast[:3])
                sys.exit(1)
            slow_text, agree = "-", "-"
            if size <= 3:
                slow, slow_s = run("slow", positions)
                slow_text = f"{slow_s / count * 1000:10.3f} ms"
                agree = "yes" if slow == fast else "NO"
            kind = "pfeffer" if pfeffer else "4 hands"
            print(f"{size:5}   {kind:8}  {count:5}   {fast_s / count * 1000:10.3f} ms    {slow_text:>14}   {agree}")
            sys.stdout.flush()


if __name__ == "__main__":
    main()
