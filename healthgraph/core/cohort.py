"""
A seeded synthetic cohort, for measuring the engine at scale.

The five hand-written patients in ``healthgraph/data/synthetic_bundle.json`` are
written to show particular rules firing. They cannot say how the engine behaves
across a population: which rules fire often, which never fire at all, how often
an order cannot be assessed, or how long a thousand patients take to process.

This module builds that population. Every draw comes from one seeded
``random.Random``, so the same seed always produces the same bundle, byte for
byte, and a benchmark result can be reproduced by anyone with the seed.

The patients are invented. The *shape* of the draws is taken from published
population figures (the sources are named beside each one), so the mix of
phenotypes and kidney function is roughly realistic rather than arbitrary.
Nothing here is real patient data, and nothing here is a substitute for
validation against real records.

To use a different generator instead, such as Synthea, load its FHIR R4 bundle
through ``/api/bundle/import``: the benchmark runs over whatever bundle it is
given.
"""

from __future__ import annotations

import datetime
import random
from typing import Any, Dict, List

# Everything is measured against this date rather than today, so a cohort
# generated now and one generated next year give the same ages and windows.
REFERENCE_DATE = datetime.date(2026, 1, 15)

GIVEN_NAMES_F = [
    "Amara", "Beatrice", "Carmen", "Delphine", "Esi", "Farida", "Greta", "Hyun-ju",
    "Imani", "Juno", "Katarina", "Leila", "Mireille", "Nadia", "Oona", "Priya",
    "Quiana", "Rosalind", "Simone", "Tamsin", "Ulrike", "Valentina", "Wren", "Yara",
]
GIVEN_NAMES_M = [
    "Abel", "Bartholomew", "Casimir", "Dmitri", "Emeka", "Felix", "Gideon", "Hiroshi",
    "Idris", "Joaquin", "Kwame", "Lucian", "Mateo", "Nikolai", "Osman", "Pablo",
    "Rafael", "Sebastian", "Tobias", "Ulises", "Viktor", "Wendell", "Yusuf", "Zane",
]
FAMILY_NAMES = [
    "Abiodun", "Bellweather", "Castellanos", "Dagenhart", "Ekwueme", "Fairbanks",
    "Granholm", "Haverford", "Ingstad", "Jablonski", "Kowalczyk", "Lindqvist",
    "Mbeki", "Nakamura", "Okonkwo", "Pellegrino", "Quintanilla", "Rasmussen",
    "Sandoval", "Thorvaldsen", "Ueno", "Vasquez", "Whitmore", "Ximenes", "Yilmaz",
    "Zaragoza",
]

PRACTITIONERS = [
    ("PRAC-COHORT-01", "Dr. Amelia Fontaine, MD", "Internal Medicine"),
    ("PRAC-COHORT-02", "Dr. Benedict Oyelaran, MD", "Nephrology"),
    ("PRAC-COHORT-03", "Dr. Carlotta Reyes, MD", "Cardiology"),
    ("PRAC-COHORT-04", "Dr. Desmond Achebe, MD", "Endocrinology"),
    ("PRAC-COHORT-05", "Dr. Elspeth Nakagawa, MD", "Family Medicine"),
    ("PRAC-COHORT-06", "Dr. Fyodor Lindholm, MD", "Clinical Pharmacology"),
    ("PRAC-COHORT-07", "Dr. Gabriela Montoya, MD", "Oncology"),
    ("PRAC-COHORT-08", "Dr. Hassan Tufail, MD", "Emergency Medicine"),
]

