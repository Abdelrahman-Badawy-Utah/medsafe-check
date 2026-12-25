// app.js: completing SMART sign-in, then showing the record and the checks.

var state = { client: null, data: null };

var params = new URLSearchParams(location.search);
var cameBackFromSignIn = params.has("code") || params.has("error") || params.has("state");
// fhirclient keeps the current SMART session under this key
var hasSession = !!sessionStorage.getItem("SMART_KEY");

showView(cameBackFromSignIn || hasSession ? "loading" : "landing");

// Completing SMART authorization on the return page.
// ready() reads the authorization code from the URL, exchanges it for an
// access token at the token endpoint, and resolves to a FHIR client.
FHIR.oauth2.ready()
  .then(function (client) {
    state.client = client;
    showView("loading");
    return loadPatientData(client);
  })
  .then(function (data) {
    state.data = data;
    render();
    showView("app");
  })
  .catch(function (error) {
    // Showing the landing page when nobody has signed in yet
    if (cameBackFromSignIn) {
      document.getElementById("error-message").textContent = error.message || String(error);
      showView("error");
    } else {
      showView("landing");
    }
  });

document.getElementById("include-inactive").addEventListener("change", function () {
  if (state.data) renderChecks();
});

document.getElementById("sign-out").addEventListener("click", function () {
  // Clearing the stored SMART session, including the access token
  sessionStorage.clear();
  location.href = "./";
});

// ---------- Views ----------

function showView(name) {
  ["landing", "loading", "error", "app"].forEach(function (v) {
    document.getElementById("view-" + v).hidden = v !== name;
  });
  document.getElementById("sign-out").hidden = name !== "app";
}

function render() {
  renderPatient(state.data.patient);
  renderChecks();
  renderRecord(state.data);
  renderConnection(state.client);
}

function renderPatient(patient) {
  var name = formatPatientName(patient);
  var age = ageFrom(patient.birthDate);
  document.getElementById("patient-name").textContent = name;
  document.getElementById("patient-initials").textContent = name.split(" ").map(function (w) { return w[0]; }).slice(0, 2).join("");
  document.getElementById("patient-meta").textContent = [
    patient.gender ? capitalize(patient.gender) : "Gender not recorded",
    patient.birthDate ? "Born " + patient.birthDate + (age !== null ? " (" + age + " years)" : "") : "Birth date not recorded"
  ].join(" · ");
}

function renderChecks() {
  var includeInactive = document.getElementById("include-inactive").checked;
  var checks = runSafetyChecks(state.data, includeInactive);
  var flags = checks.filter(function (c) { return c.result === "flag"; }).length;
  var unknown = checks.filter(function (c) { return c.result === "unknown"; }).length;
  var high = checks.some(function (c) { return c.result === "flag" && c.severity === "high"; });

  // Writing the overall summary banner
  var summary = document.getElementById("summary");
  summary.className = "summary " + (high ? "summary-flag" : flags || unknown ? "summary-unknown" : "summary-clear");
  summary.innerHTML =
    '<div class="summary-icon" aria-hidden="true">' + (flags ? "!" : unknown ? "?" : "✓") + "</div>" +
    "<div><strong>" + (flags
      ? flags + " possible issue" + (flags > 1 ? "s" : "") + " to discuss with your pharmacist"
      : unknown === checks.length ? "None of the checks could run because data was missing"
      : unknown ? "No issues found, but some checks could not run"
      : "No issues found by the three checks") + "</strong>" +
    "<span>" + (includeInactive ? "Checked active and stopped medications." : "Checked active medications only.") +
    (unknown ? " " + unknown + " check" + (unknown > 1 ? "s" : "") + " could not run because data was missing." : "") + "</span></div>";

  document.getElementById("checks").innerHTML = checks.map(checkCard).join("");
}

var RESULT_LABELS = { flag: "Possible issue", clear: "No issue found", unknown: "Could not check" };

