import { describe, expect, it } from "vitest";
import { createKeyDirectory, openMessage, sealMessage } from "./chat.js";
import { generateKeyPair } from "./e2ee.js";
import { addKey, createKeyring } from "./keyring.js";

describe("chat crypto in the frontend", () => {
  it("Alice seals, Bob opens, and a stranger cannot", async () => {
    const alice = generateKeyPair();
    const bob = generateKeyPair();
    const stranger = generateKeyPair();

    const aliceRing = addKey(createKeyring(), "a".repeat(24), alice);
    const bobRing = addKey(createKeyring(), "b".repeat(24), bob);
    const strangerRing = addKey(createKeyring(), "b".repeat(24), stranger);

    const sealed = sealMessage(
      "hello",
      { id: "a".repeat(24), ...alice },
      { id: "b".repeat(24), publicKey: bob.publicKey }
    );
    const payload = { ...sealed, senderId: "A", recipientId: "B" };

    const keys = { ["a".repeat(24)]: alice.publicKey };
    const directory = createKeyDirectory(async () =>
      Object.entries(keys).map(([id, publicKey]) => ({ id, publicKey }))
    );

    expect(await openMessage(payload, "B", bobRing, directory)).toEqual({
      ok: true,
      text: "hello"
    });
    expect((await openMessage(payload, "B", strangerRing, directory)).ok).toBe(false);
    expect(aliceRing.activeKeyId).toBeTruthy();
  });
});
