# HealthGraph

Hi, I am Sanvid and I built HealthGraph to solve a dangerous problem in healthcare: patient medical records are scattered across different clinics, and doctors cannot easily see when a new prescription will hurt a patient.

---

## The Simple Explanation: What This Is and How I Built It

Imagine you visit three different healthcare providers this year:
- Your family doctor prescribes blood pressure pills.
- An outpatient lab runs bloodwork and discovers your kidneys are functioning at only 30% capacity.
- A cardiology clinic prescribes clopidogrel, a blood thinner, without seeing the genetic test that says your body cannot activate it.

Because these clinics use different software systems that do not share data cleanly, nobody connects the dots. You take a medicine that cannot work for you, or a dose your kidneys cannot clear, and end up in hospital.

### How I built HealthGraph to fix that
I built HealthGraph as a connected medical record system and automated safety checker:

1. **A common clinical language:** It uses HL7 FHIR Release 4 (Fast Healthcare Interoperability Resources), which is the standard data format used by modern hospital systems worldwide.
2. **A connected graph of patient history:** Instead of keeping records in separate PDFs or flat files, HealthGraph organizes data into a connected graph. It links Patients to Encounters, Lab Observations, Diagnoses, and Active Medications.
3. **Safety rules with zero guessing:** The safety engine runs in pure Python. When a clinician views a patient profile or enters a medication, HealthGraph checks kidney function thresholds and genetic drug-gene risks against CPIC and KDIGO guidance. It does not use generative AI or machine learning models that can make up answers. When a drug is unsafe, it displays the exact lab result, medication name, and clinical guideline that triggered the alert. Where no rule covers the order, or the genetic result is missing, it says so rather than reporting the order as safe. Drug-drug interaction checking and dose ceilings are **not** implemented in this prototype.
4. **A prototype, not a medical device:** It runs on a small synthetic patient bundle that ships with the repository, and nothing in it is cleared for clinical use.
5. **One interface:** A web application built with React and interactive visual graphs. The clinical rules are plain Python and run inside the browser.

---

## The Business and Clinical Problem: Why This Matters

Fragmented medical records create serious financial and clinical problems for health systems:

- **Adverse drug reactions cost billions:** Uncoordinated prescriptions and preventable medication errors cause hundreds of thousands of avoidable hospital admissions every year in the United States alone.
- **Federal interoperability rules:** Under the 21st Century Cures Act, hospitals and electronic health record vendors face penalties if they block patient data access. They are required to support open API standards like SMART on FHIR and Bulk Data Export.
- **Social factors and hospital readmission penalties:** Health insurance programs increasingly tie hospital payments to patient outcomes. If a hospital discharges a patient without knowing they cannot afford food or do not have a car to pick up insulin, the patient ends up back in the hospital within weeks. HealthGraph includes screening tools from the HL7 Gravity Project to record food insecurity and transportation barriers, generate standard diagnosis codes (like ICD-10 Z59), and track community referrals.
- **Genetic drug compatibility:** Giving blood thinners like clopidogrel to a patient who carries a non-functional CYP2C19 gene variant can lead to treatment failure and preventable strokes. HealthGraph checks genetic test results against CPIC guidelines before a clinician signs the order.

---

## Measuring the engine on itself

Five hand-written patients can show a rule firing. They cannot say which rules
fire often, which never fire at all, or how often an order cannot be judged
because the evidence is missing. So HealthGraph measures itself:

```
python scripts/run_benchmark.py --size 1000 --seed 20261227
```

This generates 1,000 synthetic patients from a seed, runs every rule over every
one of them, and counts the results. The same seed always produces the same
cohort, so every figure can be reproduced. The **Test the rules** page on the site
does the same work in your browser.

On 1,000 patients (11,419 FHIR resources, about 1.8 ms per patient):

- **74.5% of the 5,000 drug orders checked could not be assessed**, because the
  patient had never had the genetic test the rule depends on. The engine says
  so rather than reporting them as safe. 21.1% passed, 3.6% drew a warning,
  0.8% were blocked outright.
- **515 alerts** across the cohort, 0.52 per patient; 610 patients drew none.
- **Every rule that can fire on patient data fired at least once.** Getting
  there found a real bug: the referential-integrity rule only read a
  prescription's author, so a broken reference on a lab result or diagnosis was
  invisible to it. That was undetectable on five patients.

Full method, results and limitations: [docs/BENCHMARK.md](docs/BENCHMARK.md).
These are counts on synthetic records, not a measure of clinical accuracy — no
record here carries a known right answer, so no false-positive rate can be
computed from it.

## Check it for yourself

On the genetics screen, **Try to break it** lets you change the patient's
record and watch every verdict follow: move the kidney result to 22 and the
metformin surveillance note becomes a hard contraindication; delete the CYP2C19
result and a blocked order becomes "not assessed" rather than safe. One button
puts the original records back. Nothing is written in advance, so you do not
have to take that claim on trust.

---

## What We Added in the Latest Version

Here are the main capabilities in this release:

