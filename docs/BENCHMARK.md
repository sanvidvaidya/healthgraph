# Measuring the engine on a population

Five hand-written patients can show a rule firing. They cannot say which rules
fire often, which never fire at all, how often an order cannot be judged
because the evidence is missing, or how long a thousand patients take. This
document is how HealthGraph answers those questions about itself.

Run it yourself:

```
python scripts/run_benchmark.py --size 1000 --seed 20261227
```

or press **Run the benchmark** on the Benchmark screen of the site, which does
the same work in your browser. The latest machine-readable result is in
[benchmark-latest.json](benchmark-latest.json).

## How it works

1. `healthgraph/core/cohort.py` generates a FHIR R4 bundle of synthetic
   patients from a single seeded random stream. The same seed always produces
   the same bundle, so every number below can be reproduced exactly.
2. `healthgraph/core/benchmark.py` runs every rule in the engine over every
   patient: the clinical decision support rules, a pre-order genetic check for
   each of the five catalogue drugs, prior-authorisation readiness, the quality
   measures, and trial screening.
3. It counts what happened and reports it, including the rules that never
   fired.

The generated cohort lives in its own repository and is thrown away afterwards,
so running a benchmark never disturbs the records loaded on the site.

## The cohort

Patients are invented. The *shape* of the draws is chosen so the rules are
exercised across their whole range:

- Ages skew older, because the rules are mostly chronic-disease rules.
- Diabetes and heart-attack prevalence rise with age.
- Kidney function is drawn **by band** (under 30, 30–44, 45–59, 60–89, 90+)
  rather than from one bell curve. An earlier version used a plain normal draw
  and left the 30–44 band almost empty among patients on metformin, so the rule
  for that band never fired and the benchmark could say nothing about it.
- Phenotype frequencies are rounded mixed-population figures from CPIC's
  frequency tables. Star-allele frequencies vary a great deal between ancestry
  groups; these produce a realistic *mix*, not a model of any population.
- About 38% of patients have had any pharmacogenomic testing at all, because
  pre-emptive testing is still uncommon in routine care.
- A small share of records carry deliberate defects: a practitioner reference
  with no target, a diagnosis with no clinical status, a result with no value.

## Results: 1,000 patients, seed 20261227

| | |
|---|---|
| Patients | 1,000 |
| FHIR resources | 11,419 |
| Total time | ~1.8 s on a laptop, ~4.7 s in a browser tab |
| Per patient | ~1.8 ms for every rule and five order checks |
| Alerts raised | 515 (mean 0.52 per patient, max 3) |
| Patients with no alert at all | 610 |
| Order checks run | 5,000 |

### What happened to each order

| Outcome | Count | Share |
|---|---|---|
| Not assessed — the genetic result the rule needs is missing | 3,727 | 74.5% |
| Passed — checked against a real result and cleared | 1,054 | 21.1% |
| Warned — allowed, with a dose or monitoring change | 178 | 3.6% |
| Blocked — a genetic result rules the drug out | 41 | 0.8% |

**Three orders in four cannot be assessed.** That is the most useful number
here. Most patients have never had the genetic test the rule depends on, and
the engine says so rather than reporting them as safe. An earlier version of
the genetics screen showed "Safe for point-of-care administration" for every
one of these; the benchmark is what makes the scale of that failure visible.

### Rules that never fire

Every rule that can fire on patient data fired at least once on this cohort.
`CDS-PGX-UNAVAILABLE` stays silent by design: it only fires when the genetics
check itself throws, so silence means it ran.

This measurement found a real gap. `CDS-INTEGRITY-MISSING-PRAC` never fired on
250 patients, because it only read `MedicationRequest.requester`: a broken
author reference on a lab result, a diagnosis or a visit was invisible to it.
It now reads every place a practitioner is named, and fires 18 times on 250
patients. That bug was invisible on the five hand-written patients.

## What this does not show

- These are **counts on synthetic records, not a measure of clinical
  accuracy.** No record here carries a known right answer, so no
  false-positive or false-negative rate can be computed from it.
- The prevalences and phenotype frequencies are approximations chosen to
  exercise the rules, not epidemiology.
- A rule that never fires may be unreachable, or may simply have no matching
  patient in this cohort. The benchmark reports which, where it can tell.
- Nothing here validates the engine against real clinical records, and nothing
  here is cleared for clinical use.

## Benchmarking a different generator

The benchmark runs over whatever bundle it is given. To measure the engine
against [Synthea](https://github.com/synthetichealth/synthea) or any other FHIR
R4 source, import that bundle through `/api/bundle/import` (or the Import
button on the site) and the same counts are produced over those records.
