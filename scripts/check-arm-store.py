#!/usr/bin/env python3
"""The two memory arms read one store — or the report says what they read instead.

R307's three-arm grid split the net memory effect into `knowledge` and `selection` and then could not defend
the second half: the two arms distilled three and four items, because the learn half was run once per arm and
the distiller is a sample. R308 pinned the learn half to a list of failures, so no arm sampled *which* tasks
taught, and measured the remainder: 16 against 17 items with three statements in common, and `memory − held`
moving five points between two runs of the same grid.

R309 closes the remainder. A store can now be written to a snapshot and served from it (see
`packages/microglia/src/eval/store-snapshot.ts`), so the two arms can be served one identical store instead
of two stores that are merely built the same way. That turns the question this script asks from a
measurement into a gate:

- **Asserted, when the arms carry a store identity.** The digest a writing arm recorded and the digest a
  restoring arm checked are the same string. This is the exact claim — "one store, served two ways" — read
  from two artefacts rather than inferred from a name, and it is exact because it is a hash of the items
  rather than a comparison of the sample the artefact carries.
- **Asserted, in the pinned-only mode.** Every memory arm carries a `pin` block, and the two name the same
  list. An arm without one ran its learn half, and one pinned arm against one unpinned arm is not this
  experiment whatever its score says. This is the R308 mode, kept because a dispatch that has not been given
  a snapshot is still a dispatch whose two stores are two samples.
- **Asserted.** Neither store is empty. A store that served nothing while the pass rates differ is a
  different defect, and it would otherwise be read as a selection effect.
- **Measured.** Whether the two *samples* the artefacts carry agree. The sample is capped and clipped, so it
  is a projection of the store rather than the store; it is printed as counts, shared statements and two
  character totals, and `--require-one-store` promotes it to a failure for a dispatch whose stores are
  supposed to be one store.

The script existed inline in `host-arms.yml` first, and its first version read `tau2.pin` while the driver
writes `learning.pin`: the guard failed a grid whose arms were both pinned and valid, after the episodes were
paid for. A guard that cannot be run outside the workflow it guards is a guard nobody tests — so it is a
script with a self-test (`--self-test`) built from real artefact shapes.

Usage: check-arm-store.py <arms-dir> [pin-name] [--require-one-store] [--self-test]
"""
from __future__ import annotations

import json
import pathlib
import sys
import tempfile

ARMS = ("held", "memory")


def load(arms: pathlib.Path, arm: str) -> dict:
    return json.loads((arms / arm / "poc-l4.json").read_text())


def tau2_of(document: dict) -> dict:
    return document.get("tau2") or {}


def statements_of(tau2: dict) -> list[str]:
    items = ((tau2.get("storeItems") or {}).get("items")) or []
    return [str(item.get("statement")) for item in items]


def pin_of(tau2: dict) -> dict:
    """The pin is a property of how the half was built, so it lives under `learning`."""
    return ((tau2.get("learning") or {}).get("pin")) or {}


def identity_of(tau2: dict) -> dict:
    """How this arm describes the store it served: a restored block, or the digest it wrote."""
    learning = tau2.get("learning") or {}
    restored = learning.get("restored") or {}
    if restored.get("digest"):
        return {"digest": restored["digest"], "count": restored.get("count"), "file": restored.get("file")}
    if learning.get("storeDigest"):
        return {"digest": learning["storeDigest"], "count": learning.get("storeCount"), "file": None}
    return {}


def check(arms: pathlib.Path, pin_name: str, require_one_store: bool) -> int:
    documents = {arm: tau2_of(load(arms, arm)) for arm in ARMS}
    statements = {arm: statements_of(documents[arm]) for arm in ARMS}
    identities = {arm: identity_of(documents[arm]) for arm in ARMS}

    for arm in ARMS:
        if not statements[arm]:
            print(
                f"::error::the {arm} arm served an empty store: no sampled item carries a statement",
                file=sys.stderr,
            )
            return 1

    unidentified = [arm for arm in ARMS if not identities[arm].get("digest")]
    if not unidentified:
        digests = {arm: identities[arm]["digest"] for arm in ARMS}
        if digests["held"] != digests["memory"]:
            print(
                "::error::the two memory arms were served different stores: "
                f"held {digests['held'][:16]} memory {digests['memory'][:16]}",
                file=sys.stderr,
            )
            return 1
        files = {arm: identities[arm].get("file") for arm in ARMS}
        if files["held"] is not None and files["memory"] is not None and files["held"] != files["memory"]:
            print(
                f"::error::the arms restored from different files: {files['held']} against {files['memory']}",
                file=sys.stderr,
            )
            return 1
        counts = {arm: identities[arm].get("count") for arm in ARMS}
        source = "" if files["held"] is None else " · " + str(files["held"])
        written_by = [arm for arm in ARMS if identities[arm].get("file") is None]
        print(
            f"store identity: digest {digests['held'][:16]} on both arms · "
            f"held {counts['held']} item(s), memory {counts['memory']} item(s){source}"
        )
        if written_by:
            print(f"written by: {', '.join(written_by)} arm")
    else:
        # R308's mode: no snapshot, so the identity is the pin and the store is two samples of one build.
        blocks = {arm: pin_of(documents[arm]) for arm in ARMS}
        for arm, block in blocks.items():
            if not block.get("source"):
                print(
                    f"::error::the {arm} arm carries no pin and no store digest: its learn half was run and "
                    "nothing identifies the store it was served",
                    file=sys.stderr,
                )
                return 1
        failures = {arm: block.get("failures") for arm, block in blocks.items()}
        if failures["held"] != failures["memory"]:
            print(f"::error::the arms rebuilt from different lists: {failures}", file=sys.stderr)
            return 1
        print(f"pin: {pin_name} · {failures['held']} failure(s) taught both arms")

    held, memory = statements["held"], statements["memory"]
    shared = len([text for text in held if text in memory])
    identical = sorted(held) == sorted(memory)
    print(
        f"store sample: held {len(held)} item(s)/{sum(len(text) for text in held)} char(s), "
        f"memory {len(memory)} item(s)/{sum(len(text) for text in memory)} char(s), "
        f"identical={identical}, shared statements={shared}"
    )
    for text in [t for t in held if t not in memory][:3]:
        print(f"only on held:   {text[:110]}")
    for text in [t for t in memory if t not in held][:3]:
        print(f"only on memory: {text[:110]}")

    if require_one_store and not identical:
        # The digest already said the two stores are one; this says the sample the artefact carries agrees
        # with it. They can only disagree if one of the two is not reading what it names.
        print(
            "::error::the arms were served one store and their samples disagree, so one artefact is not "
            "describing the store it says it was served",
            file=sys.stderr,
        )
        return 1
    return 0


