"""
HealthGraph Pharmacogenomic (PGx) Variant Interpreter & CPIC Precision Dosing Engine.

Evaluates patient genomic variant profiles (diplotypes, star alleles, metabolizer phenotypes)
against CPIC (Clinical Pharmacogenetics Implementation Consortium) Level A/B guidelines
and FDA Table of Pharmacogenomic Biomarkers in Drug Labeling.
"""

from dataclasses import dataclass, field
import datetime
import re
from typing import Any, Dict, List, Optional, Set, Tuple


@dataclass
class GenePhenotype:
    gene: str
    diplotype: str
    phenotype: str  # Ultrarapid, Normal, Intermediate, Poor, Positive, Negative
    activity_score: Optional[float] = None
    loinc_code: Optional[str] = None
    # False when the record holds a result for this gene that this engine cannot
    # interpret (missing value, cancelled test, wording it does not know). Such a
    # gene counts as untested: it must never clear a drug.
    interpretable: bool = True


@dataclass
class PGxAlert:
    id: str
    severity: str  # CRITICAL, WARNING, INFO
    cpic_level: str  # Level A, Level B
    gene: str
    drug_name: str
    rxnorm_code: Optional[str]
    phenotype: str
    diplotype: str
    clinical_risk: str
    recommendation: str
    alternative_medications: List[str]
    dosage_adjustment_percent: Optional[int]
    fda_black_box_warning: bool
    evidence_citations: List[Dict[str, str]]


# Brand names that mean the same drug. Without these a search for "Plavix"
# finds no rule and the order looks unchecked.
DRUG_BRAND_NAMES: Dict[str, List[str]] = {
    "clopidogrel": ["plavix"],
    "codeine": [],
    "tramadol": ["ultram", "conzip"],
    "tamoxifen": ["nolvadex", "soltamox"],
    "citalopram": ["celexa"],
    "escitalopram": ["lexapro", "cipralex"],
    "voriconazole": ["vfend"],
    "warfarin": ["coumadin", "jantoven"],
    "simvastatin": ["zocor"],
    "atorvastatin": ["lipitor"],
    "abacavir": ["ziagen", "trizivir", "epzicom", "kivexa"],
    "fluorouracil": ["5-fu", "5 fu", "adrucil", "fluorouracilo"],
    "capecitabine": ["xeloda"],
}

# Short forms and wordings that mean one of the phenotypes the catalogue knows.
PHENOTYPE_SYNONYMS: Dict[str, str] = {
    "pm": "poor metabolizer",
    "poor metaboliser": "poor metabolizer",
    "deficient": "poor metabolizer",
    "complete deficiency": "poor metabolizer",
    "im": "intermediate metabolizer",
    "intermediate metaboliser": "intermediate metabolizer",
    "partial deficiency": "intermediate metabolizer",
    "nm": "normal metabolizer",
    "em": "normal metabolizer",
    "extensive metabolizer": "normal metabolizer",
    "normal metaboliser": "normal metabolizer",
    "um": "ultrarapid metabolizer",
    "ultra-rapid metabolizer": "ultrarapid metabolizer",
    "ultra rapid metabolizer": "ultrarapid metabolizer",
    "rm": "rapid metabolizer",
    "decreased function": "intermediate function",
    "possible decreased function": "intermediate function",
    "low function": "poor function",
    "poor transporter function": "poor function",
    "pos": "positive",
    "neg": "negative",
    "detected": "positive",
    "not detected": "negative",
}

# Every phenotype this engine understands. A result outside this list is kept
# on the record but treated as untested, because the engine cannot say what it
# means. Only some of these have a CPIC action; the rest are genuine normal or
# negative results.
KNOWN_PHENOTYPES = {
    "normal metabolizer", "intermediate metabolizer", "poor metabolizer",
    "ultrarapid metabolizer", "rapid metabolizer",
    "poor metabolizer / high sensitivity",
    "normal function", "intermediate function", "poor function", "increased function",
    "positive", "negative",
}


def is_interpretable_phenotype(gene: str, phenotype: str) -> bool:
    """True when the engine recognises this result for this gene."""
    value = _normalise_phenotype(phenotype)
    if value in UNINTERPRETABLE_PHENOTYPES:
        return False
    if value in KNOWN_PHENOTYPES:
        return True
    actions = CPIC_RULES.get(gene, {}).get("phenotype_actions", {})
    return match_phenotype_key(actions, phenotype) is not None


