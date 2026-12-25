// rules.js: the three medication safety rules.
// Each rule returns one of three results:
//   "flag"    a possible issue was found
//   "clear"   the check ran and found nothing
//   "unknown" the check could not run because data was missing
// "unknown" is never reported as "clear".

// Grouping medicine names into classes the rules recognize
var DRUG_CLASSES = {
  penicillin: ["penicillin", "amoxicillin", "ampicillin", "piperacillin", "dicloxacillin", "nafcillin"],
  sulfonamide: ["sulfamethoxazole", "sulfadiazine", "sulfasalazine"],
  nsaid: ["ibuprofen", "naproxen", "diclofenac", "meloxicam", "celecoxib", "ketorolac", "indomethacin", "etodolac"],
  metformin: ["metformin"]
};

// Words in allergy text that point to a drug class
var ALLERGY_CLASS_WORDS = {
  penicillin: ["penicillin", "amoxicillin", "ampicillin"],
  sulfonamide: ["sulfa", "sulfonamide", "sulfamethoxazole"],
  nsaid: ["nsaid", "ibuprofen", "naproxen", "anti-inflammatory"]
};

// Words in condition names that raise risk with NSAIDs
var NSAID_RISK_CONDITIONS = ["hypertension", "high blood pressure", "heart failure", "kidney disease", "renal"];

// Common words ignored when matching allergy text to a medicine name
var STOP_WORDS = ["allergy", "allergic", "to", "drug", "oral", "tablet", "product", "substance", "medication"];

function lower(text) { return (text || "").toLowerCase(); }

function inClass(name, className) {
  var n = lower(name);
  return DRUG_CLASSES[className].some(function (word) { return n.indexOf(word) !== -1; });
}

// Checking whether a recorded allergy is an explicit "no known allergies" entry
function isNoKnownAllergy(allergy) {
  var text = lower(codeText(allergy.code));
  var codes = ((allergy.code && allergy.code.coding) || []).map(function (c) { return c.code; });
  return text.indexOf("no known") !== -1 || codes.indexOf("716186003") !== -1;
}

// ---------- Rule 1: medication matches a recorded allergy ----------
function checkAllergyConflicts(data, meds) {
  var rule = {
    id: "allergy",
    title: "Allergy conflicts",
    why: "Taking a medicine you are allergic to can cause a serious reaction."
  };

  if (data.allergies.status === "error") {
    return assign(rule, { result: "unknown", message: "Allergy records could not be loaded, so this check could not run." });
  }
  var allergies = data.allergies.items.filter(function (a) { return !isNoKnownAllergy(a); });
  var explicitNone = data.allergies.items.some(isNoKnownAllergy);
  if (!allergies.length) {
    return assign(rule, explicitNone
      ? { result: "clear", message: "Your record says no known allergies, so there was nothing to compare." }
      : { result: "unknown", message: "No allergy records were found. This does not mean you have no allergies, so this check could not run." });
  }
  if (!meds.length) {
    return assign(rule, { result: "clear", message: "No medications to compare against your allergies." });
  }

  var findings = [];
  allergies.forEach(function (allergy) {
    var allergyText = lower(codeText(allergy.code));
    meds.forEach(function (med) {
      var name = medicationName(med);
      // Matching by drug class, for example "penicillin allergy" with amoxicillin
      var classMatch = Object.keys(ALLERGY_CLASS_WORDS).some(function (cls) {
        var mentionsClass = ALLERGY_CLASS_WORDS[cls].some(function (w) { return allergyText.indexOf(w) !== -1; });
        return mentionsClass && inClass(name, cls);
      });
      // Matching by a shared word, for example "aspirin" in both texts
      var wordMatch = allergyText.split(/[^a-z]+/).some(function (word) {
        return word.length >= 5 && STOP_WORDS.indexOf(word) === -1 && lower(name).indexOf(word) !== -1;
      });
      if (classMatch || wordMatch) {
        findings.push({
          headline: name + " may conflict with your recorded allergy",
          evidence: ["Allergy: " + codeText(allergy.code), "Medication: " + name + " (" + med.status + ")"]
        });
      }
    });
  });

  return assign(rule, findings.length
    ? { result: "flag", severity: "high", message: "Ask your pharmacist whether this medicine is safe with your allergy.", findings: findings }
    : { result: "clear", message: "None of your medications match your " + allergies.length + " recorded allerg" + (allergies.length === 1 ? "y." : "ies.") });
}

