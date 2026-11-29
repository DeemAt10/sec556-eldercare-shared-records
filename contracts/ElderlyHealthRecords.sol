// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;

/// @title ElderlyHealthRecords
/// @notice Shared access-control layer for elderly patients' medical records.
///         The blockchain stores ONLY permissions, record hashes and an audit log.
///         The medical data itself stays off-chain (in each hospital's own system).
contract ElderlyHealthRecords {

    // ───────────────────────────── 1. DATA TYPES ─────────────────────────────

    // The 5 sections of a medical record. A guardian grants access per section.
    enum Section { Allergies, Medications, Diagnoses, LabResults, Imaging }

    struct Doctor {
        string name;
        string hospital;
        bool isEmergencyDoctor;   // ER doctors can use emergency access
        bool registered;
    }

    struct Patient {
        address guardian;              // family member who controls access
        bytes32 emergencySummaryHash;  // fingerprint of the emergency summary
        bool registered;
    }

    struct Record {
        uint256 patientId;
        Section section;
        bytes32 dataHash;      // fingerprint of the off-chain record
        address addedBy;       // doctor who added it
        uint256 timestamp;
    }

    struct AuditEntry {
        uint256 timestamp;
        address actor;         // who did it
        uint256 patientId;
        string action;         // GRANT, REVOKE, ADD_RECORD, VIEW, DENIED, EMERGENCY
        string details;
    }

    // ───────────────────────────── 2. STORAGE ─────────────────────────────

    address public admin;                         // e.g. the Ministry of Health
    mapping(address => Doctor) public doctors;
    mapping(uint256 => Patient) public patients;
    uint256 public patientCount;

    Record[] public records;
    mapping(uint256 => uint256[]) private patientRecordIds;

    // access[patientId][doctor][section] = true/false
    mapping(uint256 => mapping(address => mapping(uint8 => bool))) private access;

    AuditEntry[] private auditLog;

    // ───────────────────────────── 3. EVENTS ─────────────────────────────

    event DoctorRegistered(address indexed doctor, string name, string hospital);
    event PatientRegistered(uint256 indexed patientId, address indexed guardian);
    event AccessGranted(uint256 indexed patientId, address indexed doctor, Section section);
    event AccessRevoked(uint256 indexed patientId, address indexed doctor, Section section);
    event RecordAdded(uint256 indexed recordId, uint256 indexed patientId, Section section);
    event RecordAccessed(uint256 indexed recordId, address indexed doctor, bool granted);
    event EmergencyAccessUsed(uint256 indexed patientId, address indexed doctor, address indexed guardian, string reason);

    // ───────────────────────────── 4. MODIFIERS (rules) ─────────────────────────────

    modifier onlyAdmin() {
        require(msg.sender == admin, "Only admin");
        _;
    }

    modifier onlyGuardian(uint256 patientId) {
        require(patients[patientId].registered, "Patient not found");
        require(msg.sender == patients[patientId].guardian, "Only the patient's guardian");
        _;
    }

    modifier onlyDoctor() {
        require(doctors[msg.sender].registered, "Only registered doctors");
        _;
    }

    constructor() {
        admin = msg.sender;   // whoever deploys the contract is the admin
    }

    // ───────────────────────────── 5. ADMIN FUNCTIONS ─────────────────────────────

    function registerDoctor(address doctor, string calldata name, string calldata hospital, bool isEmergencyDoctor)
        external onlyAdmin
    {
        doctors[doctor] = Doctor(name, hospital, isEmergencyDoctor, true);
        emit DoctorRegistered(doctor, name, hospital);
    }

    function registerPatient(address guardian) external onlyAdmin returns (uint256 patientId) {
        patientId = ++patientCount;   // IDs start at 1
        patients[patientId] = Patient(guardian, bytes32(0), true);
        emit PatientRegistered(patientId, guardian);
    }

    // ───────────────────────────── 6. GUARDIAN FUNCTIONS ─────────────────────────────

    function grantAccess(uint256 patientId, address doctor, Section section) external onlyGuardian(patientId) {
        require(doctors[doctor].registered, "Doctor not registered");
        access[patientId][doctor][uint8(section)] = true;
        _log(patientId, "GRANT", string.concat(doctors[doctor].name, " -> ", _sectionName(section)));
        emit AccessGranted(patientId, doctor, section);
    }

    function revokeAccess(uint256 patientId, address doctor, Section section) external onlyGuardian(patientId) {
        access[patientId][doctor][uint8(section)] = false;
        _log(patientId, "REVOKE", string.concat(doctors[doctor].name, " -> ", _sectionName(section)));
        emit AccessRevoked(patientId, doctor, section);
    }

    function setEmergencySummary(uint256 patientId, bytes32 summaryHash) external onlyGuardian(patientId) {
        patients[patientId].emergencySummaryHash = summaryHash;
        _log(patientId, "SET_EMERGENCY_SUMMARY", "Emergency summary updated");
    }

    // ───────────────────────────── 7. DOCTOR FUNCTIONS ─────────────────────────────

    /// A doctor adds a record. Only the hash goes on-chain; the data stays in the hospital system.
    function addRecord(uint256 patientId, Section section, bytes32 dataHash)
        external onlyDoctor returns (uint256 recordId)
    {
        require(patients[patientId].registered, "Patient not found");
        require(access[patientId][msg.sender][uint8(section)], "No access to this section");

        recordId = records.length;
        records.push(Record(patientId, section, dataHash, msg.sender, block.timestamp));
        patientRecordIds[patientId].push(recordId);

        _log(patientId, "ADD_RECORD", string.concat(_sectionName(section), " by ", doctors[msg.sender].name));
        emit RecordAdded(recordId, patientId, section);
    }

    /// A doctor asks to open a record. Allowed or not, the attempt is written in the audit log.
    function accessRecord(uint256 recordId) external returns (bool granted) {
        require(recordId < records.length, "Record not found");
        Record storage r = records[recordId];

        granted = doctors[msg.sender].registered && access[r.patientId][msg.sender][uint8(r.section)];

        if (granted) {
            _log(r.patientId, "VIEW", string.concat(_sectionName(r.section), " by ", doctors[msg.sender].name));
        } else {
            _log(r.patientId, "DENIED", string.concat(_sectionName(r.section), " attempt blocked"));
        }
        emit RecordAccessed(recordId, msg.sender, granted);
    }

    /// Break-glass: an ER doctor opens the emergency summary without the guardian's approval.
    /// It is always logged and the guardian is notified through an event.
    function emergencyAccess(uint256 patientId, string calldata reason) external onlyDoctor returns (bytes32) {
        require(doctors[msg.sender].isEmergencyDoctor, "Only emergency doctors");
        require(patients[patientId].registered, "Patient not found");

        _log(patientId, "EMERGENCY", string.concat(doctors[msg.sender].name, ": ", reason));
        emit EmergencyAccessUsed(patientId, msg.sender, patients[patientId].guardian, reason);
        return patients[patientId].emergencySummaryHash;
    }

    // ───────────────────────────── 8. READ-ONLY FUNCTIONS ─────────────────────────────

    function hasAccess(uint256 patientId, address doctor, Section section) external view returns (bool) {
        return access[patientId][doctor][uint8(section)];
    }

    /// Integrity check: does this hash match the one stored on-chain?
    function verifyRecord(uint256 recordId, bytes32 dataHash) external view returns (bool) {
        require(recordId < records.length, "Record not found");
        return records[recordId].dataHash == dataHash;
    }

    function verifyEmergencySummary(uint256 patientId, bytes32 summaryHash) external view returns (bool) {
        return patients[patientId].emergencySummaryHash == summaryHash;
    }

    function getPatientRecordIds(uint256 patientId) external view returns (uint256[] memory) {
        return patientRecordIds[patientId];
    }

    function getAuditLog() external view returns (AuditEntry[] memory) {
        return auditLog;
    }

    // ───────────────────────────── 9. INTERNAL HELPERS ─────────────────────────────

    function _log(uint256 patientId, string memory action, string memory details) private {
        auditLog.push(AuditEntry(block.timestamp, msg.sender, patientId, action, details));
    }

    function _sectionName(Section s) private pure returns (string memory) {
        if (s == Section.Allergies) return "Allergies";
        if (s == Section.Medications) return "Medications";
        if (s == Section.Diagnoses) return "Diagnoses";
        if (s == Section.LabResults) return "Lab Results";
        return "Imaging";
    }
}