# Words that state no usable result. They must never be read as a phenotype.
UNINTERPRETABLE_PHENOTYPES = {
    "", "indeterminate", "inconclusive", "unknown", "not determined", "no call",
    "not reported", "pending", "n/a", "na", "none", "failed", "invalid", "see note",
}

# Observation statuses that mean the result does not stand.
DISCARDED_OBSERVATION_STATUSES = {"cancelled", "entered-in-error"}


def _normalise_phenotype(text: Optional[str]) -> str:
    """Lower-case, collapse spaces, and expand a known short form."""
    cleaned = " ".join(str(text or "").split()).strip().lower().rstrip(".")
    return PHENOTYPE_SYNONYMS.get(cleaned, cleaned)


def _phrase_in(needle: str, haystack: str) -> bool:
    """True when ``needle`` appears in ``haystack`` as whole words."""
    if not needle:
        return False
    return re.search(rf"(?<![a-z0-9]){re.escape(needle)}(?![a-z0-9])", haystack) is not None


def match_phenotype_key(actions: Dict[str, Any], phenotype: str) -> Optional[str]:
    """The catalogue entry this phenotype means, or ``None`` when nothing fits.

    An empty or unrecognised phenotype matches nothing. The old code compared
    substrings in both directions, so an empty value matched the first rule in
    the catalogue and a missing result read as a clear one.
    """
    value = _normalise_phenotype(phenotype)
    if value in UNINTERPRETABLE_PHENOTYPES:
        return None
    for key in actions:
        normalised_key = _normalise_phenotype(key)
        if value == normalised_key:
            return key
    for key in actions:
        normalised_key = _normalise_phenotype(key)
        # "Likely Intermediate Metabolizer" means the Intermediate rule, and a
        # plain "Poor Metabolizer" means "Poor Metabolizer / High Sensitivity".
        if _phrase_in(normalised_key, value) or _phrase_in(value, normalised_key):
            return key
    return None


def _drug_matches(drug_key: str, drug_info: Dict[str, Any], text: str, displays: List[str], rx_codes: List[str]) -> bool:
    """True when this text or code names the drug, brand names included.

    Whole words only, so "nystatin" is not read as a statin.
    """
    names = [drug_key] + DRUG_BRAND_NAMES.get(drug_key, [])
    haystacks = [text] + list(displays)
    for name in names:
        for haystack in haystacks:
            if _phrase_in(name, (haystack or "").lower()):
                return True
    return bool(drug_info.get("rxnorm")) and drug_info["rxnorm"] in rx_codes


