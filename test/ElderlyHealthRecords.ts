// Automated tests: each "it(...)" checks one security rule of the contract.
// Run with:  npx hardhat test
import { expect } from "chai";
import { network } from "hardhat";

const { ethers } = await network.create();   // a fresh, separate test blockchain

const hash = (text: string) => ethers.keccak256(ethers.toUtf8Bytes(text));
const MEDICATIONS = 1, DIAGNOSES = 2;

describe("ElderlyHealthRecords", function () {
  // Runs before every test: fresh contract + basic demo setup
  async function deploy() {
    const [admin, guardian, drAhmed, drSara, drKhalid, stranger] = await ethers.getSigners();
    const c = await ethers.deployContract("ElderlyHealthRecords", [], admin);
    await c.registerDoctor(drAhmed.address, "Dr. Ahmed", "Hospital A", false);
    await c.registerDoctor(drSara.address, "Dr. Sara", "Hospital B", false);
    await c.registerDoctor(drKhalid.address, "Dr. Khalid", "Hospital C - ER", true);
    await c.registerPatient(guardian.address);                       // patient ID 1
    await c.connect(guardian).grantAccess(1, drAhmed.address, MEDICATIONS);
    await c.connect(drAhmed).addRecord(1, MEDICATIONS, hash("Aspirin 81 mg daily"));  // record ID 0
    await c.connect(guardian).setEmergencySummary(1, hash("Blood type O+"));
    return { c, admin, guardian, drAhmed, drSara, drKhalid, stranger };
  }

  describe("Registration (admin)", function () {
    it("only the admin can register doctors", async function () {
      const { c, stranger } = await deploy();
      await expect(c.connect(stranger).registerDoctor(stranger.address, "Fake", "X", false))
        .to.be.revertedWith("Only admin");
    });
  });

  describe("Access control (guardian)", function () {
    it("only the guardian can grant access", async function () {
      const { c, drSara } = await deploy();
      await expect(c.connect(drSara).grantAccess(1, drSara.address, MEDICATIONS))
        .to.be.revertedWith("Only the patient's guardian");
    });

    it("guardian can grant and revoke access per section", async function () {
      const { c, guardian, drSara } = await deploy();
      await c.connect(guardian).grantAccess(1, drSara.address, MEDICATIONS);
      expect(await c.hasAccess(1, drSara.address, MEDICATIONS)).to.equal(true);
      expect(await c.hasAccess(1, drSara.address, DIAGNOSES)).to.equal(false);  // other sections stay closed
      await c.connect(guardian).revokeAccess(1, drSara.address, MEDICATIONS);
      expect(await c.hasAccess(1, drSara.address, MEDICATIONS)).to.equal(false);
    });
  });

  describe("Viewing records (doctors)", function () {
    it("a doctor WITH access can open the record", async function () {
      const { c, drAhmed } = await deploy();
      await expect(c.connect(drAhmed).accessRecord(0))
        .to.emit(c, "RecordAccessed").withArgs(0n, drAhmed.address, true);
    });

    it("a doctor WITHOUT access is blocked and the attempt is logged", async function () {
      const { c, drSara } = await deploy();
      await expect(c.connect(drSara).accessRecord(0))
        .to.emit(c, "RecordAccessed").withArgs(0n, drSara.address, false);
      const log = await c.getAuditLog();
      expect(log[log.length - 1].action).to.equal("DENIED");
    });

    it("a doctor cannot add records to a section without access", async function () {
      const { c, drSara } = await deploy();
      await expect(c.connect(drSara).addRecord(1, DIAGNOSES, hash("x")))
        .to.be.revertedWith("No access to this section");
    });
  });

  describe("Integrity (hash check)", function () {
    it("the original record passes verification", async function () {
      const { c } = await deploy();
      expect(await c.verifyRecord(0, hash("Aspirin 81 mg daily"))).to.equal(true);
    });

    it("a modified record fails verification", async function () {
      const { c } = await deploy();
      expect(await c.verifyRecord(0, hash("Aspirin 325 mg daily"))).to.equal(false);
    });
  });

  describe("Emergency access (break-glass)", function () {
    it("a normal doctor cannot use emergency access", async function () {
      const { c, drAhmed } = await deploy();
      await expect(c.connect(drAhmed).emergencyAccess(1, "test"))
        .to.be.revertedWith("Only emergency doctors");
    });

    it("an ER doctor can use it, the guardian is notified and it is logged", async function () {
      const { c, guardian, drKhalid } = await deploy();
      await expect(c.connect(drKhalid).emergencyAccess(1, "Unconscious on arrival"))
        .to.emit(c, "EmergencyAccessUsed")
        .withArgs(1n, drKhalid.address, guardian.address, "Unconscious on arrival");
      const log = await c.getAuditLog();
      expect(log[log.length - 1].action).to.equal("EMERGENCY");
    });
  });
});
