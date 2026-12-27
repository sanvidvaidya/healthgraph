"""
Run the engine over a generated cohort and write the result.

    python scripts/run_benchmark.py --size 1000 --seed 20261227

The same size and seed always produce the same cohort and the same counts, so
a figure quoted anywhere can be checked by running this again.
"""

import argparse
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from healthgraph.core.benchmark import run_generated_benchmark  # noqa: E402

DEFAULT_OUT = os.path.join("docs", "benchmark-latest.json")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--size", type=int, default=250, help="patients to generate (default 250)")
    parser.add_argument("--seed", type=int, default=20261227, help="random seed (default 20261227)")
    parser.add_argument("--out", default=DEFAULT_OUT, help=f"where to write the JSON (default {DEFAULT_OUT})")
    parser.add_argument("--quiet", action="store_true", help="write the file without printing a summary")
    args = parser.parse_args()

    def progress(phase: str, done: int, total: int) -> None:
        if not args.quiet and total >= 200:
            print(f"  {phase}: {done}/{total}", end="\r", file=sys.stderr)

    result = run_generated_benchmark(size=args.size, seed=args.seed, progress=progress)

    out_dir = os.path.dirname(os.path.abspath(args.out))
    if out_dir:
        os.makedirs(out_dir, exist_ok=True)
    with open(args.out, "w", encoding="utf-8", newline="\n") as handle:
        json.dump(result, handle, indent=2)
        handle.write("\n")

    if args.quiet:
        return 0

    cds = result["cds"]
    orders = result["orderChecks"]
    print(f"\nCohort: {result['patients']} patients, {result['resources']} resources, seed {args.seed}")
    print(f"Engine: {result['timing']['totalMs']} ms total, {result['timing']['msPerPatient']} ms per patient")
    print(f"Alerts: {cds['totalAlerts']} across {result['patients']} patients "
          f"(mean {cds['alertsPerPatient']['mean']}, max {cds['alertsPerPatient']['max']}); "
          f"{cds['patientsWithNoAlert']} patients had none")
    print(f"Orders: {orders['totalChecks']} checked -> " +
          ", ".join(f"{status} {count}" for status, count in sorted(orders["byStatus"].items())))
    silent = [entry["rule"] for entry in cds["rulesNeverFired"] if not entry["expected"]]
    print(f"Rules that never fired (unexpected): {', '.join(silent) if silent else 'none'}")
    print(f"Written to {args.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