# Phenotype frequencies. Star-allele frequencies vary a great deal between
# ancestry groups; these are rounded mixed-population figures from CPIC's own
# frequency tables, used to get a realistic *mix*, not to model any population.
PGX_DISTRIBUTIONS = {
    "CYP2C19": (
        "92841-6",
        [
            ("Ultrarapid Metabolizer", "*17/*17", 0.04),
            ("Normal Metabolizer", "*1/*1", 0.40),
            ("Intermediate Metabolizer", "*1/*2", 0.26),
            ("Poor Metabolizer", "*2/*2", 0.03),
            ("Normal Metabolizer", "*1/*17", 0.27),
        ],
    ),
    "CYP2D6": (
        "92842-4",
        [
            ("Ultrarapid Metabolizer", "*1/*1xN", 0.02),
            ("Normal Metabolizer", "*1/*1", 0.50),
            ("Intermediate Metabolizer", "*1/*4", 0.36),
            ("Poor Metabolizer", "*4/*4", 0.06),
            ("Normal Metabolizer", "*2/*2", 0.06),
        ],
    ),
    "SLCO1B1": (
        "92845-7",
        [
            ("Normal Function", "*1/*1", 0.63),
            ("Intermediate Function", "*1/*5", 0.30),
            ("Poor Function", "*5/*5", 0.07),
        ],
    ),
    "HLA-B*57:01": (
        "49683-6",
        [
            ("Negative", "Negative", 0.94),
            ("Positive", "Positive", 0.06),
        ],
    ),
    "DPYD": (
        "92847-3",
        [
            ("Normal Metabolizer", "*1/*1", 0.93),
            ("Intermediate Metabolizer", "*1/*2A", 0.06),
            ("Poor Metabolizer", "*2A/*2A", 0.01),
        ],
    ),
}

# How often a patient has had any pharmacogenomic testing at all. Pre-emptive
# PGx testing is still uncommon in routine care, so most patients have none:
# that is the point of the measurement, not an oversight.
P_ANY_PGX_TESTING = 0.38

# Deliberate data-quality defects, so the integrity checks have something to
# find. These are per *reference* or per *resource*, and a patient holds about
# ten of each, so the share of patients affected is roughly ten times higher.
# The counts reported with a cohort are patients affected, not defects.
P_DANGLING_PRACTITIONER = 0.004
P_CONDITION_NO_STATUS = 0.02
P_OBSERVATION_NO_VALUE = 0.003


def _weighted(rng: random.Random, options: List[tuple]) -> tuple:
    """Pick (phenotype, diplotype) from a list of (phenotype, diplotype, weight)."""
    total = sum(o[2] for o in options)
    roll = rng.random() * total
    running = 0.0
    for phenotype, diplotype, weight in options:
        running += weight
        if roll <= running:
            return phenotype, diplotype
    return options[-1][0], options[-1][1]


def _iso(date: datetime.date) -> str:
    return date.isoformat()


def _days_before(days: int) -> str:
    return _iso(REFERENCE_DATE - datetime.timedelta(days=days))


def _codeable(system: str, code: str, display: str, text: str = None) -> Dict[str, Any]:
    return {"coding": [{"system": system, "code": code, "display": display}], "text": text or display}


LOINC = "http://loinc.org"
ICD10 = "http://hl7.org/fhir/sid/icd-10-cm"
RXNORM = "http://www.nlm.nih.gov/research/umls/rxnorm"


