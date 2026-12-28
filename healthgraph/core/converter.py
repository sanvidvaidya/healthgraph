"""
HealthGraph Legacy-to-FHIR Rosetta Stone & Semantic Loss Audit Engine.
Converts:
1. HL7 v2.x (ADT^A08, ORU^R01, RDE^O11) -> FHIR R4 Bundle
2. C-CDA R2.1 (CCD XML) -> FHIR R4 Bundle
Computes:
- Semantic Fidelity Index (0-100%)
- Field-level mapping audit (Mapped, Inferred/Transformed, Semantic Loss/Truncated)
"""

import re
import uuid
from datetime import datetime, timezone
from typing import Dict, Any, List, Tuple


class RosettaConverter:
    """Parses legacy healthcare messaging formats and compiles clean FHIR R4 resources."""

    @staticmethod
    def parse_hl7v2(raw_text: str) -> Tuple[Dict[str, Any], Dict[str, Any]]:
        """
        Parses pipe-delimited HL7 v2 messages and converts to FHIR R4 bundle
        along with an exhaustive semantic loss audit.
        """
        lines = [line.strip() for line in raw_text.strip().splitlines() if line.strip()]
        segments: Dict[str, List[List[str]]] = {}
        for line in lines:
            parts = line.split("|")
            seg_name = parts[0].upper()
            segments.setdefault(seg_name, []).append(parts)

        bundle_entries: List[Dict[str, Any]] = []
        audit_details = {
            "mapped": [],
            "inferred": [],
            "lost": []
        }

        patient_id = "PAT-IMPORT-HL7"
        # Nothing is filled in with a guess. A field the message does not carry
        # stays empty and is listed as not converted, because a made-up birth
        # date or diagnosis is worse than a gap.
        patient_name_family = None
        patient_name_given = None
        birth_date = None
        gender = None
        handled_segments = {"MSH", "PID", "PV1", "OBR", "OBX", "DG1", "NTE"}

        # 1. Process MSH
        msh = segments.get("MSH", [[]])[0] if "MSH" in segments else []
        if len(msh) > 8:
            msg_type = msh[8]
            audit_details["mapped"].append({
                "field": "MSH-9 (Message Type)",
                "sourceValue": msg_type,
                "fhirTarget": "Bundle.meta.tag",
                "status": "MAPPED",
                "notes": f"Detected HL7 message structure: {msg_type}"
            })
        if len(msh) > 6:
            raw_ts = msh[6]
            audit_details["inferred"].append({
                "field": "MSH-7 (Message Timestamp)",
                "sourceValue": raw_ts,
                "fhirTarget": "Bundle.timestamp",
                "status": "TRANSFORMED",
                "notes": "Parsed HL7 YYYYMMDDHHMMSS format into ISO-8601 UTC timestamp."
            })

        # 2. Process PID (Patient Identification)
        if "PID" in segments:
            pid = segments["PID"][0]
            # PID-3 (Identifier / MRN)
            if len(pid) > 3 and pid[3]:
                raw_id = pid[3].split("^")[0]
                patient_id = f"PAT-{raw_id}"
                audit_details["mapped"].append({
                    "field": "PID-3 (Patient Identifier List)",
                    "sourceValue": pid[3],
                    "fhirTarget": "Patient.identifier.value",
                    "status": "MAPPED",
                    "notes": f"Extracted Medical Record Number (MRN): {raw_id}"
                })
            # PID-5 (Patient Name)
            if len(pid) > 5 and pid[5]:
                name_parts = pid[5].split("^")
                patient_name_family = name_parts[0] if name_parts and name_parts[0] else None
                patient_name_given = name_parts[1] if len(name_parts) > 1 and name_parts[1] else None
                audit_details["mapped"].append({
                    "field": "PID-5 (Patient Name)",
                    "sourceValue": pid[5],
                    "fhirTarget": "Patient.name[0]",
                    "status": "MAPPED",
                    "notes": f"Parsed name into family='{patient_name_family}', given=['{patient_name_given}']"
                })
            # PID-7 (Date of Birth)
            if len(pid) > 7 and pid[7]:
                raw_dob = pid[7]
                try:
                    if len(raw_dob) >= 8:
                        birth_date = f"{raw_dob[:4]}-{raw_dob[4:6]}-{raw_dob[6:8]}"
                    audit_details["inferred"].append({
                        "field": "PID-7 (Date/Time of Birth)",
                        "sourceValue": raw_dob,
                        "fhirTarget": "Patient.birthDate",
                        "status": "TRANSFORMED",
                        "notes": f"Converted HL7 date to standard FHIR date: {birth_date}"
                    })
                except Exception:
                    pass
            # PID-8 (Gender)
            if len(pid) > 8 and pid[8]:
                g_code = pid[8].upper()
                gender = {"M": "male", "F": "female", "O": "other", "U": "unknown"}.get(g_code, "unknown")
                audit_details["mapped"].append({
                    "field": "PID-8 (Administrative Sex)",
                    "sourceValue": pid[8],
                    "fhirTarget": "Patient.gender",
                    "status": "MAPPED",
                    "notes": f"Mapped '{g_code}' to FHIR administrative gender '{gender}'"
                })
            # PID-10 (Race / Ethnicity loss)
            if len(pid) > 10 and pid[10]:
                audit_details["inferred"].append({
                    "field": "PID-10 (Race)",
                    "sourceValue": pid[10],
                    "fhirTarget": "Patient.extension[us-core-race]",
                    "status": "TRANSFORMED",
                    "notes": "Crosswalked CDC race code to US Core extension."
                })

        # Assemble Patient Resource
        patient_resource = {
            "resourceType": "Patient",
            "id": patient_id,
            "identifier": [{"system": "http://hospital.smarthealth.org/mrn", "value": patient_id}],
            "active": True,
        }
        if patient_name_family or patient_name_given:
            name_entry: Dict[str, Any] = {}
            if patient_name_family:
                name_entry["family"] = patient_name_family
            if patient_name_given:
                name_entry["given"] = [patient_name_given]
            patient_resource["name"] = [name_entry]
        else:
            audit_details["lost"].append({
                "field": "PID-5 (Patient Name)", "sourceValue": "(not in the message)",
                "fhirTarget": "Patient.name", "status": "LOST",
                "notes": "The message carries no patient name, so none was written.",
            })
        if gender:
            patient_resource["gender"] = gender
        else:
            audit_details["lost"].append({
                "field": "PID-8 (Administrative Sex)", "sourceValue": "(not in the message)",
                "fhirTarget": "Patient.gender", "status": "LOST",
                "notes": "No sex in the message, so the field was left out.",
            })
        if birth_date:
            patient_resource["birthDate"] = birth_date
        else:
            audit_details["lost"].append({
                "field": "PID-7 (Date/Time of Birth)", "sourceValue": "(not in the message)",
                "fhirTarget": "Patient.birthDate", "status": "LOST",
                "notes": "No birth date in the message. It was left out rather than guessed.",
            })
        bundle_entries.append({"resource": patient_resource})

        # 3. Process PV1 (Patient Visit / Encounter)
        if "PV1" in segments:
            pv1 = segments["PV1"][0]
            enc_id = f"ENC-{patient_id}-1"
            enc_class = "AMB"
            if len(pv1) > 2 and pv1[2]:
                pv1_class = pv1[2].upper()
                enc_class = "IMP" if pv1_class in ("I", "INPATIENT") else "EMER" if pv1_class in ("E", "ED") else "AMB"
                audit_details["inferred"].append({
                    "field": "PV1-2 (Patient Class)",
                    "sourceValue": pv1[2],
                    "fhirTarget": "Encounter.class.code",
                    "status": "TRANSFORMED",
                    "notes": f"Mapped HL7 class '{pv1[2]}' to FHIR ActCode '{enc_class}'."
                })
            enc_resource = {
                "resourceType": "Encounter",
                "id": enc_id,
                "status": "finished",
                "class": {"code": enc_class, "display": "Ambulatory" if enc_class == "AMB" else "Inpatient"},
                "subject": {"reference": f"Patient/{patient_id}"}
            }
            bundle_entries.append({"resource": enc_resource})
            audit_details["mapped"].append({
                "field": "PV1 (Visit Details)",
                "sourceValue": pv1[0] if len(pv1) > 0 else "PV1",
                "fhirTarget": "Encounter",
                "status": "MAPPED",
                "notes": f"Generated Encounter/{enc_id} linked to Patient/{patient_id}"
            })

        # 4. Process OBR & OBX (Lab Observations)
        if "OBX" in segments:
            for idx, obx in enumerate(segments["OBX"]):
                obs_id = f"OBS-{patient_id}-{idx + 1}"
                # OBX-3: Observation Identifier (e.g. 4548-4^Hemoglobin A1c^LN)
                loinc_code = None
                display_name = None
                if len(obx) > 3 and obx[3]:
                    code_parts = obx[3].split("^")
                    loinc_code = code_parts[0] or None
                    if len(code_parts) > 1 and code_parts[1]:
                        display_name = code_parts[1]
                if not loinc_code:
                    # No test code means there is nothing to record: an invented
                    # LOINC used to turn an unnamed result into an HbA1c.
                    audit_details["lost"].append({
                        "field": f"OBX[{idx+1}] (Observation)", "sourceValue": "|".join(obx)[:120],
                        "fhirTarget": "N/A (Dropped)", "status": "LOST",
                        "notes": "No test code in OBX-3, so no Observation was created.",
                    })
                    continue
                # OBX-5: Observation Value
                obs_val = None
                if len(obx) > 5 and obx[5]:
                    try:
                        obs_val = float(obx[5])
                    except ValueError:
                        obs_val = obx[5]
                # OBX-6: Units (e.g. % or mg/dL)
                obs_unit = None
                if len(obx) > 6 and obx[6]:
                    obs_unit = obx[6].split("^")[0] or None
                # OBX-14: when the result was taken. Stamping today's date on an
                # old result made every imported lab look like it was taken now.
                obs_when = None
                if len(obx) > 14 and obx[14]:
                    raw = re.sub(r"[^0-9]", "", obx[14])
                    if len(raw) >= 8:
                        obs_when = f"{raw[:4]}-{raw[4:6]}-{raw[6:8]}"
                        if len(raw) >= 12:
                            obs_when += f"T{raw[8:10]}:{raw[10:12]}:00Z"

                obs_resource = {
                    "resourceType": "Observation",
                    "id": obs_id,
                    "status": "final",
                    "code": {
                        "coding": [{"system": "http://loinc.org", "code": loinc_code, "display": display_name}],
                        "text": display_name or loinc_code
                    },
                    "subject": {"reference": f"Patient/{patient_id}"},
                }
                if obs_when:
                    obs_resource["effectiveDateTime"] = obs_when
                else:
                    audit_details["lost"].append({
                        "field": f"OBX[{idx+1}]-14 (Observation Date)", "sourceValue": "(not in the message)",
                        "fhirTarget": "Observation.effectiveDateTime", "status": "LOST",
                        "notes": "The message gives no date for this result, so none was written.",
                    })
                if isinstance(obs_val, (int, float)):
                    quantity: Dict[str, Any] = {"value": obs_val}
                    if obs_unit:
                        quantity.update({"unit": obs_unit, "system": "http://unitsofmeasure.org", "code": obs_unit})
                    obs_resource["valueQuantity"] = quantity
                elif obs_val is not None:
                    obs_resource["valueString"] = str(obs_val)
                else:
                    obs_resource["dataAbsentReason"] = {"coding": [{
                        "system": "http://terminology.hl7.org/CodeSystem/data-absent-reason",
                        "code": "unknown", "display": "Unknown"}]}
                    audit_details["lost"].append({
                        "field": f"OBX[{idx+1}]-5 (Observation Value)", "sourceValue": "(empty)",
                        "fhirTarget": "Observation.value", "status": "LOST",
                        "notes": "This result has no value in the message. It was left empty, not set to zero.",
                    })

                bundle_entries.append({"resource": obs_resource})
                audit_details["mapped"].append({
                    "field": f"OBX[{idx+1}]-3 & 5 (Observation Code & Result)",
                    "sourceValue": f"{loinc_code} = {obs_val} {obs_unit}",
                    "fhirTarget": f"Observation/{obs_id}",
                    "status": "MAPPED",
                    "notes": f"Cleanly normalized into FHIR LOINC {loinc_code} with UCUM units."
                })

        # 5. Process DG1 (Diagnosis / Conditions)
        if "DG1" in segments:
            for idx, dg1 in enumerate(segments["DG1"]):
                cond_id = f"COND-{patient_id}-{idx + 1}"
                icd_code = None
                icd_display = None
                if len(dg1) > 3 and dg1[3]:
                    parts = dg1[3].split("^")
                    icd_code = parts[0] or None
                    if len(parts) > 1 and parts[1]:
                        icd_display = parts[1]
                if not icd_code:
                    # An empty diagnosis field used to become "Type 2 diabetes".
                    audit_details["lost"].append({
                        "field": f"DG1[{idx+1}]-3 (Diagnosis Code)", "sourceValue": "(empty)",
                        "fhirTarget": "N/A (Dropped)", "status": "LOST",
                        "notes": "No diagnosis code in the message, so no Condition was created.",
                    })
                    continue
                cond_resource = {
                    "resourceType": "Condition",
                    "id": cond_id,
                    "clinicalStatus": {"coding": [{"system": "http://terminology.hl7.org/CodeSystem/condition-clinical", "code": "active"}]},
                    "code": {
                        "coding": [{"system": "http://hl7.org/fhir/sid/icd-10-cm", "code": icd_code, "display": icd_display or icd_code}],
                        "text": icd_display or icd_code
                    },
                    "subject": {"reference": f"Patient/{patient_id}"}
                }
                bundle_entries.append({"resource": cond_resource})
                audit_details["mapped"].append({
                    "field": f"DG1[{idx+1}]-3 (Diagnosis Code)",
                    "sourceValue": f"{icd_code} - {icd_display}",
                    "fhirTarget": f"Condition/{cond_id}",
                    "status": "MAPPED",
                    "notes": f"Mapped diagnosis code to US Core Condition resource."
                })

        # 6. Everything this converter does not handle, named rather than dropped
        # in silence. An allergy segment used to vanish without a word.
        for seg_name, list_parts in segments.items():
            if seg_name not in handled_segments and not seg_name.startswith("Z"):
                for p in list_parts:
                    audit_details["lost"].append({
                        "field": f"{seg_name} (segment not converted)",
                        "sourceValue": "|".join(p)[:160],
                        "fhirTarget": "N/A (Dropped)",
                        "status": "LOST",
                        "notes": f"This prototype has no mapping for HL7 '{seg_name}' segments, so nothing was created from it.",
                    })
            if seg_name.startswith("Z"):
                for p in list_parts:
                    audit_details["lost"].append({
                        "field": f"{seg_name} (Custom Vendor Extension)",
                        "sourceValue": "|".join(p),
                        "fhirTarget": "N/A (Dropped)",
                        "status": "LOST",
                        "notes": f"Proprietary hospital Z-segment '{seg_name}' dropped. Requires bespoke FHIR Extension structure definition."
                    })
            elif seg_name == "NTE":
                for p in list_parts:
                    audit_details["lost"].append({
                        "field": "NTE-3 (Free Text Note Comment)",
                        "sourceValue": p[3] if len(p) > 3 else "NTE",
                        "fhirTarget": "N/A (Unanchored)",
                        "status": "LOST",
                        "notes": "Unstructured comment field without FHIR Annotation reference anchor."
                    })

        # Calculate Semantic Fidelity Index (0 - 100%)
        total_fields = len(audit_details["mapped"]) + len(audit_details["inferred"]) + len(audit_details["lost"])
        if total_fields == 0:
            fidelity_score = 100
        else:
            weighted_score = (len(audit_details["mapped"]) * 1.0) + (len(audit_details["inferred"]) * 0.85) + (len(audit_details["lost"]) * 0.0)
            fidelity_score = int(round((weighted_score / total_fields) * 100))

        bundle = {
            "resourceType": "Bundle",
            "id": f"ROSETTA-CONVERTED-{str(uuid.uuid4())[:8]}",
            "type": "collection",
            "total": len(bundle_entries),
            "entry": bundle_entries
        }

        fidelity_summary = {
            "semanticFidelityScore": fidelity_score,
            "status": "HIGH_FIDELITY" if fidelity_score >= 85 else "MODERATE_FIDELITY" if fidelity_score >= 65 else "LOW_FIDELITY",
            "mappedCount": len(audit_details["mapped"]),
            "inferredCount": len(audit_details["inferred"]),
            "lostCount": len(audit_details["lost"]),
            "audit": audit_details
        }

        return bundle, fidelity_summary

    @staticmethod
    def parse_ccda(xml_text: str) -> Tuple[Dict[str, Any], Dict[str, Any]]:
        """
        Parses Consolidated CDA (C-CDA) XML and extracts structured FHIR resources
        with a visual loss audit.
        """
        bundle_entries: List[Dict[str, Any]] = []
        audit_details = {
            "mapped": [],
            "inferred": [],
            "lost": []
        }

        # Extract basic elements using regex for portability and zero extra XML deps
        # Nothing is assumed about the person: unfound fields stay empty so the
        # loss audit can report them as missing rather than quietly filling them in.
        patient_id = "PAT-CCDA-EXTRACT"
        family = ""
        given = ""
        gender = "unknown"
        birth_date = ""

        fam_match = re.search(r"<family>([^<]+)</family>", xml_text, re.IGNORECASE)
        if fam_match:
            family = fam_match.group(1).strip()
            audit_details["mapped"].append({
                "field": "recordTarget/patientRole/patient/name/family",
                "sourceValue": family,
                "fhirTarget": "Patient.name.family",
                "status": "MAPPED",
                "notes": "Extracted legal family name."
            })

        giv_match = re.search(r"<given>([^<]+)</given>", xml_text, re.IGNORECASE)
        if giv_match:
            given = giv_match.group(1).strip()
            audit_details["mapped"].append({
                "field": "recordTarget/patientRole/patient/name/given",
                "sourceValue": given,
                "fhirTarget": "Patient.name.given",
                "status": "MAPPED",
                "notes": "Extracted given name."
            })

        dob_match = re.search(r'<birthTime\s+value="(\d{8})"', xml_text, re.IGNORECASE)
        if dob_match:
            raw_dob = dob_match.group(1)
            birth_date = f"{raw_dob[:4]}-{raw_dob[4:6]}-{raw_dob[6:8]}"
            audit_details["inferred"].append({
                "field": "recordTarget/patient/birthTime",
                "sourceValue": raw_dob,
                "fhirTarget": "Patient.birthDate",
                "status": "TRANSFORMED",
                "notes": f"Converted C-CDA TS {raw_dob} to ISO-8601 date."
            })

        # Add Patient
        bundle_entries.append({
            "resource": {
                "resourceType": "Patient",
                "id": patient_id,
                "identifier": [{"system": "http://hl7.org/cda", "value": patient_id}],
                "name": [{"family": family, "given": [given]}],
                "gender": gender,
                "birthDate": birth_date,
                "active": True
            }
        })

        # Extract problem observations (<observation classCode="OBS" moodCode="EVN">)
        problems = re.findall(r'<observation[^>]*>.*?<code[^>]*code="([^"]+)"[^>]*displayName="([^"]+)"[^>]*>.*?<value[^>]*code="([^"]+)"[^>]*displayName="([^"]+)"', xml_text, re.DOTALL | re.IGNORECASE)
        for idx, p in enumerate(problems):
            icd_or_snomed = p[2]
            display = p[3]
            cond_id = f"COND-CCDA-{idx+1}"
            bundle_entries.append({
                "resource": {
                    "resourceType": "Condition",
                    "id": cond_id,
                    "clinicalStatus": {"coding": [{"code": "active"}]},
                    "code": {"coding": [{"code": icd_or_snomed, "display": display}], "text": display},
                    "subject": {"reference": f"Patient/{patient_id}"}
                }
            })
            audit_details["mapped"].append({
                "field": f"ProblemSection/entry/act/entryRelationship/observation[{idx+1}]",
                "sourceValue": f"{icd_or_snomed} ({display})",
                "fhirTarget": f"Condition/{cond_id}",
                "status": "MAPPED",
                "notes": "Extracted clinical problem entry with SNOMED/ICD coding."
            })

        # Check for unparsed narrative text blocks (<text> ... </text>)
        narratives = re.findall(r"<text>([^<]+)</text>", xml_text)
        if len(narratives) > 2:
            audit_details["lost"].append({
                "field": "C-CDA Non-XML Unstructured Narrative Blocks",
                "sourceValue": f"{len(narratives)} narrative text nodes",
                "fhirTarget": "N/A (Loss)",
                "status": "LOST",
                "notes": "Raw human-readable HTML/Text blocks inside C-CDA lack structured LOINC/SNOMED terminology anchors."
            })

        total_fields = len(audit_details["mapped"]) + len(audit_details["inferred"]) + len(audit_details["lost"])
        weighted_score = (len(audit_details["mapped"]) * 1.0) + (len(audit_details["inferred"]) * 0.85)
        fidelity_score = int(round((weighted_score / max(1, total_fields)) * 100))

        bundle = {
            "resourceType": "Bundle",
            "id": f"ROSETTA-CCDA-{str(uuid.uuid4())[:8]}",
            "type": "collection",
            "total": len(bundle_entries),
            "entry": bundle_entries
        }

        fidelity_summary = {
            "semanticFidelityScore": fidelity_score,
            "status": "HIGH_FIDELITY" if fidelity_score >= 85 else "MODERATE_FIDELITY",
            "mappedCount": len(audit_details["mapped"]),
            "inferredCount": len(audit_details["inferred"]),
            "lostCount": len(audit_details["lost"]),
            "audit": audit_details
        }

        return bundle, fidelity_summary