# -----------------------------------------------------------------------------
# CPIC Guideline Rules Catalog
# -----------------------------------------------------------------------------
CPIC_RULES = {
    "CYP2D6": {
        "drugs": {
            "codeine": {"rxnorm": "2670", "class": "Opioid Prodrug"},
            "tramadol": {"rxnorm": "10689", "class": "Opioid Prodrug"},
            # Tamoxifen is the mirror image of codeine: it needs CYP2D6 to work, so an
            # ultrarapid metabolizer is fine and a poor metabolizer is the one at risk.
            "tamoxifen": {
                "rxnorm": "10324",
                "class": "Selective Estrogen Receptor Modulator",
                "phenotype_overrides": {
                    "Ultrarapid Metabolizer": None,
                    "Poor Metabolizer": {
                        "severity": "CRITICAL",
                        "clinical_risk": "Little conversion of tamoxifen to endoxifen, the metabolite that blocks the oestrogen receptor. Higher risk of breast cancer recurrence.",
                        "recommendation": "Avoid tamoxifen where an aromatase inhibitor is suitable; otherwise discuss a higher dose with oncology.",
                        "alternatives": ["Anastrozole", "Letrozole", "Exemestane"],
                        "fda_black_box": False,
                    },
                },
            }
        },
        "phenotype_actions": {
            "Ultrarapid Metabolizer": {
                "severity": "CRITICAL",
                "cpic_level": "Level A",
                "clinical_risk": "Marked increase in bioactivation to active morphine metabolite. Substantially elevated risk of fatal respiratory depression and supratherapeutic opioid toxicity.",
                "recommendation": "Avoid codeine/tramadol. High risk of fatal opioid overdose even at standard doses. Prescribe non-CYP2D6 analgesics.",
                "alternatives": ["Morphine", "Hydromorphone", "Fentanyl", "Acetaminophen/NSAIDs"],
                "dose_adj": -100,
                "fda_black_box": True,
                "citations": [
                    {"source": "CPIC Guideline for Codeine/CYP2D6", "url": "https://cpicpgx.org/guidelines/guideline-for-codeine-and-cyp2d6/"},
                    {"source": "FDA Drug Safety Communication: Codeine in Ultra-rapid Metabolizers", "pmid": "22995968"}
                ]
            },
            "Poor Metabolizer": {
                "severity": "WARNING",
                "cpic_level": "Level A",
                "clinical_risk": "Greatly reduced bioactivation of codeine to morphine. Lack of therapeutic efficacy and persistent uncontrolled pain.",
                "recommendation": "Avoid codeine and tramadol due to lack of efficacy. Prescribe alternative analgesic not metabolized by CYP2D6.",
                "alternatives": ["Morphine", "Hydromorphone", "Oxycodone (with monitoring)", "NSAIDs"],
                "dose_adj": None,
                "fda_black_box": False,
                "citations": [
                    {"source": "CPIC Guideline for CYP2D6 and Codeine", "url": "https://cpicpgx.org/guidelines/guideline-for-codeine-and-cyp2d6/"}
                ]
            }
        }
    },
    "CYP2C19": {
        "drugs": {
            "clopidogrel": {"rxnorm": "32968", "class": "Antiplatelet P2Y12 Inhibitor Prodrug"},
            # The clopidogrel text below does not apply to these drugs, so each carries its own.
            "citalopram": {"rxnorm": "2556", "class": "SSRI", "phenotype_overrides": {
                "Intermediate Metabolizer": None,
                "Poor Metabolizer": {
                    "severity": "WARNING",
                    "clinical_risk": "Citalopram is cleared slowly, so blood levels run high. This raises the risk of QT prolongation.",
                    "recommendation": "Reduce the starting dose by half, or choose an antidepressant that does not depend on CYP2C19.",
                    "alternatives": ["Fluoxetine", "Venlafaxine", "Mirtazapine"],
                    "fda_black_box": False,
                },
            }},
            "escitalopram": {"rxnorm": "32937", "class": "SSRI", "phenotype_overrides": {
                "Intermediate Metabolizer": None,
                "Poor Metabolizer": {
                    "severity": "WARNING",
                    "clinical_risk": "Escitalopram is cleared slowly, so blood levels run high. This raises the risk of QT prolongation.",
                    "recommendation": "Reduce the starting dose by half, or choose an antidepressant that does not depend on CYP2C19.",
                    "alternatives": ["Fluoxetine", "Venlafaxine", "Mirtazapine"],
                    "fda_black_box": False,
                },
            }},
            "voriconazole": {"rxnorm": "121243", "class": "Antifungal", "phenotype_overrides": {
                "Intermediate Metabolizer": None,
                "Poor Metabolizer": {
                    "severity": "WARNING",
                    "clinical_risk": "Voriconazole builds up to high blood levels, which can cause liver injury, visual disturbance and hallucinations.",
                    "recommendation": "Choose an antifungal that does not depend on CYP2C19, or monitor voriconazole blood levels closely.",
                    "alternatives": ["Isavuconazole", "Liposomal amphotericin B", "Posaconazole"],
                    "fda_black_box": False,
                },
            }}
        },
        "phenotype_actions": {
            "Poor Metabolizer": {
                "severity": "CRITICAL",
                "cpic_level": "Level A",
                "clinical_risk": "Severely reduced formation of active thiol metabolite. High residual platelet reactivity with markedly elevated risk of acute stent thrombosis, recurrent MI, and ischemic stroke.",
                "recommendation": "Avoid clopidogrel. Prescribe alternative P2Y12 inhibitor that does not rely on CYP2C19 bioactivation.",
                "alternatives": ["Ticagrelor (90mg BID)", "Prasugrel (10mg daily if no prior TIA/stroke)"],
                "dose_adj": -100,
                "fda_black_box": True,
                "citations": [
                    {"source": "CPIC Guideline for Clopidogrel and CYP2C19", "url": "https://cpicpgx.org/guidelines/guideline-for-clopidogrel-and-cyp2c19/"},
                    {"source": "FDA Boxed Warning: Plavix Reduced Effectiveness in Poor Metabolizers", "pmid": "23698643"}
                ]
            },
            "Intermediate Metabolizer": {
                "severity": "WARNING",
                "cpic_level": "Level A",
                "clinical_risk": "Suboptimal conversion to active antiplatelet metabolite with increased ischemic event risk following percutaneous coronary intervention (PCI).",
                "recommendation": "Consider alternative antiplatelet agent (Ticagrelor or Prasugrel) especially in acute coronary syndrome (ACS).",
                "alternatives": ["Ticagrelor", "Prasugrel"],
                "dose_adj": None,
                "fda_black_box": True,
                "citations": [
                    {"source": "CPIC Clopidogrel Guideline", "url": "https://cpicpgx.org/guidelines/guideline-for-clopidogrel-and-cyp2c19/"}
                ]
            }
        }
    },
    "CYP2C9_VKORC1": {
        "drugs": {
            "warfarin": {"rxnorm": "11289", "class": "Vitamin K Antagonist"}
        },
        "phenotype_actions": {
            "Poor Metabolizer / High Sensitivity": {
                "severity": "CRITICAL",
                "cpic_level": "Level A",
                "clinical_risk": "Impaired S-warfarin clearance and increased vitamin K epoxide reductase sensitivity. Drastically increased risk of supra-therapeutic INR and fatal major hemorrhage.",
                "recommendation": "Reduce starting warfarin dose by 50% to 75% under strict INR monitoring, or switch to Direct Oral Anticoagulant (DOAC).",
                "alternatives": ["Apixaban (Eliquis)", "Rivaroxaban (Xarelto)", "Dabigatran (Pradaxa)"],
                "dose_adj": -60,
                "fda_black_box": True,
                "citations": [
                    {"source": "CPIC Guideline for Warfarin/CYP2C9/VKORC1", "url": "https://cpicpgx.org/guidelines/guideline-for-warfarin-and-cyp2c9-and-vkorc1/"}
                ]
            }
        }
    },
    "SLCO1B1": {
        "drugs": {
            "simvastatin": {"rxnorm": "36567", "class": "HMG-CoA Reductase Inhibitor"},
            # Atorvastatin depends on OATP1B1 less than simvastatin, so the advice differs.
            "atorvastatin": {"rxnorm": "83367", "class": "HMG-CoA Reductase Inhibitor", "phenotype_overrides": {
                "Poor Function": {
                    "severity": "WARNING",
                    "clinical_risk": "Atorvastatin levels run higher than normal, raising the risk of muscle pain and, rarely, rhabdomyolysis.",
                    "recommendation": "Keep atorvastatin at or below 20 mg, or switch to a statin that depends less on this transporter. Check creatine kinase if muscle symptoms appear.",
                    "alternatives": ["Rosuvastatin (low dose)", "Pravastatin", "Fluvastatin"],
                    "fda_black_box": False,
                },
                "Intermediate Function": {
                    "severity": "INFO",
                    "clinical_risk": "Atorvastatin levels run slightly higher than normal.",
                    "recommendation": "Standard atorvastatin doses are acceptable. Review if the patient reports muscle symptoms.",
                    "alternatives": [],
                    "fda_black_box": False,
                },
            }}
        },
        "phenotype_actions": {
            "Poor Function": {
                "severity": "CRITICAL",
                "cpic_level": "Level A",
                "clinical_risk": "Defective OATP1B1 hepatic influx transporter (*5 allele) leads to elevated systemic statin concentrations. Markedly increased risk of severe myopathy and rhabdomyolysis.",
                "recommendation": "Avoid high-dose simvastatin (40mg/80mg). Prescribe an alternative statin with lower OATP1B1 dependence or limit simvastatin dose to <=20mg.",
                "alternatives": ["Pravastatin", "Rosuvastatin", "Pitavastatin"],
                "dose_adj": -50,
                "fda_black_box": False,
                "citations": [
                    {"source": "CPIC Guideline for Statins and SLCO1B1", "url": "https://cpicpgx.org/guidelines/guideline-for-statins-and-slco1b1/"}
                ]
            },
            "Intermediate Function": {
                "severity": "WARNING",
                "cpic_level": "Level A",
                "clinical_risk": "Moderate elevation in systemic statin exposure; increased risk of statin-associated musculoskeletal symptoms.",
                "recommendation": "Avoid simvastatin 80mg dose; consider alternative statin or monitor creatine kinase (CK).",
                "alternatives": ["Rosuvastatin", "Atorvastatin (standard dose)", "Pravastatin"],
                "dose_adj": -25,
                "fda_black_box": False,
                "citations": [
                    {"source": "CPIC Guideline for Statins", "url": "https://cpicpgx.org/guidelines/guideline-for-statins-and-slco1b1/"}
                ]
            }
        }
    },
    "HLA-B*57:01": {
        "drugs": {
            "abacavir": {"rxnorm": "190521", "class": "Antiretroviral NRTI"}
        },
        "phenotype_actions": {
            "Positive": {
                "severity": "CRITICAL",
                "cpic_level": "Level A",
                "clinical_risk": "Direct presentation of abacavir within antigen-binding cleft of HLA-B*57:01 triggers severe multi-system hypersensitivity reaction, acute hypotension, and death upon rechallenge.",
                "recommendation": "Abacavir is strictly contraindicated. Rechallenge can cause fatal anaphylactoid shock.",
                "alternatives": ["Tenofovir disoproxil fumarate (TDF)", "Tenofovir alafenamide (TAF)", "Zidovudine"],
                "dose_adj": -100,
                "fda_black_box": True,
                "citations": [
                    {"source": "CPIC Guideline for Abacavir and HLA-B", "url": "https://cpicpgx.org/guidelines/guideline-for-abacavir-and-hla-b/"},
                    {"source": "FDA Black Box Warning for Ziagen (abacavir)", "pmid": "18307314"}
                ]
            }
        }
    },
    "DPYD": {
        "drugs": {
            "fluorouracil": {"rxnorm": "4492", "class": "Antimetabolite Fluoropyrimidine Chemotherapy"},
            "capecitabine": {"rxnorm": "72733", "class": "Oral Fluoropyrimidine Prodrug"}
        },
        "phenotype_actions": {
            "Poor Metabolizer": {
                "severity": "CRITICAL",
                "cpic_level": "Level A",
                "clinical_risk": "Complete or near-complete lack of DPD enzyme clearance leads to lethal systemic accumulation of 5-FU, causing profound myelosuppression, pancytopenia, and fatal neurotoxicity.",
                "recommendation": "Avoid 5-FU and capecitabine completely. Choose alternative non-fluoropyrimidine antineoplastic regimen.",
                "alternatives": ["Oxaliplatin-based alternative", "Irinotecan-based alternative"],
                "dose_adj": -100,
                "fda_black_box": True,
                "citations": [
                    {"source": "CPIC Guideline for Fluoropyrimidines and DPYD", "url": "https://cpicpgx.org/guidelines/guideline-for-fluoropyrimidines-and-dpyd/"}
                ]
            },
            "Intermediate Metabolizer": {
                "severity": "CRITICAL",
                "cpic_level": "Level A",
                "clinical_risk": "Significantly reduced DPD clearance; high risk of Grade 4 mucositis, neutropenia, and diarrhea.",
                "recommendation": "Reduce starting dose of 5-FU / capecitabine by 50% with therapeutic drug monitoring (TDM).",
                "alternatives": ["Dose-reduced 5-FU", "Dose-reduced Capecitabine"],
                "dose_adj": -50,
                "fda_black_box": True,
                "citations": [
                    {"source": "CPIC Guideline for Fluoropyrimidines and DPYD", "url": "https://cpicpgx.org/guidelines/guideline-for-fluoropyrimidines-and-dpyd/"}
                ]
            }
        }
    }
}