class _PatientBuilder:
    """Builds one patient's resources from the shared random stream."""

    def __init__(self, rng: random.Random, index: int):
        self.rng = rng
        self.index = index
        self.pid = f"PAT-COHORT-{index:05d}"
        self.resources: List[Dict[str, Any]] = []
        self.flags: Dict[str, Any] = {}

    # -- small helpers ----------------------------------------------------
    def _practitioner_reference(self) -> Dict[str, Any]:
        if self.rng.random() < P_DANGLING_PRACTITIONER:
            # A reference whose target is not in the bundle: valid FHIR syntax,
            # unresolvable in practice. The integrity checks should catch it.
            self.flags["danglingPractitioner"] = True
            return {"reference": f"Practitioner/PRAC-MISSING-{self.rng.randint(1000, 9999)}"}
        prac = self.rng.choice(PRACTITIONERS)
        return {"reference": f"Practitioner/{prac[0]}", "display": prac[1]}

    def _observation(self, suffix: str, code: Dict[str, Any], value: float, unit: str,
                     day_offset: int, allow_missing: bool = True) -> Dict[str, Any]:
        obs = {
            "resourceType": "Observation",
            "id": f"OBS-{self.index:05d}-{suffix}",
            "status": "final",
            "category": [_codeable("http://terminology.hl7.org/CodeSystem/observation-category",
                                   "laboratory", "Laboratory")],
            "code": code,
            "subject": {"reference": f"Patient/{self.pid}"},
            "effectiveDateTime": _days_before(day_offset),
            "performer": [self._practitioner_reference()],
        }
        if allow_missing and self.rng.random() < P_OBSERVATION_NO_VALUE:
            # A result with no value at all: the engines must not treat this as
            # a number, and must not treat its absence as a normal reading.
            self.flags["observationWithoutValue"] = True
            obs["dataAbsentReason"] = _codeable(
                "http://terminology.hl7.org/CodeSystem/data-absent-reason", "error", "Error")
            return obs
        obs["valueQuantity"] = {"value": round(value, 1), "unit": unit,
                                "system": "http://unitsofmeasure.org", "code": unit}
        return obs

    def _condition(self, suffix: str, code: Dict[str, Any], onset_days: int) -> Dict[str, Any]:
        cond = {
            "resourceType": "Condition",
            "id": f"COND-{self.index:05d}-{suffix}",
            "code": code,
            "subject": {"reference": f"Patient/{self.pid}"},
            "onsetDateTime": _days_before(onset_days),
            "recordedDate": _days_before(onset_days),
            "recorder": self._practitioner_reference(),
        }
        if self.rng.random() < P_CONDITION_NO_STATUS:
            # No clinicalStatus: the record cannot say whether this is current.
            self.flags["conditionWithoutStatus"] = True
        else:
            cond["clinicalStatus"] = _codeable(
                "http://terminology.hl7.org/CodeSystem/condition-clinical", "active", "Active")
            cond["verificationStatus"] = _codeable(
                "http://terminology.hl7.org/CodeSystem/condition-ver-status", "confirmed", "Confirmed")
        return cond

    def _medication(self, suffix: str, rxnorm: str, display: str, dose: str,
                    authored_days: int) -> Dict[str, Any]:
        return {
            "resourceType": "MedicationRequest",
            "id": f"MED-{self.index:05d}-{suffix}",
            "status": "active",
            "intent": "order",
            "medicationCodeableConcept": _codeable(RXNORM, rxnorm, display, text=f"{display} {dose}"),
            "subject": {"reference": f"Patient/{self.pid}"},
            "authoredOn": _days_before(authored_days),
            "requester": self._practitioner_reference(),
            "dosageInstruction": [{"text": dose}],
        }

    # -- the patient ------------------------------------------------------
    def build(self) -> Dict[str, Any]:
        rng = self.rng
        gender = rng.choice(["female", "male"])
        given = rng.choice(GIVEN_NAMES_F if gender == "female" else GIVEN_NAMES_M)
        family = rng.choice(FAMILY_NAMES)
        # Skewed older: the rules being measured are mostly chronic-disease rules.
        age = int(min(94, max(19, rng.gauss(62, 16))))
        birth = datetime.date(REFERENCE_DATE.year - age, rng.randint(1, 12), rng.randint(1, 28))

        self.resources.append({
            "resourceType": "Patient",
            "id": self.pid,
            "active": True,
            "identifier": [{
                "use": "usual",
                "type": _codeable("http://terminology.hl7.org/CodeSystem/v2-0203", "MR", "Medical Record Number"),
                "system": "http://healthgraph.example.org/cohort-mrn",
                "value": f"MRN-C{self.index:06d}",
            }],
            "name": [{"use": "official", "family": family, "given": [given]}],
            "gender": gender,
            "birthDate": _iso(birth),
            "managingOrganization": {"reference": "Organization/ORG-COHORT-01",
                                     "display": "HealthGraph Synthetic Cohort Clinic"},
        })

        # --- chronic disease -------------------------------------------------
        # Prevalence rises with age; these are rough shapes, not epidemiology.
        p_diabetes = 0.08 + min(0.42, max(0.0, (age - 35) * 0.011))
        has_diabetes = rng.random() < p_diabetes
        diabetes_months = rng.randint(2, 300) if has_diabetes else 0

        if has_diabetes:
            self.resources.append(self._condition(
                "T2D", _codeable(ICD10, "E11.9", "Type 2 diabetes mellitus without complications"),
                int(diabetes_months * 30.44)))

        p_mi = 0.02 + min(0.16, max(0.0, (age - 45) * 0.004))
        has_mi = rng.random() < p_mi
        if has_mi:
            mi_days = rng.choice([rng.randint(5, 89), rng.randint(90, 2500)])
            self.resources.append(self._condition(
                "MI", _codeable(ICD10, "I21.09", "ST elevation myocardial infarction of other anterior wall"),
                mi_days))
            self.resources.append(self._observation(
                "TROP", _codeable(LOINC, "6598-7", "Troponin T, cardiac"),
                rng.uniform(0.9, 30.0), "ng/mL", mi_days))
            if rng.random() < 0.55:
                self.resources.append({
                    "resourceType": "Procedure",
                    "id": f"PROC-{self.index:05d}-CABG",
                    "status": "completed",
                    "code": _codeable("http://snomed.info/sct", "232717009",
                                      "Coronary artery bypass grafting"),
                    "subject": {"reference": f"Patient/{self.pid}"},
                    "performedDateTime": _days_before(max(1, mi_days - 2)),
                    "performer": [{"actor": self._practitioner_reference()}],
                })

        if rng.random() < 0.09:
            self.resources.append(self._condition(
                "ASTHMA", _codeable(ICD10, "J45.909", "Unspecified asthma, uncomplicated"),
                rng.randint(400, 9000)))

        # --- kidney function -------------------------------------------------
        # Drawn by band rather than from one bell curve. A plain normal draw
        # left the 30-44 band almost empty among patients on metformin, so the
        # rule for that band never fired and the benchmark could say nothing
        # about it. Stratifying guarantees every band is exercised; the shares
        # are weighted towards normal function, as a real clinic would be.
        band = rng.choices(
            [(8.0, 29.9), (30.0, 44.9), (45.0, 59.9), (60.0, 89.9), (90.0, 120.0)],
            weights=[0.07, 0.11, 0.16, 0.42, 0.24],
        )[0]
        egfr_now = rng.uniform(*band)
        self.flags["egfrBand"] = band[0]
        for n, offset in enumerate([520, 300, 120, 20]):
            drift = rng.uniform(-3, 9) * (len(["", "", "", ""]) - n)
            self.resources.append(self._observation(
                f"EGFR-{n + 1}",
                _codeable(LOINC, "33914-3", "Glomerular filtration rate/1.73 sq M.predicted"),
                min(125.0, egfr_now + drift), "mL/min/1.73m2", offset))
        if egfr_now < 60:
            stage = "N18.4" if egfr_now < 30 else ("N18.32" if egfr_now < 45 else "N18.31")
            self.resources.append(self._condition(
                "CKD", _codeable(ICD10, stage, "Chronic kidney disease"), rng.randint(200, 3000)))
        self.resources.append(self._observation(
            "ACR", _codeable(LOINC, "9318-7", "Albumin/Creatinine [Mass Ratio] in Urine"),
            rng.uniform(3, 900), "mg/g", rng.randint(10, 340)))

        # --- glycaemic control ----------------------------------------------
        if has_diabetes:
            a1c_now = min(14.0, max(5.3, rng.gauss(7.6, 1.5)))
            for n, offset in enumerate([540, 360, 180, 25]):
                self.resources.append(self._observation(
                    f"A1C-{n + 1}", _codeable(LOINC, "4548-4", "Hemoglobin A1c/Hemoglobin.total in Blood"),
                    min(15.0, a1c_now + rng.uniform(-0.3, 1.8) * (3 - n)), "%", offset))
            if rng.random() < 0.82:
                self.resources.append(self._medication(
                    "METFORMIN", "860975", "Metformin hydrochloride extended release",
                    rng.choice(["500 mg PO BID", "850 mg PO BID", "1000 mg PO BID"]),
                    rng.randint(30, 900)))

        if has_mi or rng.random() < 0.26:
            self.resources.append(self._medication(
                "STATIN", "617312", "Atorvastatin calcium",
                rng.choice(["20 mg PO daily", "40 mg PO daily", "80 mg PO daily"]),
                rng.randint(20, 800)))
        if has_mi and rng.random() < 0.72:
            self.resources.append(self._medication(
                "CLOPIDOGREL", "32968", "Clopidogrel bisulfate", "75 mg PO daily",
                rng.randint(10, 700)))

        # --- an encounter to hang it on --------------------------------------
        self.resources.append({
            "resourceType": "Encounter",
            "id": f"ENC-{self.index:05d}-01",
            "status": "finished",
            "class": {"system": "http://terminology.hl7.org/CodeSystem/v3-ActCode",
                      "code": "AMB", "display": "ambulatory"},
            "subject": {"reference": f"Patient/{self.pid}"},
            "period": {"start": _days_before(25), "end": _days_before(25)},
            "participant": [{"individual": self._practitioner_reference()}],
        })

        # --- pharmacogenomics -------------------------------------------------
        genes_tested: List[str] = []
        if rng.random() < P_ANY_PGX_TESTING:
            # A real panel covers several genes at once, so test in a block
            # rather than gene by gene.
            panel = list(PGX_DISTRIBUTIONS)
            rng.shuffle(panel)
            genes_tested = panel[:rng.choice([1, 2, 4, 5, 5])]
            for gene in genes_tested:
                loinc, options = PGX_DISTRIBUTIONS[gene]
                phenotype, diplotype = _weighted(rng, options)
                self.resources.append({
                    "resourceType": "Observation",
                    "id": f"OBS-{self.index:05d}-PGX-{gene.replace('*', '').replace(':', '')}",
                    "status": "final",
                    "category": [_codeable("http://terminology.hl7.org/CodeSystem/observation-category",
                                           "laboratory", "Laboratory")],
                    "code": _codeable(LOINC, loinc, f"{gene} gene targeted mutation analysis", text=gene),
                    "subject": {"reference": f"Patient/{self.pid}"},
                    "effectiveDateTime": _days_before(rng.randint(40, 1400)),
                    "valueString": phenotype,
                    "interpretation": [{"text": diplotype}],
                    "performer": [self._practitioner_reference()],
                })
        self.flags["genesTested"] = genes_tested
        return {"resources": self.resources, "flags": self.flags}


