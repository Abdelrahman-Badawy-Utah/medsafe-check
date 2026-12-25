# Demo script (target 7 to 8 minutes, hard limit 10:00)

Record with OBS Studio. Zoom the browser and code editor to about 125% so text is readable. Upload to YouTube as **Unlisted**, then watch it once logged out to confirm access.

## 0:00 to 0:40 · Purpose (Requirement 1)
- "This is MedSafe Check, a patient-facing SMART on FHIR app."
- Problem: medication harm is common and costly; patients rarely know what to ask their pharmacist.
- What it does: reads medications, allergies, conditions and kidney labs, and runs three safety checks.
- Different from the starter app: written from scratch, and it checks data with rules instead of only summarizing and sharing it.

## 0:40 to 3:00 · Live demo (Requirements 1, 2, 4)
1. Open `launch.html`, pick a patient, show the **Authorize App Launch** screen and read the permissions, then Approve.
2. Patient card and summary banner.
3. Walk through one flagged check: the message, the evidence list with dates, "why it matters".
4. Turn on **Also check stopped medications** and show the result change.
5. Show "What we read from your record": statuses, eGFR with dates.
6. Missing data: point to a *Could not check* card or the allergy empty message: "No records does not mean no allergies."

## 3:00 to 6:30 · SMART workflow and settings (Requirement 3, most important)
Show `launch.html`:
- `launchOptions` with `3` = standalone patient launch; patient context comes from `launch/patient`.
- `sandboxIss` = FHIR base URL; fhirclient reads `.well-known/smart-configuration` to find the authorize and token endpoints.
- `clientId` = public app identifier; not a client secret (this app has none) and not an access token.
- `scope` = each permission and why it is needed; read-only; the server can grant fewer.
- `redirectUri` = `index.html`; must match the registered URL so the code only reaches the real app.
- `FHIR.oauth2.authorize()` = redirects the browser to the authorization server (with PKCE).

Show `js/app.js` and `js/fhir-data.js`:
- `FHIR.oauth2.ready()` on the return page: reads the code, exchanges it with the PKCE verifier for an access token, returns a FHIR client.
- `loadPatientData`: `client.patient.read()` and the four searches by `patient={id}`; the token is attached automatically.
- Open the **How this app connected** panel: server, client ID, patient in context, granted scopes.
- One implementation choice: each search is tracked as ok or error, so missing data is never shown as "none". (Or: rules live in a separate file so each flag traces to one rule.)
- Optional: show the sequence diagram in the README.

Show `js/rules.js` briefly: drug class lists, the eGFR thresholds (30 and 45), the three results.

## 6:30 to 7:30 · Responsible development and recap (Requirement 5)
- Synthetic Synthea patients only.
- No secrets in the repo; token kept in session storage, never displayed, cleared on sign out.
- Limitations: three rules only, name matching, one record only, not for clinical use.
- Requirement 6: not applicable.
- One sentence: "Building this taught me that SMART authorization and FHIR data are the easy part; presenting incomplete data honestly is the hard part."
