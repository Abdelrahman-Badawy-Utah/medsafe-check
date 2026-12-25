// fhir-data.js: requesting the patient's data from the FHIR server.
// Every request goes through the fhirclient "client", which attaches
// the access token received during SMART sign-in.

// LOINC codes for kidney function (eGFR) used by common lab systems
var EGFR_CODES = ["33914-3", "62238-1", "98979-8", "48642-3", "48643-1", "50044-7", "69405-9"];

// Running one FHIR search and keeping track of whether it worked.
// "ok" with no items means the server answered with no records.
// "error" means we could not load that data at all.
function searchResources(client, type, query) {
  return client.request(type + "?" + query, { pageLimit: 5, flat: true })
    .then(function (resources) {
      var items = (resources || []).filter(function (r) { return r && r.resourceType === type; });
      return { status: "ok", items: items };
    })
    .catch(function (error) {
      return { status: "error", items: [], message: error.message || String(error) };
    });
}

// Loading everything the safety checks need, for the patient in context only
function loadPatientData(client) {
  var id = encodeURIComponent(client.patient.id);
  var egfrQuery = EGFR_CODES.map(function (code) { return "http://loinc.org|" + code; }).join(",");

  return Promise.all([
    client.patient.read(),
    searchResources(client, "MedicationRequest", "patient=" + id + "&_count=100"),
    searchResources(client, "AllergyIntolerance", "patient=" + id + "&_count=100"),
    searchResources(client, "Condition", "patient=" + id + "&_count=100"),
    searchResources(client, "Observation", "patient=" + id + "&code=" + encodeURIComponent(egfrQuery) + "&_sort=-date&_count=50")
  ]).then(function (results) {
    return {
      patient: results[0],
      medications: results[1],
      allergies: results[2],
      conditions: results[3],
      egfr: results[4]
    };
  });
}

// ---------- Small helpers for reading FHIR fields ----------

// Getting readable text from a CodeableConcept
function codeText(concept) {
  if (!concept) return "";
  if (concept.text) return concept.text;
  var coding = (concept.coding || [])[0];
  return (coding && (coding.display || coding.code)) || "";
}

function medicationName(med) {
  return codeText(med.medicationCodeableConcept)
    || (med.medicationReference && med.medicationReference.display)
    || "Unnamed medication";
}

function isActiveMedication(med) {
  return med.status === "active";
}

// Treating active, recurrence and relapse as current conditions
function isActiveCondition(condition) {
  var status = condition.clinicalStatus && condition.clinicalStatus.coding && condition.clinicalStatus.coding[0];
  if (!status) return true;
  return ["active", "recurrence", "relapse"].indexOf(status.code) !== -1;
}

function observationDate(obs) {
  return (obs.effectiveDateTime || obs.issued || "").slice(0, 10);
}

// Finding the most recent eGFR result that has a number
function latestEgfr(observations) {
  var withValues = observations.filter(function (o) {
    return o.valueQuantity && typeof o.valueQuantity.value === "number";
  });
  withValues.sort(function (a, b) {
    return observationDate(b).localeCompare(observationDate(a));
  });
  return withValues[0] || null;
}

// Turning lab units like "mL/min/{1.73_m2}" into readable text
function formatUnit(unit) {
  return (unit || "").replace("{1.73_m2}", "1.73 m²").replace("/1.73m2", "/1.73 m²");
}

function formatPatientName(patient) {
  var names = Array.isArray(patient.name) ? patient.name : [];
  var name = names.filter(function (n) { return n.use === "official"; })[0] || names[0];
  if (!name) return "Name not recorded";
  if (name.text) return name.text;
  var given = Array.isArray(name.given) ? name.given.join(" ") : "";
  return (given + " " + (name.family || "")).replace(/\d+/g, "").trim() || "Name not recorded";
}

function ageFrom(birthDate) {
  if (!birthDate) return null;
  var parts = birthDate.split("-").map(Number);
  var today = new Date();
  var age = today.getFullYear() - parts[0];
  var beforeBirthday = today.getMonth() + 1 < (parts[1] || 1)
    || (today.getMonth() + 1 === (parts[1] || 1) && today.getDate() < (parts[2] || 1));
  return beforeBirthday ? age - 1 : age;
}
