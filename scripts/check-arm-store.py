#!/usr/bin/env python3
"""The two memory arms read one store — or the report says what they read instead.

R307's three-arm grid split the net memory effect into `knowledge` and `selection` and then could not defend
the second half: the two arms distilled three and four items, because the learn half is run once per arm and
the distiller is a sample. R308 pins the learn half to a list of failures, so no arm samples *which* tasks
taught, and this is the file that says whether the pin did what it promises.

What it asserts, and what it only measures, is the whole design:

- **Asserted.** Every memory arm carries a `pin` block, and the two blocks name the same list. An arm without
  one ran its learn half, and a dispatch of one pinned arm against one unpinned arm is not this experiment
  whatever its score says — that is a failure, with the reason printed.
- **Asserted.** Neither store is empty. A store that served nothing while the pass rates differ is a
  different defect, and it would otherwise be read as a selection effect.
- **Measured.** Whether the two stores ended up identical. The pin fixes the teaching set, not the words:
  the distiller refuses a claim it kept on another draw, and R308 measured 16 against 17 items with 3
  statements in common. Failing here would turn a measured boundary into a dispatch that can never be read,
  so it is printed as a count, a shared-statement number and two character totals.

The script existed inline in `host-arms.yml` first, and its first version read `tau2.pin` while the driver
writes `learning.pin`: the guard failed a grid whose arms were both pinned and valid, after the episodes were
paid for. A guard that cannot be run outside the workflow it guards is a guard nobody tests.

Usage: check-arm-store.py <arms-dir> <pin-name>
"""
from __future__ import annotations

import json
import pathlib
import sys


def store_of(arms: pathlib.Path, arm: str) -> tuple[dict, list[str]]:
    document = json.loads((arms / arm / "poc-l4.json").read_text())
    tau2 = document.get("tau2") or {}
    items = ((tau2.get("storeItems") or {}).get("items")) or []
    return tau2, [str(item.get("statement")) for item in items]


def pin_of(tau2: dict) -> dict:
    """The pin is a property of how the half was built, so it lives under `learning`."""
    return ((tau2.get("learning") or {}).get("pin")) or {}


def main(argv: list[str]) -> int:
    if len(argv) != 3:
        print("usage: check-arm-store.py <arms-dir> <pin-name>", file=sys.stderr)
        return 2
    arms, pin_name = pathlib.Path(argv[1]), argv[2]

    held_tau2, held = store_of(arms, "held")
    memory_tau2, memory = store_of(arms, "memory")

    blocks = {"held": pin_of(held_tau2), "memory": pin_of(memory_tau2)}
    for arm, block in blocks.items():
        if not block.get("source"):
            print(
                f"::error::the {arm} arm carries no pin: its learn half was run, not rebuilt",
                file=sys.stderr,
            )
            return 1

    failures = {arm: block.get("failures") for arm, block in blocks.items()}
    if failures["held"] != failures["memory"]:
        print(f"::error::the arms rebuilt from different lists: {failures}", file=sys.stderr)
        return 1

    if not held or not memory:
        print(
            f"::error::a memory arm served an empty store: held={len(held)} memory={len(memory)}",
            file=sys.stderr,
        )
        return 1

    shared = len([text for text in held if text in memory])
    print(f"pin: {pin_name} · {failures['held']} failure(s) taught both arms")
    print(
        f"store: held {len(held)} item(s)/{sum(len(text) for text in held)} char(s), "
        f"memory {len(memory)} item(s)/{sum(len(text) for text in memory)} char(s), "
        f"identical={sorted(held) == sorted(memory)}, shared statements={shared}"
    )
    for text in [t for t in held if t not in memory][:3]:
        print(f"only on held:   {text[:110]}")
    for text in [t for t in memory if t not in held][:3]:
        print(f"only on memory: {text[:110]}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