def self_test() -> int:
    """Two real artefact shapes, and every way the check can fail."""

    def document(learning: dict, statements: list[str]) -> dict:
        return {
            "id": "poc-l4",
            "tau2": {
                "learning": learning,
                "storeItems": {"items": [{"statement": text} for text in statements], "omitted": 0},
            },
        }

    digest = "a" * 64
    cases = [
        (
            "one restored store",
            {
                "held": document(
                    {"restored": {"file": "eval/stores/r309.json", "digest": digest, "count": 15}}, ["x", "y"]
                ),
                "memory": document(
                    {"restored": {"file": "eval/stores/r309.json", "digest": digest, "count": 15}}, ["x", "y"]
                ),
            },
            {},
            0,
        ),
        (
            "written then restored",
            {
                "held": document({"storeDigest": digest, "storeCount": 15}, ["x", "y"]),
                "memory": document(
                    {"restored": {"file": "/tmp/store.json", "digest": digest, "count": 15}}, ["x", "y"]
                ),
            },
            {},
            0,
        ),
        (
            "two stores",
            {
                "held": document({"storeDigest": digest}, ["x", "y"]),
                "memory": document(
                    {"restored": {"file": "/tmp/store.json", "digest": "b" * 64, "count": 16}}, ["x", "z"]
                ),
            },
            {},
            1,
        ),
        (
            "two files, one digest",
            {
                "held": document({"restored": {"file": "/tmp/a.json", "digest": digest, "count": 1}}, ["x"]),
                "memory": document({"restored": {"file": "/tmp/b.json", "digest": digest, "count": 1}}, ["x"]),
            },
            {},
            1,
        ),
        (
            "pinned-only mode, one sample each",
            {
                "held": document({"pin": {"source": "R92", "failures": 15}}, ["x"]),
                "memory": document({"pin": {"source": "R92", "failures": 15}}, ["x", "y"]),
            },
            {},
            0,
        ),
        (
            "pinned-only mode, two lists",
            {
                "held": document({"pin": {"source": "R92", "failures": 15}}, ["x"]),
                "memory": document({"pin": {"source": "R90", "failures": 12}}, ["x"]),
            },
            {},
            1,
        ),
        (
            "an arm with neither a pin nor a digest",
            {
                "held": document({"pin": {"source": "R92", "failures": 15}}, ["x"]),
                "memory": document({}, ["x"]),
            },
            {},
            1,
        ),
        (
            "a sample that disagrees with an asserted identity",
            {
                "held": document({"storeDigest": digest}, ["x"]),
                "memory": document({"restored": {"file": "/tmp/s.json", "digest": digest, "count": 1}}, ["y"]),
            },
            {"require_one_store": True},
            1,
        ),
        (
            "an empty store",
            {
                "held": document({"storeDigest": digest}, []),
                "memory": document({"restored": {"file": "/tmp/s.json", "digest": digest, "count": 0}}, []),
            },
            {},
            1,
        ),
    ]
    failures = 0
    for name, documents, options, expected in cases:
        with tempfile.TemporaryDirectory() as directory:
            root = pathlib.Path(directory)
            for arm, payload in documents.items():
                (root / arm).mkdir()
                (root / arm / "poc-l4.json").write_text(json.dumps(payload))
            code = check(root, "eval/pins/r92-retail.json", bool(options.get("require_one_store")))
        if code != expected:
            print(f"self-test: '{name}' returned {code}, expected {expected}", file=sys.stderr)
            failures += 1
        else:
            print(f"self-test: {name} -> {code}")
    return 1 if failures else 0


def main(argv: list[str]) -> int:
    if "--self-test" in argv:
        return self_test()
    args = [argument for argument in argv[1:] if not argument.startswith("--")]
    require_one_store = "--require-one-store" in argv
    if len(args) not in (1, 2):
        print(
            "usage: check-arm-store.py <arms-dir> [pin-name] [--require-one-store] [--self-test]",
            file=sys.stderr,
        )
        return 2
    arms = pathlib.Path(args[0])
    pin_name = args[1] if len(args) == 2 else "(unnamed)"
    return check(arms, pin_name, require_one_store)


if __name__ == "__main__":
    sys.exit(main(sys.argv))
