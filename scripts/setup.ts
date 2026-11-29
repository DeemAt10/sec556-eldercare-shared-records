// Setup script: deploys the contract and loads the FICTIONAL demo data.
// Run it AFTER starting the local blockchain (npx hardhat node):
//     npx hardhat run scripts/setup.ts
import { network } from "hardhat";
import fs from "node:fs";

// Connect to the local blockchain started with "npx hardhat node"
const { ethers } = await network.create("localhost");

// Hash = fingerprint of a record's text. The UI uses the same function to verify.
const hash = (text: string) => ethers.keccak256(ethers.toUtf8Bytes(text));

// Section numbers must match the enum in the contract
const Section = { Allergies: 0, Medications: 1, Diagnoses: 2, LabResults: 3, Imaging: 4 };
type SectionName = keyof typeof Section;

// ───────────── 1. Who is who (Hardhat test accounts) ─────────────
const [admin, guardian, drAhmed, drSara, drKhalid] = await ethers.getSigners();

// ───────────── 2. Deploy the contract (the admin = Ministry of Health) ─────────────
const contract = await ethers.deployContract("ElderlyHealthRecords", [], admin);
await contract.waitForDeployment();
const address = await contract.getAddress();
console.log("Contract deployed at:", address);

// ───────────── 3. Admin registers the doctors and the patient ─────────────
await (await contract.registerDoctor(drAhmed.address, "Dr. Ahmed", "Hospital A - Family Medicine", false)).wait();
await (await contract.registerDoctor(drSara.address, "Dr. Sara", "Hospital B - Cardiology", false)).wait();
await (await contract.registerDoctor(drKhalid.address, "Dr. Khalid", "Hospital C - Emergency", true)).wait();

await (await contract.registerPatient(guardian.address)).wait();
const patientId = 1;
console.log("Doctors and patient registered");

// ───────────── 4. Fictional records, kept in EACH HOSPITAL'S OWN system (off-chain) ─────────────
// Hospital A: Dr. Ahmed, the family doctor
const hospitalARecords: { section: SectionName; content: string }[] = [
  { section: "Allergies",   content: "Penicillin - severe skin rash (recorded 2024)" },
  { section: "Medications", content: "Metformin 500 mg twice daily; Amlodipine 5 mg once daily; Aspirin 81 mg once daily" },
  { section: "Diagnoses",   content: "Type 2 diabetes (since 2015); Hypertension (since 2012); Mild cognitive impairment (2025)" },
  { section: "LabResults",  content: "HbA1c 7.4% (Oct 2026); Creatinine 98 umol/L" },
  { section: "Imaging",     content: "Chest X-ray (Sep 2026): no acute findings" },
];
// Hospital B: Dr. Sara, the cardiologist
const hospitalBRecords: { section: SectionName; content: string }[] = [
  { section: "LabResults",  content: "Lipid panel (Nov 2026): LDL 2.6 mmol/L; Troponin: normal" },
  { section: "Imaging",     content: "Echocardiogram (Nov 2026): ejection fraction 55%, mild left ventricular hypertrophy" },
];

// Emergency summary, kept in the shared (encrypted in real life) storage
const emergencySummary =
  "Blood type: O+ | Allergy: Penicillin | Conditions: Type 2 diabetes, Hypertension, " +
  "Mild cognitive impairment | Current meds: Metformin, Amlodipine, Aspirin | " +
  "Guardian: Faisal (son) 0500000000";

// ───────────── 5. Guardian gives the treating doctors access to the sections they manage ─────────────
for (const s of Object.values(Section)) {
  await (await contract.connect(guardian).grantAccess(patientId, drAhmed.address, s)).wait();
}
await (await contract.connect(guardian).grantAccess(patientId, drSara.address, Section.LabResults)).wait();
await (await contract.connect(guardian).grantAccess(patientId, drSara.address, Section.Imaging)).wait();

// ───────────── 6. Each doctor adds records: only the HASH goes on-chain ─────────────
// The full record stays in that doctor's hospital system.
let nextId = 0;   // record IDs on-chain start at 0, in the order they are added
async function addRecords(doctor: typeof drAhmed, author: string, list: typeof hospitalARecords) {
  const saved = [];
  for (const r of list) {
    await (await contract.connect(doctor).addRecord(patientId, Section[r.section], hash(r.content))).wait();
    saved.push({ id: nextId++, section: r.section, author, content: r.content });
  }
  return saved;
}
const hospitalA = await addRecords(drAhmed, "Dr. Ahmed", hospitalARecords);
const hospitalB = await addRecords(drSara, "Dr. Sara", hospitalBRecords);

// ───────────── 7. Guardian stores the emergency summary's hash ─────────────
await (await contract.connect(guardian).setEmergencySummary(patientId, hash(emergencySummary))).wait();
console.log("Records and emergency summary added");

// ───────────── 8. Save the files the UI needs ─────────────
fs.mkdirSync("ui/data", { recursive: true });

// Contract address + ABI (the list of functions) + who is who + where each hospital's API is
fs.writeFileSync("ui/contract.json", JSON.stringify({
  address,
  abi: JSON.parse(contract.interface.formatJson()),
  patient: { id: patientId, name: "Abdullah (fictional patient)", age: 78 },
  accounts: {
    admin:    { address: admin.address,    label: "Admin (Ministry of Health)" },
    guardian: { address: guardian.address, label: "Guardian - Faisal (son)" },
    drAhmed:  { address: drAhmed.address,  label: "Dr. Ahmed - Hospital A (Family Medicine)" },
    drSara:   { address: drSara.address,   label: "Dr. Sara - Hospital B (Cardiology)" },
    drKhalid: { address: drKhalid.address, label: "Dr. Khalid - Hospital C (Emergency)" },
  },
  // Directory of hospital APIs (in real life: each hospital's FHIR connector)
  hospitalApis: {
    "Hospital A": "/api/hospital-a/records",
    "Hospital B": "/api/hospital-b/records",
  },
  sharedStorageApi: "/api/shared-storage/emergency-summary",
}, null, 2));

// OFF-chain data: one file per hospital + the shared storage
fs.writeFileSync("ui/data/hospital-a.json", JSON.stringify({ hospital: "Hospital A", records: hospitalA }, null, 2));
fs.writeFileSync("ui/data/hospital-b.json", JSON.stringify({ hospital: "Hospital B", records: hospitalB }, null, 2));
fs.writeFileSync("ui/data/shared-storage.json", JSON.stringify({ patientId, emergencySummary }, null, 2));

console.log("Saved ui/contract.json and ui/data/ (Hospital A, Hospital B, shared storage)");
console.log("Setup complete ✅");