def generate_cohort(size: int = 250, seed: int = 20261227) -> Dict[str, Any]:
    """Build a FHIR R4 Bundle of ``size`` synthetic patients from one seed."""
    if size < 1:
        raise ValueError("size must be at least 1")
    rng = random.Random(seed)
    entries: List[Dict[str, Any]] = []

    entries.append({"resource": {
        "resourceType": "Organization",
        "id": "ORG-COHORT-01",
        "active": True,
        "name": "HealthGraph Synthetic Cohort Clinic",
    }})
    for prac_id, name, specialty in PRACTITIONERS:
        family, _, given = name.replace("Dr. ", "").partition(" ")
        entries.append({"resource": {
            "resourceType": "Practitioner",
            "id": prac_id,
            "active": True,
            "name": [{"use": "official", "text": name, "family": family, "given": [given or specialty]}],
        }})

    defects = {"danglingPractitioner": 0, "conditionWithoutStatus": 0, "observationWithoutValue": 0}
    tested = 0
    for index in range(1, size + 1):
        built = _PatientBuilder(rng, index).build()
        for resource in built["resources"]:
            entries.append({"resource": resource})
        for key in defects:
            if built["flags"].get(key):
                defects[key] += 1
        if built["flags"].get("genesTested"):
            tested += 1

    return {
        "resourceType": "Bundle",
        "id": f"cohort-{size}-{seed}",
        "type": "collection",
        "timestamp": f"{_iso(REFERENCE_DATE)}T00:00:00Z",
        "meta": {"tag": [{"system": "http://healthgraph.example.org/tags", "code": "synthetic-cohort",
                          "display": "Generated by healthgraph.core.cohort"}]},
        "generator": {
            "module": "healthgraph.core.cohort",
            "seed": seed,
            "size": size,
            "referenceDate": _iso(REFERENCE_DATE),
            "patientsWithGenomicResults": tested,
            "patientsWithInjectedDefects": defects,
        },
        "entry": entries,
    }
