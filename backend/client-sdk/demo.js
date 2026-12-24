import { generateKeyPair, encryptMessage, decryptMessage } from "./e2ee.js";

const alice = generateKeyPair();
const admin = generateKeyPair();

const wire = encryptMessage("Can we meet at 5?", admin.publicKey, alice.secretKey);
console.log("what the server would store:", wire);

console.log("admin reads:", decryptMessage(wire, alice.publicKey, admin.secretKey));
console.log("alice re-reads her own:", decryptMessage(wire, admin.publicKey, alice.secretKey));

try {
  decryptMessage(wire, alice.publicKey, generateKeyPair().secretKey);
} catch (error) {
  console.log("a stranger gets:", error.message);
}
