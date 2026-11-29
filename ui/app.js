// UI logic: talks to the smart contract on the local Hardhat blockchain.
// The UI makes NO security decisions: every rule is checked by the smart contract.
import { ethers } from "/ethers.js";

// Section names: same order as the enum in the contract (0..4)
const SECTIONS = ["Allergies", "Medications", "Diagnoses", "Lab Results", "Imaging"];
const ROLES = ["guardian", "drAhmed", "drSara", "drKhalid"];
const DOCTORS = ["drAhmed", "drSara", "drKhalid"];

let cfg;        // contract.json: address, ABI, accounts, hospital API directory (written by setup.ts)
let provider;   // connection to the local blockchain
let contract;   // the smart contract, used AS the selected person
let role;       // who we are acting as right now
let index;      // the record index read FROM THE BLOCKCHAIN: section -> [{ id, hospital }]

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const hash = (text) => ethers.keccak256(ethers.toUtf8Bytes(text));   // same fingerprint as setup.ts
const errMsg = (e) => e?.shortMessage || e?.reason || e?.message || String(e);

// Call a hospital's API (or the shared storage). Each one is a separate data source.
async function callApi(url) {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`API ${url} not reachable`);
  return res.json();
}

// Turn an address into a readable name, e.g. "Dr. Sara - Hospital B (Cardiology)"
function nameOf(address) {
  const entry = Object.values(cfg.accounts).find((a) => a.address.toLowerCase() === address.toLowerCase());
  return entry ? entry.label : address.slice(0, 10) + "...";
}

// ───────────── START ─────────────
async function init() {
  cfg = await (await fetch("contract.json", { cache: "no-store" })).json();
  provider = new ethers.JsonRpcProvider("http://127.0.0.1:8545");

  // Fill the "Act as" dropdown
  $("role").innerHTML = ROLES.map((r) => `<option value="${r}">${esc(cfg.accounts[r].label)}</option>`).join("");
  $("role").addEventListener("change", (e) => switchRole(e.target.value));

  // Patient card
  $("patientName").textContent = cfg.patient.name;
  $("patientInfo").innerHTML =
    `<span>Patient ID: <b>${cfg.patient.id}</b></span><span>Age: <b>${cfg.patient.age}</b></span>` +
    `<span>Guardian: <b>${esc(cfg.accounts.guardian.label.replace("Guardian - ", ""))}</b></span>`;

  $("emergencyBtn").addEventListener("click", useEmergencyAccess);
  await switchRole("guardian");
}

// ───────────── SWITCH PERSON ─────────────
async function switchRole(newRole) {
  role = newRole;
  // Use the selected person's account to send transactions
  const signer = await provider.getSigner(cfg.accounts[role].address);
  contract = new ethers.Contract(cfg.address, cfg.abi, signer);

  const isGuardian = role === "guardian";
  $("guardianView").classList.toggle("hidden", !isGuardian);
  $("doctorView").classList.toggle("hidden", isGuardian);
  $("emergencyCard").classList.toggle("hidden", role !== "drKhalid");
  $("emergencyResult").innerHTML = "";

  if (isGuardian) await renderAccessTable();
  else await renderRecords();
  await renderAuditLog();
}

// ───────────── GUARDIAN: access checkboxes ─────────────
async function renderAccessTable() {
  let html = `<tr><th>Doctor</th>${SECTIONS.map((s) => `<th class="center">${s}</th>`).join("")}</tr>`;
  for (const doc of DOCTORS) {
    html += `<tr><td>${esc(cfg.accounts[doc].label)}</td>`;
    for (let s = 0; s < SECTIONS.length; s++) {
      const allowed = await contract.hasAccess(cfg.patient.id, cfg.accounts[doc].address, s);
      html += `<td class="center"><input type="checkbox" data-doc="${doc}" data-section="${s}" ${allowed ? "checked" : ""}></td>`;
    }
    html += `</tr>`;
  }
  $("accessTable").innerHTML = html;
  $("accessTable").querySelectorAll("input").forEach((box) => box.addEventListener("change", toggleAccess));
}

async function toggleAccess(e) {
  const box = e.target;
  const doctor = cfg.accounts[box.dataset.doc].address;
  const section = Number(box.dataset.section);
  box.disabled = true;
  try {
    const tx = box.checked
      ? await contract.grantAccess(cfg.patient.id, doctor, section)
      : await contract.revokeAccess(cfg.patient.id, doctor, section);
    await tx.wait();                       // wait until it is written in a block
  } catch (err) {
    alert("Transaction failed: " + errMsg(err));
  }
  await renderAccessTable();
  await renderAuditLog();
}

// ───────────── DOCTOR: the record index comes FROM THE BLOCKCHAIN ─────────────
// The contract knows which records exist, their section, their hash and who added them
// (which tells us the hospital). It does NOT hold the records themselves.
async function loadIndexFromBlockchain() {
  index = SECTIONS.map(() => []);
  const ids = await contract.getPatientRecordIds(cfg.patient.id);
  for (const id of ids) {
    const rec = await contract.records(id);                 // { patientId, section, dataHash, addedBy, timestamp }
    const doctor = await contract.doctors(rec.addedBy);     // { name, hospital, ... }
    const hospital = doctor.hospital.split(" - ")[0];       // "Hospital B - Cardiology" -> "Hospital B"
    index[Number(rec.section)].push({ id: Number(id), hospital });
  }
}