function checkCard(check) {
  var badgeClass = check.result === "flag" ? "badge-" + check.severity : "badge-" + check.result;
  var badgeText = check.result === "flag" ? (check.severity === "high" ? "High priority" : "Review") : RESULT_LABELS[check.result];
  var findings = (check.findings || []).map(function (f) {
    return '<div class="finding"><p class="finding-title">' + escapeHtml(f.headline) + "</p><ul>" +
      f.evidence.map(function (e) { return "<li>" + escapeHtml(e) + "</li>"; }).join("") + "</ul></div>";
  }).join("");

  return '<article class="check check-' + check.result + '">' +
    '<div class="check-head"><h3>' + escapeHtml(check.title) + '</h3><span class="badge ' + badgeClass + '">' + badgeText + "</span></div>" +
    '<p class="check-message">' + escapeHtml(check.message) + "</p>" + findings +
    '<p class="check-why"><span>Why it matters:</span> ' + escapeHtml(check.why) + "</p>" +
    "</article>";
}

function renderRecord(data) {
  // Medications, active first
  var meds = data.medications.items.slice().sort(function (a, b) {
    return Number(isActiveMedication(b)) - Number(isActiveMedication(a));
  });
  fillList("meds", data.medications, meds, function (m) {
    var active = isActiveMedication(m);
    return { text: medicationName(m), tag: active ? "Active" : capitalize(m.status || "unknown"), tagClass: active ? "tag-active" : "tag-muted", sub: m.authoredOn ? "Prescribed " + m.authoredOn.slice(0, 10) : "" };
  }, "No medication records were found. This does not mean you take no medicines.");

  fillList("allergies", data.allergies, data.allergies.items, function (a) {
    var critical = a.criticality === "high";
    return { text: codeText(a.code) || "Unnamed allergy", tag: critical ? "High risk" : "", tagClass: "tag-danger", sub: a.recordedDate ? "Recorded " + a.recordedDate.slice(0, 10) : "" };
  }, "No allergy records were found. This does not mean you have no allergies.");

  var activeConditions = data.conditions.items.filter(isActiveCondition);
  fillList("conditions", data.conditions, activeConditions, function (c) {
    return { text: codeText(c.code) || "Unnamed condition", tag: "", sub: c.onsetDateTime ? "Since " + c.onsetDateTime.slice(0, 10) : "" };
  }, "No active conditions were found in this record.");

  var labs = data.egfr.items.filter(function (o) { return o.valueQuantity; })
    .sort(function (a, b) { return observationDate(b).localeCompare(observationDate(a)); }).slice(0, 5);
  fillList("labs", data.egfr, labs, function (o, i) {
    var v = o.valueQuantity.value;
    return { text: v + " " + formatUnit(o.valueQuantity.unit), tag: i === 0 ? "Latest" : "", tagClass: "tag-active", sub: observationDate(o) + (v < 60 ? " · below 60" : "") };
  }, "No kidney function (eGFR) results were found.");
}

// Filling one list and telling apart "could not load" from "nothing recorded"
function fillList(key, result, items, describe, emptyText) {
  var list = document.getElementById("list-" + key);
  document.getElementById("count-" + key).textContent = result.status === "ok" ? items.length : "";
  if (result.status === "error") {
    list.innerHTML = '<li class="empty empty-error">This data could not be loaded from the server.</li>';
    return;
  }
  if (!items.length) {
    list.innerHTML = '<li class="empty">' + escapeHtml(emptyText) + "</li>";
    return;
  }
  list.innerHTML = items.map(function (item, i) {
    var d = describe(item, i);
    return '<li><div><span class="item-text">' + escapeHtml(d.text) + "</span>" +
      (d.sub ? '<span class="item-sub">' + escapeHtml(d.sub) + "</span>" : "") + "</div>" +
      (d.tag ? '<span class="tag ' + (d.tagClass || "") + '">' + escapeHtml(d.tag) + "</span>" : "") + "</li>";
  }).join("");
}

// Showing SMART connection details, never the access token itself
function renderConnection(client) {
  var token = client.state.tokenResponse || {};
  var expires = client.state.expiresAt ? new Date(client.state.expiresAt * 1000).toLocaleTimeString() : "Not reported";
  var rows = [
    ["Launch type", "Standalone patient launch"],
    ["FHIR server (iss)", client.state.serverUrl],
    ["Client ID", client.state.clientId],
    ["Patient in context", "Patient/" + client.patient.id],
    ["Scopes granted", token.scope || "Not reported"],
    ["Access token expires", expires]
  ];
  document.getElementById("connection-details").innerHTML = rows.map(function (r) {
    return "<dt>" + r[0] + "</dt><dd>" + escapeHtml(r[1] || "") + "</dd>";
  }).join("");
}

// ---------- Helpers ----------

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, function (ch) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
  });
}

function capitalize(text) {
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : "";
}
