# MedSafe Check
![How MedSafe Check works](docs/medsafe-check-diagram.png)
A patient-facing **SMART on FHIR** app that reads a patient's medications, allergies, conditions and kidney lab results, then runs three medication safety checks and explains what to ask a pharmacist or doctor.

Built by Abdelrahman (Abdul) Badawy, clinical pharmacist and Biomedical Informatics master's student, University of Utah, for the **HL7 Break the Code Fall 2026 credential**.

| | |
| --- | --- |
| **Live app** | https://abdelrahman-badawy-utah.github.io/medsafe-check/ |
| **Start here (sign-in)** | https://abdelrahman-badawy-utah.github.io/medsafe-check/launch.html |
| **Health check** | https://abdelrahman-badawy-utah.github.io/medsafe-check/health.html |
| **Sandbox** | SMART Health IT R4 sandbox (`launch.smarthealthit.org`), synthetic patients only |
| **Launch mode** | Standalone patient launch |

---

## Launch instructions

No account, registration or configuration is needed. The sandbox accepts the app's public client ID.

1. Open **https://abdelrahman-badawy-utah.github.io/medsafe-check/launch.html**  
   (or open the live app and click **Sign in with your health record**).
2. The browser goes to the SMART Health IT sandbox. **Select any patient** from the list.
3. On the **Authorize App Launch** screen, review the requested permissions and click **Approve**.
4. The browser returns to `index.html`. A successful launch shows:
   - the patient's name, gender and birth date,
   - a summary banner (issues found, no issues, or checks that could not run),
   - three safety check cards,
   - the data used: medications, allergies, active conditions and eGFR results,
   - a **How this app connected** panel with the FHIR server, client ID, patient in context and granted scopes.
5. Use the **Also check stopped medications** switch to include past medications in the checks.
6. Click **Sign out** to clear the session. To test another patient, sign in again.

Tip: many synthetic patients have few medications, so some checks will show "No issue found". Try a few older patients, especially ones with diabetes or hypertension, to see flags.

### Files

| File | Purpose |
| --- | --- |
| `launch.html` | Starts the SMART standalone launch with `FHIR.oauth2.authorize()` |
| `index.html` | Redirect target and main screen (landing, loading, error and app views) |
| `js/app.js` | Completes sign-in with `FHIR.oauth2.ready()`, renders the screen |
| `js/fhir-data.js` | FHIR requests and helpers for reading FHIR fields |
| `js/rules.js` | The three medication safety rules |
| `css/styles.css` | Styles |
| `health.html` | Static hosting check (no health data) |
| `docs/demo-script.md` | Outline for the recorded demonstration |
| `.nojekyll` | Serves files as-is on GitHub Pages |

---

## Requirement 1: Working app and clear purpose

- **Who it is for:** patients, especially older adults taking several medicines.
- **Problem:** medication-related harm is common and costly, and patients often do not know which combinations deserve a question to their pharmacist.
- **What the user can do:** sign in with their health record, see possible medication safety issues with the exact record each is based on, and bring a clear question to their care team.
- **Main feature:** three safety checks:
  1. **Allergy conflicts:** a medication matches a recorded allergy, by name or by drug class (for example, penicillin allergy and amoxicillin).
  2. **NSAID pain relievers:** ibuprofen, naproxen and similar drugs with high blood pressure, heart failure, kidney disease, or eGFR below 60.
  3. **Metformin and kidney function:** latest eGFR below 30 (high priority) or 30 to 44 (review).
- **What differs from the starter app:** the starter displays an International Patient Summary and shares it with a SMART Health Link. MedSafe Check was **written from scratch** with a different purpose. It applies clinical rules to the data instead of only displaying it. It shows three result states (issue, no issue, could not check), links every flag to its evidence, and adds a redesigned interface. It also adds a SMART connection panel, a stopped-medications switch, and explicit missing-data handling. It reuses only the same sandbox and the `fhirclient` library.

## Requirement 2: FHIR data retrieval and use

**Sandbox:** SMART Health IT R4 (`https://launch.smarthealthit.org/v/r4/sim/<launch options>/fhir`).

All requests use the patient ID from patient context, so the app only reads the signed-in patient's data (`js/fhir-data.js`, `loadPatientData`):

| Resource | Request | Used for |
| --- | --- | --- |
| Patient | `client.patient.read()` → `GET Patient/{id}` | Name, gender, birth date |
| MedicationRequest | `GET MedicationRequest?patient={id}&_count=100` | Medications and their `status` (active, stopped, completed) |
| AllergyIntolerance | `GET AllergyIntolerance?patient={id}&_count=100` | Allergy text for Rule 1 |
| Condition | `GET Condition?patient={id}&_count=100` | Active conditions (`clinicalStatus`) for Rule 2 |
| Observation | `GET Observation?patient={id}&code=http://loinc.org|33914-3,...&_sort=-date` | eGFR results by LOINC code for Rules 2 and 3 |

**How the resources relate:** every MedicationRequest, AllergyIntolerance, Condition and Observation has a `subject` (or `patient`) reference pointing to the same `Patient/{id}`. The app searches each type by that ID, then combines them in the rules. For example, Rule 3 joins a MedicationRequest (metformin) with the most recent Observation (eGFR) for the same patient.

**How responses are used:** the server returns a search **Bundle**. `fhirclient` follows paging and flattens it into a list of resources (`flat: true`). Each search is tracked as `ok` or `error`, so the screen can tell "nothing recorded" apart from "could not load".

## Requirement 3: SMART workflow and settings