// ---------- Rule 2: NSAID with blood pressure, heart or kidney conditions ----------
function checkNsaidRisk(data, meds, egfr) {
  var rule = {
    id: "nsaid",
    title: "NSAID pain relievers",
    why: "NSAIDs such as ibuprofen and naproxen can raise blood pressure, worsen heart failure and strain the kidneys."
  };

  var nsaids = meds.filter(function (m) { return inClass(medicationName(m), "nsaid"); });
  if (!nsaids.length) {
    return assign(rule, { result: "clear", message: "No NSAID pain relievers found among the checked medications." });
  }

  var risks = [];
  data.conditions.items.filter(isActiveCondition).forEach(function (condition) {
    var text = lower(codeText(condition.code));
    if (NSAID_RISK_CONDITIONS.some(function (w) { return text.indexOf(w) !== -1; })) {
      risks.push("Condition: " + codeText(condition.code));
    }
  });
  if (egfr && egfr.valueQuantity.value < 60) {
    risks.push("Kidney function: eGFR " + egfr.valueQuantity.value + " on " + observationDate(egfr));
  }

  if (!risks.length && data.conditions.status === "error" && !egfr) {
    return assign(rule, { result: "unknown", message: "You have an NSAID, but your conditions and kidney results could not be loaded to check the risk." });
  }
  if (!risks.length) {
    return assign(rule, { result: "clear", message: "You have an NSAID, but no high blood pressure, heart failure or kidney disease was found in your record." });
  }

  return assign(rule, {
    result: "flag",
    severity: "moderate",
    message: "Ask your pharmacist whether a different pain reliever would be safer for you.",
    findings: nsaids.map(function (med) {
      return { headline: medicationName(med), evidence: ["Medication status: " + med.status].concat(risks) };
    })
  });
}

// ---------- Rule 3: metformin with low kidney function ----------
function checkMetforminKidney(data, meds, egfr) {
  var rule = {
    id: "metformin",
    title: "Metformin and kidney function",
    why: "Metformin is cleared by the kidneys. Low kidney function can make it unsafe or need a dose review."
  };

  var metformin = meds.filter(function (m) { return inClass(medicationName(m), "metformin"); });
  if (!metformin.length) {
    return assign(rule, { result: "clear", message: "No metformin found among the checked medications." });
  }
  if (!egfr) {
    return assign(rule, { result: "unknown", message: "You have metformin, but no kidney function result (eGFR) was found, so this check could not run." });
  }

  var value = egfr.valueQuantity.value;
  var date = observationDate(egfr);
  var evidence = metformin.map(function (m) { return "Medication: " + medicationName(m); })
    .concat("eGFR " + value + " " + formatUnit(egfr.valueQuantity.unit) + " on " + date);
  var oldResult = isOlderThanOneYear(date);
  if (oldResult) evidence.push("Note: this result is more than a year old");

  if (value < 30) {
    return assign(rule, { result: "flag", severity: "high", message: "Your latest eGFR is below 30. Metformin is usually not used at this level. Contact your care team.", findings: [{ headline: "Kidney function is very low", evidence: evidence }] });
  }
  if (value < 45) {
    return assign(rule, { result: "flag", severity: "moderate", message: "Your latest eGFR is between 30 and 44. Metformin doses are often reviewed at this level. Ask your pharmacist.", findings: [{ headline: "Kidney function is reduced", evidence: evidence }] });
  }
  return assign(rule, { result: "clear", message: "Your latest eGFR is " + value + " (" + date + "), above the level where metformin usually needs review." + (oldResult ? " This result is more than a year old." : "") });
}

// ---------- Running all rules ----------
function runSafetyChecks(data, includeInactive) {
  var meds = data.medications.items.filter(function (m) { return includeInactive || isActiveMedication(m); });
  var egfr = latestEgfr(data.egfr.items);
  var checks = [
    checkAllergyConflicts(data, meds),
    checkNsaidRisk(data, meds, egfr),
    checkMetforminKidney(data, meds, egfr)
  ];

  // Saying clearly when the medication list itself was not available
  if (data.medications.status === "error") {
    checks.forEach(function (c) {
      c.result = "unknown";
      c.message = "Medications could not be loaded, so this check could not run.";
      c.findings = [];
    });
  }
  // Treating "no medication records at all" as missing data, not as "no medicines"
  if (data.medications.status === "ok" && !data.medications.items.length) {
    checks.forEach(function (c) {
      c.result = "unknown";
      c.message = "No medication records were found. This does not mean you take no medicines, so this check could not run.";
      c.findings = [];
    });
  }
  return checks;
}

function isOlderThanOneYear(date) {
  if (!date) return false;
  var oneYearAgo = new Date();
  oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1);
  return new Date(date) < oneYearAgo;
}

function assign(target, extra) {
  Object.keys(extra).forEach(function (k) { target[k] = extra[k]; });
  return target;
}
