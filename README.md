# ElderCare Shared Records

**Blockchain-Based Secure Sharing of Elderly Patients' Medical Records, with Guardian Control and Emergency Access**

SEC 556: Digital Health Cybersecurity, Course Project (Elderly)

---

## 1. Overview

This project is a working prototype of a blockchain layer that helps hospitals **share elderly patients' medical records securely**.

- A **family guardian** decides which doctor can see which part of the patient's record.
- In an **emergency**, an ER doctor can open a short emergency summary right away. This is always recorded and the guardian is notified.
- Every record is **checked for tampering**, and every action is saved in an **audit log** that no one can edit.

---

## 2. The Problem

- Elderly patients usually see **several doctors in different hospitals**, so their records are spread across different systems.
- Many elderly patients (for example, with dementia) **cannot manage their own data**. A family member often does it for them, but current systems don't give the family member clear control.
- Health records can be **viewed by the wrong person**, **changed without anyone noticing**, or **opened without a trace**.
- In an **emergency**, the ER needs key information immediately, even if the patient cannot give consent.

---

## 3. Our Solution

A **smart contract** on a private blockchain acts as a shared, trusted layer between hospitals:

| User | What they can do |
|---|---|
| **Admin** (e.g. Ministry of Health) | Registers doctors and patients, so no one can pretend to be a doctor |
| **Guardian** (family member) | Gives a specific doctor access to specific sections of the record, and can remove it |
| **Doctor** | Sees only the sections they were given. Each record shows **✓ Verified** if it was not changed |
| **ER doctor** | Can open the **emergency summary** without permission if the patient is unconscious. This is logged and the guardian is notified |

**Record sections:** Allergies, Medications, Diagnoses, Lab Results, Imaging

**Security goals:**

| Goal | How it is achieved |
|---|---|
| **Integrity** | Each record's hash (fingerprint) is stored on the blockchain. Any change to the record is detected |
| **Privacy** | Access is given per doctor and per section, only by the guardian |
| **Traceability** | Every action (access given, record viewed, access denied, emergency access) is saved in a permanent audit log |
| **Secure sharing** | Records from different hospitals are all verified against the same blockchain |

---

## 4. Business Value

| Who benefits | How |
|---|---|
| **Elderly patients** | Their doctors get a complete, trusted view of their records from all hospitals, which supports safer care |
| **Families / guardians** | Clear control over who sees their parent's data, and an alert if emergency access is used |
| **Doctors** | Access to the records they need from other hospitals, with proof the records were not changed |
| **ER teams** | Immediate access to critical information (blood type, allergies, conditions, medications) in emergencies |
| **Hospitals and the Ministry of Health** | A shared audit trail that supports accountability and compliance with the Saudi Personal Data Protection Law (PDPL) |

**Saudi context:** The elderly population in Saudi Arabia is growing (about 1.7 million people aged 60 and above according to GASTAT, 2025), and Vision 2030 aims to improve healthcare and digital health services. Our solution **does not replace** existing national platforms such as NPHIES. It **adds** guardian control, logged emergency access, and an audit log that no single party can secretly change.

---

## 5. How It Works

### An add-on layer

Hospitals **keep their own systems and their own records**. Each hospital connects to the shared blockchain layer through a connector (API). The blockchain does not replace the hospitals' systems.

### What is stored where