- **Bulk Data Export (`$export`):** Implements the FHIR Bulk Data specification to export patient cohorts into line-delimited NDJSON files for analytics and reporting.
- **Social Determinants of Health (Gravity Project):** Structured screening assessments for food insecurity and transportation needs, mapping answers directly to LOINC codes, ICD-10 Z-codes, and referral tasks.
- **SMART on FHIR v2 App Launch:** Implements the SMART on FHIR v2 specification (OAuth 2.0 with PKCE) with an embedded EHR launch simulator, demonstrating how clinical decision support tools integrate into hospital workflows without proprietary EHR lock-in.
- **Pharmacogenomics (PGx) Precision Dosing:** Evaluates genetic alleles (such as CYP2D6, CYP2C19, and SLCO1B1) against CPIC clinical guidelines to prevent adverse drug reactions.
- **Real-Time FHIR Subscriptions:** Webhook notifications that alert hospital systems when critical lab results (such as elevated cardiac troponin) are entered.
- **A reproducible benchmark:** A seeded cohort generator and a runner that measures every rule across a whole population, reports the rules that never fire, and states what the measurement cannot show.
- **An editable record:** Any visitor can change a fact in a patient's record and watch every screen recompute from it, then restore the original.
- **One working surface:** A React web application with visual relationship graphs, backed by the same Python rule engine the tests run against.

---

## Architecture Overview

```text
  CLINICAL DATA SOURCES
  EHR Records (HL7 FHIR R4) | Lab Feeds | Genomic Test Data | SDOH Screenings
                                   │
                                   ▼
  HEALTHGRAPH ENGINE (Python)
  ┌────────────────────────────────────────────────────────┐
  │ - FHIR R4 Resource Ingestion & Knowledge Graph         │
  │ - Deterministic Contraindication & Renal Dose Rules    │
  │ - CPIC Pharmacogenomic (PGx) Gene-Drug Matching        │
  │ - Gravity Project Social Determinant Referral Engine   │
  │ - SMART-on-FHIR v2 OAuth/PKCE Security Emulator        │
  │ - Async Bulk Data Export Generator ($export)           │
  └──────────────────────────┬─────────────────────────────┘
                             │
                             ▼
  USER INTERFACES
  React web app: talks to the Python server, or runs the same Python
  package inside the visitor's browser (Pyodide) when no server exists
```

---

## Quick Start

### 1. Clone the repository
```bash
git clone https://github.com/sanvidvaidya/healthgraph.git
cd healthgraph
```

### 2. Set up the Python environment
```bash
python -m venv .venv
source .venv/bin/activate  # On Windows: .venv\Scripts\activate
pip install -r requirements.txt
```

### 3. Run the tests
```bash
pytest
```

### 4. Launch the application
Run the Python server, which also serves the built website on port 8000:
```bash
python app.py
```

Or work on the React site with hot reload:
```bash
cd frontend
npm install
npm run dev
```

---

## How the Live Website Runs

The public site on Vercel is static hosting, so there is no Python server behind it. Earlier versions hid that by quietly showing pre-written answers whenever the API was missing. That fallback is gone.

Now the page checks once whether a HealthGraph server is answering. If it is (for example `python app.py` or the Docker image), every request goes to that server. If not, the site downloads Pyodide (Python compiled to WebAssembly) and runs this repository's `healthgraph` package in a background worker in your tab. The first visit downloads about 10 MB, and Python starts in roughly 6 to 10 seconds. The bar under the header says which mode you are in.

You can check that it is the same code:

- **Check the code** on that bar lists the SHA-256 hash of every Python file the browser loaded.
- `tests/test_web_engine_bundle.py` fails if `frontend/public/engine/engine.zip` differs by a single byte from the `healthgraph` folder. After changing Python code, run `python scripts/build_web_engine.py`.
- `tests/test_web_bridge.py` sends the same 20 read requests and a Copilot query to the HTTP server and to the browser bridge, and checks the answers match.
- The Pyodide runtime and wheels are downloaded at build time by `frontend/scripts/copy-pyodide.mjs`, which checks every file against Pyodide's published SHA-256 hashes.

What this changes and what it does not:

- Everything is computed by the Python code, on the synthetic cohort of 5 patients. Nothing is sent anywhere. Reloading the page resets the data.
- SMART discovery really fetches `.well-known/smart-configuration` from the public SMART Health IT sandbox, because that server allows browser requests. The four sign-in steps on **Connect a hospital** run against HealthGraph's own practice server, and no real EHR (Epic, Cerner) is connected.
- REST-hook subscription deliveries are built and signed, but never actually sent.

Switching on the real engine exposed two screens that only worked with the old pre-written answers. The **Live alerts** page sent event names the engine does not recognise and showed made-up delivery latency. The Bulk Data button on **Checks on arrival** called a function that was never written, which crashed the screen. Both now show what the engine actually returns.

---

## Notice

This repository is an educational prototype and software demonstration that runs on synthetic patient data. It is not an ONC-certified health IT product, is not a certified medical device, and is not intended to provide clinical diagnoses or direct patient treatment.

---

## License

Distributed under the MIT License. See [LICENSE](LICENSE) for details.