# Synthetic Genomic Profiles Catalog for Testing and Simulation
DEFAULT_PATIENT_GENOMIC_PROFILES: Dict[str, List[GenePhenotype]] = {
    # Eleanor Vance: Severe Plavix non-responder (*2/*2 Poor Metabolizer)
    "PAT-VANCE-01": [
        GenePhenotype(gene="CYP2C19", diplotype="*2/*2", phenotype="Poor Metabolizer", activity_score=0.0, loinc_code="92841-6"),
        GenePhenotype(gene="CYP2D6", diplotype="*1/*1", phenotype="Normal Metabolizer", activity_score=2.0, loinc_code="92842-4"),
        GenePhenotype(gene="SLCO1B1", diplotype="*1/*1", phenotype="Normal Function", activity_score=2.0, loinc_code="92845-7"),
        GenePhenotype(gene="HLA-B*57:01", diplotype="Negative", phenotype="Negative", activity_score=None, loinc_code="49683-6"),
    ],
    "pat-eleanor-vance": [
        GenePhenotype(gene="CYP2C19", diplotype="*2/*2", phenotype="Poor Metabolizer", activity_score=0.0, loinc_code="92841-6"),
        GenePhenotype(gene="CYP2D6", diplotype="*1/*1", phenotype="Normal Metabolizer", activity_score=2.0, loinc_code="92842-4"),
        GenePhenotype(gene="SLCO1B1", diplotype="*1/*1", phenotype="Normal Function", activity_score=2.0, loinc_code="92845-7"),
        GenePhenotype(gene="HLA-B*57:01", diplotype="Negative", phenotype="Negative", activity_score=None, loinc_code="49683-6"),
    ],
    # Marcus Thorne: CYP2D6 Ultrarapid Metabolizer & SLCO1B1 Poor Function & HLA-B*57:01 Positive
    "PAT-THORNE-02": [
        GenePhenotype(gene="SLCO1B1", diplotype="*5/*5", phenotype="Poor Function", activity_score=0.0, loinc_code="92845-7"),
        GenePhenotype(gene="CYP2D6", diplotype="*1/*1xN", phenotype="Ultrarapid Metabolizer", activity_score=3.0, loinc_code="92842-4"),
        GenePhenotype(gene="CYP2C19", diplotype="*1/*1", phenotype="Normal Metabolizer", activity_score=2.0, loinc_code="92841-6"),
        GenePhenotype(gene="HLA-B*57:01", diplotype="Positive", phenotype="Positive", activity_score=None, loinc_code="49683-6"),
    ],
    "pat-marcus-thorne": [
        GenePhenotype(gene="SLCO1B1", diplotype="*5/*5", phenotype="Poor Function", activity_score=0.0, loinc_code="92845-7"),
        GenePhenotype(gene="CYP2D6", diplotype="*1/*1xN", phenotype="Ultrarapid Metabolizer", activity_score=3.0, loinc_code="92842-4"),
        GenePhenotype(gene="CYP2C19", diplotype="*1/*1", phenotype="Normal Metabolizer", activity_score=2.0, loinc_code="92841-6"),
        GenePhenotype(gene="HLA-B*57:01", diplotype="Positive", phenotype="Positive", activity_score=None, loinc_code="49683-6"),
    ]
}


