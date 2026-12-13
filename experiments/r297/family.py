#!/usr/bin/env python3
"""An independent reader for the family key, and the check that it agrees with the product.

`distill/family.ts` decides what counts as the same experience. Everything downstream - the replay's
family counts, the write-side floor, the read-side signature - is a statistic over that decision, so a
second reader that disagrees with the first produces numbers that look like measurements and are not.
This module is that second reader, written against the same sixteen vectors the TypeScript suite
asserts, so a drift in either direction fails a test rather than a report.

Two details are not incidental:

  * `content_key` walks UTF-16 code units, because `charCodeAt` does. Iterating code points instead
    would agree on ASCII and disagree on everything a surrogate pair encodes, which is exactly the case
    a parity check between two languages is for.
  * `payload_shape` separates "no payload" from "a payload with no paths". The product hashes those
    differently, so a reader that collapses them reports the same family for two different rules.
"""
from __future__ import annotations

import json
from pathlib import Path
from typing import Any

FAMILY_KEY_VERSION = "family/1"
NONE = "none"
EMPTY = "empty"

SCOPE_FIELDS = ("task", "domain", "schemaDigest", "intent", "field", "reasonCode")
MISSING = object()


def content_key(text: str) -> str:
    """FNV-1a pair over UTF-16 code units, truncated to sixteen hex characters.

    The product's `contentKey` is this exact loop; the parity check in `check_vectors` is what keeps
    the two from drifting.
    """
    raw = text.encode("utf-16-le")
    h1 = 0x811C9DC5
    h2 = 0x01000193
    for index in range(0, len(raw), 2):
        unit = raw[index] | (raw[index + 1] << 8)
        h1 = ((h1 ^ unit) * 0x01000193) & 0xFFFFFFFF
        h2 = ((h2 ^ unit) * 0x85EBCA6B) & 0xFFFFFFFF
    return f"{h1:08x}{h2:08x}"[:16]


def scope_key(scope: dict[str, Any]) -> str:
    return "|".join(str(scope.get(field, "")) for field in SCOPE_FIELDS)


def _walk(value: Any, prefix: str, out: set[str]) -> None:
    if isinstance(value, list):
        element = f"{prefix}[]"
        if not value:
            if prefix:
                out.add(element)
            return
        for entry in value:
            _walk(entry, element, out)
        return
    if isinstance(value, dict):
        keys = sorted(value.keys())
        if not keys:
            if prefix:
                out.add(prefix)
            return
        for key in keys:
            _walk(value[key], key if prefix == "" else f"{prefix}.{key}", out)
        return
    if prefix:
        out.add(prefix)


def key_paths(payload: Any) -> list[str]:
    out: set[str] = set()
    _walk(payload, "", out)
    return sorted(out)


def payload_shape(payload: Any) -> str:
    if payload is MISSING:
        return NONE
    paths = key_paths(payload)
    return EMPTY if not paths else ",".join(paths)


def family_key(identity: dict[str, Any]) -> str:
    payload = identity["payload"] if "payload" in identity else MISSING
    return content_key(
        "|".join(
            [
                FAMILY_KEY_VERSION,
                str(identity["namespace"]),
                str(identity["kind"]),
                scope_key(identity["scope"]),
                str(identity.get("polarity") or "unclassified"),
                payload_shape(payload),
            ]
        )
    )


VECTORS = Path(__file__).resolve().parents[2] / "eval" / "fixtures" / "family-vectors.json"


def load_vectors() -> list[dict[str, Any]]:
    return json.loads(VECTORS.read_text())["vectors"]


def check_vectors() -> list[str]:
    """Return the vectors on which this reader and the product disagree; empty means agreement."""
    disagreements: list[str] = []
    for vector in load_vectors():
        expected = vector["key"]
        actual = family_key(vector["input"])
        shape = payload_shape(vector["input"]["payload"] if "payload" in vector["input"] else MISSING)
        if actual != expected or shape != vector["payloadShape"]:
            disagreements.append(f"{vector['name']}: product {expected}/{vector['payloadShape']} reader {actual}/{shape}")
    return disagreements


if __name__ == "__main__":
    problems = check_vectors()
    if problems:
        raise SystemExit("family reader disagrees with the product:\n  " + "\n  ".join(problems))
    print(f"r297: {len(load_vectors())} family vectors agree between the TS product and this reader")