async function renderRecords() {
  await loadIndexFromBlockchain();
  let html = `<tr><th>Section</th><th>Held by</th><th></th></tr>`;
  SECTIONS.forEach((name, s) => {
    const hospitals = [...new Set(index[s].map((r) => r.hospital))];
    html += `<tr><td><b>${name}</b><div id="result-${s}"></div></td>
             <td class="small">${hospitals.map(esc).join("<br>") || "-"}</td>
             <td><button data-section="${s}" ${index[s].length ? "" : "disabled"}>Open</button></td></tr>`;
  });
  $("recordsTable").innerHTML = html;
  $("recordsTable").querySelectorAll("button").forEach((b) => b.addEventListener("click", openSection));
}

async function openSection(e) {
  const btn = e.target;
  const s = Number(btn.dataset.section);
  const out = $(`result-${s}`);
  btn.disabled = true;
  try {
    // 1. Ask the smart contract for EACH record. It checks permission AND logs the attempt.
    let granted = true;
    for (const r of index[s]) {
      const receipt = await (await contract.accessRecord(r.id)).wait();
      const event = receipt.logs
        .map((log) => { try { return contract.interface.parseLog(log); } catch { return null; } })
        .find((ev) => ev && ev.name === "RecordAccessed");
      if (!event.args.granted) granted = false;
    }
    if (!granted) {
      out.innerHTML = `<div class="result bad">⛔ Access denied: the guardian has not given you access to this section. This attempt was logged.</div>`;
    } else {
      // 2. Contact ONLY the hospitals that hold records for this section
      const hospitals = [...new Set(index[s].map((r) => r.hospital))];
      let html = `<div class="small" style="margin-top:6px">Contacted: ${hospitals.map((h) => esc(h) + " API").join(", ")}</div>`;
      for (const h of hospitals) {
        const data = await callApi(cfg.hospitalApis[h]);
        for (const r of index[s].filter((x) => x.hospital === h)) {
          const record = data.records.find((x) => x.id === r.id);
          if (!record) { html += `<div class="result warn">⚠ ${esc(h)}: record not found</div>`; continue; }
          // 3. Integrity check: compare its fingerprint with the one on the blockchain
          const intact = await contract.verifyRecord(r.id, hash(record.content));
          html += intact
            ? `<div class="result ok"><b>${esc(h)}</b> (${esc(record.author)}) · ✓ Verified<div class="content">${esc(record.content)}</div></div>`
            : `<div class="result warn"><b>${esc(h)}</b> (${esc(record.author)}) · ⚠ Modified: does NOT match the blockchain<div class="content">${esc(record.content)}</div></div>`;
        }
      }
      out.innerHTML = html;
    }
  } catch (err) {
    out.innerHTML = `<div class="result bad">Error: ${esc(errMsg(err))}</div>`;
  }
  btn.disabled = false;
  await renderAuditLog();
}

// ───────────── ER DOCTOR: emergency access ─────────────
async function useEmergencyAccess() {
  const btn = $("emergencyBtn");
  const reason = $("emergencyReason").value.trim() || "Emergency";
  btn.disabled = true;
  try {
    await (await contract.emergencyAccess(cfg.patient.id, reason)).wait();
    // The summary comes from the shared storage, not from one hospital
    const data = await callApi(cfg.sharedStorageApi);
    const intact = await contract.verifyEmergencySummary(cfg.patient.id, hash(data.emergencySummary));
    $("emergencyResult").innerHTML =
      `<div class="result ${intact ? "ok" : "warn"}">${intact ? "✓ Verified emergency summary" : "⚠ Summary does NOT match the blockchain"}
         <div class="content">${esc(data.emergencySummary).replaceAll(" | ", "<br>")}</div>
         <div class="small">From the shared storage. Logged on the blockchain. The guardian has been notified.</div></div>`;
  } catch (err) {
    $("emergencyResult").innerHTML = `<div class="result bad">Error: ${esc(errMsg(err))}</div>`;
  }
  btn.disabled = false;
  await renderAuditLog();
}

// ───────────── AUDIT LOG (+ guardian's emergency alerts) ─────────────
async function renderAuditLog() {
  const log = [...(await contract.getAuditLog())].reverse();   // newest first
  const time = (ts) => new Date(Number(ts) * 1000).toLocaleTimeString();

  $("auditTable").innerHTML = `<tr><th>Time</th><th>Who</th><th>Action</th><th>Details</th></tr>` +
    log.map((e) => `<tr><td class="small">${time(e.timestamp)}</td><td>${esc(nameOf(e.actor))}</td>
      <td><span class="badge b-${esc(e.action)}">${esc(e.action)}</span></td><td>${esc(e.details)}</td></tr>`).join("");

  // The guardian sees a red alert for every emergency access
  $("emergencyAlerts").innerHTML = log.filter((e) => e.action === "EMERGENCY")
    .map((e) => `<div class="alert">⚠ <b>Emergency access used</b> at ${time(e.timestamp)}: ${esc(e.details)}</div>`).join("");
}

init().catch((err) => {
  document.body.insertAdjacentHTML("afterbegin",
    `<div class="alert" style="margin:16px">Cannot connect. Is "npx hardhat node" running and did you run the setup script? (${esc(errMsg(err))})</div>`);
});