| On the blockchain | Outside the blockchain |
|---|---|
| Who has access to which section | The actual medical records (in each hospital's own system) |
| The hash of each record | The emergency summary (in shared storage) |
| Which doctor and hospital added each record | |
| The audit log | |

Medical data is **not** stored on the blockchain because blockchain data cannot be deleted and can be read by every participant, which conflicts with privacy law (PDPL).

### What happens when a doctor opens a section

1. The doctor's request goes to the **smart contract**, which checks if the guardian gave access. The attempt is logged (allowed or denied).
2. If allowed, the blockchain shows **which hospitals hold records** for that section.
3. The system contacts **only those hospitals** and gets the records.
4. Each record's hash is compared with the hash on the blockchain: **✓ Verified** or **⚠ Modified**.

---

## 6. Technologies Used

| Technology | Role |
|---|---|
| **Solidity** | Language used to write the smart contract |
| **Hardhat** | Framework used to compile, test and run the smart contract on a local private blockchain. It is the official replacement for the Truffle framework, which was discontinued in 2023 |
| **Mocha** | Used to run the automated tests |
| **ethers.js** | JavaScript library used to connect the web page and scripts to the blockchain |
| **Node.js** | Runs the scripts and the local web server |
| **HTML / JavaScript** | The demo web page |

All patient data in this prototype is **fictional**.

---

## 7. Project Structure

```
elderly-records/
├── contracts/
│   └── ElderlyHealthRecords.sol   The smart contract (all security rules)
├── scripts/
│   ├── setup.ts                   Deploys the contract and loads the demo data
│   └── serve.js                   Local web server; simulates the hospitals' APIs
├── test/
│   └── ElderlyHealthRecords.ts    Automated tests
├── ui/
│   ├── index.html                 Demo web page
│   └── app.js                     Web page logic (connects to the smart contract)
├── hardhat.config.ts              Hardhat settings
└── package.json                   List of required libraries
```

When the setup script runs, it also creates:
- `ui/contract.json`: the contract's address and the demo accounts
- `ui/data/hospital-a.json` and `ui/data/hospital-b.json`: simulate each hospital's own system
- `ui/data/shared-storage.json`: simulates the shared storage for emergency summaries

---

## 8. What to Download

1. **Node.js** (LTS version, 22.13 or later): https://nodejs.org
2. **Visual Studio Code** (optional, to view the code): https://code.visualstudio.com

Nothing else is needed. No database, no internet connection during the demo, and no crypto wallet.

---

## 9. How to Run

Open a terminal in the project folder.

**Step 1: Install the required libraries** (first time only)
```
npm install
```

**Step 2: Start the local blockchain** (keep this terminal open)
```
npx hardhat node
```

**Step 3: In a second terminal, load the demo data**
```
npx hardhat run scripts/setup.ts
```

**Step 4: In the same second terminal, start the web page**
```
node scripts/serve.js
```

**Step 5:** Open **http://localhost:3000** in a web browser.

> Note: if the blockchain in Step 2 is stopped, all data is erased. Start it again and repeat Step 3.

---

## 10. Demo Scenario

**Demo users:**

| User | Role |
|---|---|
| Faisal | Guardian (son of the patient) |
| Dr. Ahmed | Hospital A, Family Medicine. Has access to all sections |
| Dr. Sara | Hospital B, Cardiology. Starts with access to Lab Results and Imaging only |
| Dr. Khalid | Hospital C, Emergency. ER doctor |

**Patient:** Abdullah, 78 (fictional). Hospital A holds 5 records, Hospital B holds 2.

Use the **"Act as"** menu at the top of the page to switch users.

1. **Guardian:** give Dr. Sara access to **Medications**.
2. **Dr. Sara:**
   - Open **Medications** → record from Hospital A → **✓ Verified**
   - Open **Lab Results** → records from **Hospital A and Hospital B** → both **✓ Verified**
   - Open **Diagnoses** → **Access denied** (and logged)
3. **Dr. Khalid (ER):** click **Emergency Access** → the emergency summary appears.
4. **Guardian:** an alert shows that emergency access was used.
5. The **audit log** on the right shows every action.

**Tamper test (optional):** open `ui/data/hospital-b.json`, change `LDL 2.6` to `LDL 1.9` and save. As Dr. Ahmed, open **Lab Results**: the Hospital B record shows **⚠ Modified**. Run Step 3 again to restore the data.

---

## 11. Automated Tests

```
npx hardhat test
```

Expected result: **10 passing**.

| Area | What is tested |
|---|---|
| Registration | Only the admin can register doctors |
| Access control | Only the guardian can give access; access is given and removed per section |
| Viewing records | A doctor with access can view; a doctor without access is blocked and logged; a doctor without access cannot add records |
| Integrity | The original record passes verification; a modified record fails |
| Emergency access | A normal doctor cannot use it; an ER doctor can, and the guardian is notified and it is logged |

---

## 12. Prototype Limitations and Future Work

| In this prototype | In a real system |
|---|---|
| Local blockchain on one computer | Private blockchain network run by the Ministry of Health and hospitals |
| Test accounts as users | Real verified identities for doctors and guardians |
| JSON files simulate the hospitals' systems | Each hospital's real system, connected using the HL7 FHIR health data standard |
| The JSON files (off-chain records) are stored as plain text | Records are encrypted in each hospital's system and sent over secure (HTTPS) connections |
| Guardian alert shown on screen | Alert sent by SMS or mobile app |
| One admin account | Several authorities must approve together |

The smart contract itself is general: it works for any number of hospitals, doctors and patients. Only the demo data is fictional.

Future work could also include **IoT remote monitoring** of elderly patients, using the same access-control layer.

---

## 13. Use of Generative AI

Generative AI was used for coding assistance in this project, as stated in Annex A of the report. The team reviewed and tested the code and takes responsibility for its accuracy.