Library: [`fhirclient` 3.0.1](https://github.com/smart-on-fhir/client-js) (SMART's official JavaScript SDK), loaded from jsDelivr.

| Setting | Value in this app | Explanation |
| --- | --- | --- |
| **Launch type** | Standalone patient launch (`launchOptions[0] = 3` in `launch.html`) | The patient opens the app directly, not from inside an EHR. The server URL is set in the app's own code (`iss`). Launch context (which patient) comes from the `launch/patient` scope: the patient picks their record while signing in, and the token response returns the patient ID. |
| **FHIR server base URL (`iss`)** | `https://launch.smarthealthit.org/v/r4/sim/<base64url launch options>/fhir` | The FHIR server the app reads from. `fhirclient` adds `/.well-known/smart-configuration` to it to **discover** the authorization endpoint (where to sign in) and the token endpoint (where to exchange the code). |
| **Client ID** | `medsafe_check` | The app's public identifier, like a username. It is **not secret**. A **client secret** is a private password used only by server-side (confidential) apps, and this browser app has none. An **access token** is the temporary credential issued after sign-in that authorizes each data request. |
| **Scopes** | `launch/patient openid fhirUser patient/Patient.read patient/MedicationRequest.read patient/AllergyIntolerance.read patient/Condition.read patient/Observation.read` | `launch/patient`: choose the patient context during sign-in. `openid fhirUser`: identify the signed-in user (ID token). Each `patient/X.read`: read-only access to that resource type for the patient in context, the minimum needed for the rules. The server may **grant fewer scopes** than requested, so the app shows the granted scopes from the token response and reports missing data instead of assuming it. |
| **Redirect URI** | `index.html` (resolved to `https://abdelrahman-badawy-utah.github.io/medsafe-check/index.html`) | Where the browser returns after authorization. In a real deployment it must exactly match the URL registered for the client ID, so the authorization code is only ever sent to the real app and never to an attacker's page. The SMART sandbox accepts any redirect URI for testing. |

### The flow

1. **Start (`launch.html`):** `FHIR.oauth2.authorize({ clientId, scope, redirectUri, iss })` runs as soon as the page loads. It discovers the SMART configuration, creates a PKCE code verifier and challenge, and **redirects the browser** to the sandbox's authorization endpoint.
2. **Sign-in and approval:** the patient picks a test patient and approves the scopes on the sandbox's page. The app never sees a password.
3. **Redirect back:** the sandbox redirects to `index.html?code=...&state=...` with a short-lived, single-use **authorization code**.
4. **Complete (`js/app.js`):** `FHIR.oauth2.ready()` runs on the return page. It checks `state`, then sends the code and the PKCE verifier to the **token endpoint**. It receives the **access token**, granted scopes and patient ID, and resolves to a **FHIR client**.
5. **FHIR requests:** `client.patient.read()` and `client.request(...)` call the FHIR server with `Authorization: Bearer <access token>` added automatically, for the patient in context.

```mermaid
sequenceDiagram
    actor P as Patient
    participant L as launch.html
    participant A as Sandbox authorization server
    participant I as index.html (app.js)
    participant F as Sandbox FHIR server
    P->>L: Open launch.html
    L->>F: GET .well-known/smart-configuration (discovery)
    L->>A: Redirect: authorize(client_id, scope, redirect_uri, PKCE challenge)
    P->>A: Pick patient, approve scopes
    A->>I: Redirect to index.html with authorization code
    I->>A: ready(): exchange code + PKCE verifier at token endpoint
    A->>I: Access token, granted scopes, patient ID
    I->>F: GET Patient, MedicationRequest, AllergyIntolerance, Condition, Observation (Bearer token)
    F->>I: FHIR JSON Bundles
    I->>P: Safety checks and record view
```

## Requirement 4: Accurate and understandable information

- **Three result states:** every check reports *Possible issue*, *No issue found*, or *Could not check*. A check that could not run is **never** shown as "no issue".
- **Missing data:** an empty allergy search shows "No allergy records were found. **This does not mean you have no allergies.**" The allergy check is then marked *Could not check*. Only an explicit "No known allergy" record (SNOMED `716186003`) counts as no allergies.
- **Load failures:** if a request fails, that section says "This data could not be loaded", which is different from an empty result.
- **Evidence and dates:** every flag lists the exact medication, allergy, condition or lab value it used, with dates. eGFR results older than one year are labelled.
- **Plain language and safe wording:** flags say "ask your pharmacist", never "stop this medicine". A notice states that this is not medical advice.
- **Scope of the check:** the summary states whether only active medications or also stopped ones were checked.

## Requirement 5: Responsible development

- **Synthetic data:** the app only connects to the SMART Health IT sandbox, which contains synthetic (Synthea-generated) patients. No real patient data is used in the app, repository or recording.
- **Secret protection:** there are no secrets in this repository. The client ID is public by design, and this is a public browser client with no client secret. Access tokens are never written to code, logs or the screen. `fhirclient` keeps the token in the browser tab's `sessionStorage`, **Sign out** clears it, and it disappears when the tab closes. The connection panel shows only the token's expiry time, never the token. PKCE protects the code exchange.
- **Limitations:**
  - Only three rules. Many important interactions and contraindications are not checked.
  - Matching uses medication and allergy **names**, not full RxNorm or ingredient mapping, so unusual names may be missed.
  - Only what is recorded in this one record is checked. Over-the-counter drugs and other providers' records are not included.
  - Dose, timing, renal dosing nuances and the full clinical picture are not considered.
  - Synthetic data may contain unrealistic combinations.
  - Read-only: the app cannot update the record or message a clinician.
  - Not validated for clinical use.

## Requirement 6: "Kill the Clipboard" feature

**Requirement 6: Not applicable.** MedSafe Check does not include an IPS, SMART Health Link or QR sharing component.

---

## Run locally

Any static file server works, for example `python3 -m http.server 8000`, then open `http://localhost:8000/launch.html`. The redirect URI resolves to the local `index.html`.
