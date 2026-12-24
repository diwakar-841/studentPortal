const { ethers } = require("hardhat");

async function main() {
  const [authority] = await ethers.getSigners();
  const election = await ethers.deployContract("StudentElection", [[authority.address]]);

  await election.waitForDeployment();

  console.log("Deployed StudentElection");
  console.log(`ELECTION_CONTRACT=${await election.getAddress()}`);
  console.log(`Authority account: ${authority.address}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