class PharmacogenomicsEngine:
    """Interprets genomic variants and evaluates CPIC pharmacotherapy rules."""

    # Genes this engine knows, by LOINC code and by the text of the test name.
    GENE_BY_LOINC = {
        "92842-4": "CYP2D6",
        "92841-6": "CYP2C19",
        "92840-8": "CYP2C9_VKORC1",
        "92845-7": "SLCO1B1",
        "49683-6": "HLA-B*57:01",
        "92847-3": "DPYD",
    }
    GENE_BY_NAME = [
        ("CYP2D6", "CYP2D6"), ("CYP2C19", "CYP2C19"), ("CYP2C9", "CYP2C9_VKORC1"),
        ("VKORC1", "CYP2C9_VKORC1"), ("SLCO1B1", "SLCO1B1"), ("HLA-B", "HLA-B*57:01"),
        ("DPYD", "DPYD"),
    ]

    def __init__(self, repository=None):
        self.repository = repository
        # Profiles set for this session, for example by the "try to break it"
        # editor. Kept apart from the built-in demo profiles so that an empty
        # one means "this patient's result was deleted", not "use the default".
        self.registered_profiles: Dict[str, List[GenePhenotype]] = {}

    def register_patient_profile(self, patient_id: str, phenotypes: List[GenePhenotype]):
        """Store or update genomic phenotypes for a patient."""
        self.registered_profiles[patient_id] = phenotypes

    @staticmethod
    def _gene_of(code_concept: Dict[str, Any]) -> Optional[str]:
        codes = [c.get("code", "") for c in code_concept.get("coding", [])]
        for code in codes:
            if code in PharmacogenomicsEngine.GENE_BY_LOINC:
                return PharmacogenomicsEngine.GENE_BY_LOINC[code]
        text = " ".join(
            [code_concept.get("text") or ""] + [c.get("display") or "" for c in code_concept.get("coding", [])]
        ).upper()
        for needle, gene in PharmacogenomicsEngine.GENE_BY_NAME:
            if needle in text:
                return gene
        return None

    @staticmethod
    def _phenotype_of(obs: Dict[str, Any]) -> str:
        """The result as written in the record, or "" when there is none.

        Reads a coded result as well as free text. It never invents a value:
        an unreadable result leaves the gene untested.
        """
        if obs.get("valueString"):
            return str(obs["valueString"])
        concept = obs.get("valueCodeableConcept") or {}
        if concept.get("text"):
            return str(concept["text"])
        for coding in concept.get("coding", []):
            if coding.get("display"):
                return str(coding["display"])
        return ""

    @staticmethod
    def _diplotype_of(obs: Dict[str, Any]) -> Optional[str]:
        for entry in obs.get("interpretation", []) or []:
            if (entry or {}).get("text"):
                return str(entry["text"])
            for coding in (entry or {}).get("coding", []):
                if coding.get("display"):
                    return str(coding["display"])
        for component in obs.get("component", []) or []:
            concept = (component or {}).get("valueCodeableConcept") or {}
            if concept.get("text"):
                return str(concept["text"])
        return None

    def extract_patient_pgx_profile(self, patient_id: str) -> List[GenePhenotype]:
        """This patient's genetic results: the record first, then this session's edits.

        A result the engine cannot read is kept and marked ``interpretable=False``
        so the screens can say the gene was tested but not understood, instead of
        the old behaviour of calling it a normal result.
        """
        if self.repository:
            observations = self.repository.list_resources(resource_type="Observation", patient_id=patient_id) or []
            extracted: List[GenePhenotype] = []
            for obs in observations:
                gene = self._gene_of(obs.get("code", {}) or {})
                if not gene:
                    continue
                if str(obs.get("status", "")).lower() in DISCARDED_OBSERVATION_STATUSES:
                    continue
                phenotype = self._phenotype_of(obs)
                diplotype = self._diplotype_of(obs)
                known = is_interpretable_phenotype(gene, phenotype)
                extracted.append(GenePhenotype(
                    gene=gene,
                    diplotype=diplotype or "Not recorded",
                    phenotype=phenotype or "No result recorded",
                    loinc_code=next((c.get("code") for c in obs.get("code", {}).get("coding", [])
                                     if c.get("code") in self.GENE_BY_LOINC), None),
                    interpretable=known,
                ))
            if extracted:
                return extracted

        if patient_id in self.registered_profiles:
            return self.registered_profiles[patient_id]

        # Built-in profiles for the two demo patients, used only when the record
        # holds no genetic result and nothing was set for this session.
        return list(DEFAULT_PATIENT_GENOMIC_PROFILES.get(patient_id, []))

    def evaluate_pgx_safety(
        self,
        patient_id: str,
        medications: Optional[List[Dict[str, Any]]] = None,
        profile_override: Optional[List[GenePhenotype]] = None
    ) -> List[PGxAlert]:
        """
        Evaluate CPIC Level A/B guidelines against current or proposed medications and patient genomics.
        """
        alerts: List[PGxAlert] = []
        profile = profile_override if profile_override is not None else self.extract_patient_pgx_profile(patient_id)
        if not profile:
            return alerts

        # Map gene to phenotype
        gene_map: Dict[str, GenePhenotype] = {gp.gene: gp for gp in profile}

        # Resolve medications list
        med_list = medications
        if med_list is None and self.repository:
            med_list = self.repository.list_resources(resource_type="MedicationRequest", patient_id=patient_id)
        if not med_list:
            med_list = []

        # Evaluate each medication against CPIC catalog
        for med in med_list:
            med_concept = med.get("medicationCodeableConcept", {})
            med_text = (med_concept.get("text") or "").lower()
            codings = med_concept.get("coding", [])
            rx_codes = [c.get("code", "") for c in codings]
            displays = [(c.get("display") or "").lower() for c in codings]

            # Cross-check against CPIC rules
            for gene_name, gene_def in CPIC_RULES.items():
                if gene_name not in gene_map:
                    continue
                patient_gene = gene_map[gene_name]

                for drug_key, drug_info in gene_def["drugs"].items():
                    if not _drug_matches(drug_key, drug_info, med_text, displays, rx_codes):
                        continue

                    # A result this engine cannot read is not a result: it raises
                    # no alert here, and pre_order_cds_check reports it as untested.
                    if not patient_gene.interpretable:
                        continue

                    actions = gene_def.get("phenotype_actions", {})
                    matched_key = match_phenotype_key(actions, patient_gene.phenotype)
                    matched_action = actions.get(matched_key) if matched_key else None

                    # The gene's text is written for its best-known drug. Where another drug
                    # of the same gene behaves differently, its own entry says so, and
                    # ``None`` means this phenotype is not a concern for that drug at all.
                    overrides = drug_info.get("phenotype_overrides", {})
                    if matched_action and matched_key in overrides:
                        override = overrides[matched_key]
                        if override is None:
                            continue
                        matched_action = {**matched_action, **override}

                    if matched_action:
                        alerts.append(
                            PGxAlert(
                                id=f"PGX-{gene_name}-{drug_key.upper()}",
                                severity=matched_action["severity"],
                                cpic_level=matched_action["cpic_level"],
                                gene=gene_name,
                                drug_name=drug_key.capitalize(),
                                rxnorm_code=drug_info["rxnorm"],
                                phenotype=patient_gene.phenotype,
                                diplotype=patient_gene.diplotype,
                                clinical_risk=matched_action["clinical_risk"],
                                recommendation=matched_action["recommendation"],
                                alternative_medications=matched_action["alternatives"],
                                dosage_adjustment_percent=matched_action["dose_adj"],
                                fda_black_box_warning=matched_action["fda_black_box"],
                                evidence_citations=matched_action["citations"],
                            )
                        )

        return alerts

    def genes_covering_drug(self, drug_name: str, rxnorm_code: Optional[str] = None) -> Set[str]:
        """Genes whose CPIC catalog holds a rule for this drug, however it was typed."""
        text = (drug_name or "").lower()
        codes = [rxnorm_code] if rxnorm_code else []
        genes: Set[str] = set()
        for gene_name, gene_def in CPIC_RULES.items():
            for drug_key, drug_info in gene_def["drugs"].items():
                if _drug_matches(drug_key, drug_info, text, [], codes):
                    genes.add(gene_name)
        return genes

    def pre_order_cds_check(
        self,
        patient_id: str,
        drug_name: str,
        rxnorm_code: Optional[str] = None
    ) -> Dict[str, Any]:
        """
        Simulate a point-of-care EHR CDS hook order-select event before a drug order is signed.
        """
        mock_med = {
            "medicationCodeableConcept": {
                "text": drug_name,
                "coding": [{"system": "http://www.nlm.nih.gov/research/umls/rxnorm", "code": rxnorm_code}] if rxnorm_code else []
            }
        }
        profile = self.extract_patient_pgx_profile(patient_id)
        alerts = self.evaluate_pgx_safety(patient_id=patient_id, medications=[mock_med])
        has_critical = any(a.severity == "CRITICAL" for a in alerts)
        genes_checked = sorted(self.genes_covering_drug(drug_name, rxnorm_code))
        # A gene only counts as held when its result can actually be read.
        genes_held = {gp.gene for gp in profile if gp.interpretable}
        unreadable = sorted({gp.gene for gp in profile if not gp.interpretable and gp.gene in genes_checked})
        missing_genes = [g for g in genes_checked if g not in genes_held]

        if alerts:
            status = "CONTRAINDICATED" if has_critical else "WARNING"
        elif not genes_checked:
            # No CPIC Level A/B gene-drug rule exists for this drug in the catalog.
            status = "NO_RULE"
        elif missing_genes:
            # A rule exists but the patient has no result for the gene it needs.
            status = "NOT_ASSESSED"
        else:
            status = "PASSED"

        return {
            "patient_id": patient_id,
            "drug_order": drug_name,
            "safety_status": status,
            # Only a genuine pass clears the order. "No rule in the catalogue"
            # is not a clearance: this prototype simply has nothing to say.
            "allow_order": status == "PASSED",
            "profile_found": bool(profile),
            "genes_checked": genes_checked,
            "genes_missing": missing_genes,
            "genes_unreadable": unreadable,
            "alert_count": len(alerts),
            "alerts": [
                {
                    "id": a.id,
                    "severity": a.severity,
                    "cpic_level": a.cpic_level,
                    "gene": a.gene,
                    "phenotype": a.phenotype,
                    "diplotype": a.diplotype,
                    "drug_name": a.drug_name,
                    "clinical_risk": a.clinical_risk,
                    "recommendation": a.recommendation,
                    "alternative_medications": a.alternative_medications,
                    "fda_black_box_warning": a.fda_black_box_warning,
                }
                for a in alerts
            ]
        }
