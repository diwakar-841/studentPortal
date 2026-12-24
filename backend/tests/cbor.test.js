import { describe, it, expect } from "vitest";
import { decodeCbor, decodeFirst } from "../src/webauthn/cbor.js";
import { encodeCbor } from "./helpers/softAuthenticator.js";

const hex = (text) => Buffer.from(text, "hex");

const code = (fn) => {
  try {
    fn();
  } catch (error) {
    return error.code ?? error.message;
  }

  return null;
};

describe("reading CBOR: the published examples (RFC 8949, appendix A)", () => {
  it("reads integers", () => {
    const vectors = [
      ["00", 0],
      ["01", 1],
      ["0a", 10],
      ["17", 23],
      ["1818", 24],
      ["1819", 25],
      ["1864", 100],
      ["1903e8", 1000],
      ["1a000f4240", 1000000],
      ["1b000000e8d4a51000", 1000000000000],
      ["20", -1],
      ["29", -10],
      ["3863", -100],
      ["3903e7", -1000]
    ];

    for (const [encoded, value] of vectors) expect(decodeCbor(hex(encoded))).toBe(value);
  });

  it("reads true, false and null", () => {
    expect(decodeCbor(hex("f4"))).toBe(false);
    expect(decodeCbor(hex("f5"))).toBe(true);
    expect(decodeCbor(hex("f6"))).toBeNull();
  });

  it("reads byte strings and text strings", () => {
    expect(decodeCbor(hex("4401020304")).equals(Buffer.from([1, 2, 3, 4]))).toBe(true);
    expect(decodeCbor(hex("40")).length).toBe(0);
    expect(decodeCbor(hex("60"))).toBe("");
    expect(decodeCbor(hex("6161"))).toBe("a");
    expect(decodeCbor(hex("6449455446"))).toBe("IETF");
    expect(decodeCbor(hex("62c3bc"))).toBe("ü");
  });

  it("reads arrays and maps", () => {
    expect(decodeCbor(hex("80"))).toEqual([]);
    expect(decodeCbor(hex("83010203"))).toEqual([1, 2, 3]);
    expect(decodeCbor(hex("8301820203820405"))).toEqual([1, [2, 3], [4, 5]]);

    const map = decodeCbor(hex("a201020304"));
    expect(map instanceof Map).toBe(true);
    expect(map.get(1)).toBe(2);
    expect(map.get(3)).toBe(4);

    const text = decodeCbor(hex("a26161016162820203"));
    expect(text.get("a")).toBe(1);
    expect(text.get("b")).toEqual([2, 3]);
  });

  it("can read the first item and say where it ended", () => {
    const { value, bytesRead } = decodeFirst(hex("a10102ffff"));

    expect(value.get(1)).toBe(2);
    expect(bytesRead).toBe(3);
  });

  it("reads back everything our own writer produces", () => {
    const original = new Map([
      ["fmt", "none"],
      ["attStmt", new Map()],
      ["authData", Buffer.from([1, 2, 3])],
      [-1, [true, false, null, -7, 70000]]
    ]);

    expect(decodeCbor(encodeCbor(original))).toEqual(original);
  });
});

describe("reading CBOR: input from the network is not trusted", () => {
  it("refuses what WebAuthn never uses", () => {
    expect(code(() => decodeCbor(hex("c11a514b67b0")))).toBe("BAD_CBOR");
    expect(code(() => decodeCbor(hex("f90000")))).toBe("BAD_CBOR");
    expect(code(() => decodeCbor(hex("fb3ff199999999999a")))).toBe("BAD_CBOR");
    expect(code(() => decodeCbor(hex("f0")))).toBe("BAD_CBOR");
    expect(code(() => decodeCbor(hex("5fff")))).toBe("BAD_CBOR");
    expect(code(() => decodeCbor(hex("9fff")))).toBe("BAD_CBOR");
    expect(code(() => decodeCbor(hex("a1f60a")))).toBe("BAD_CBOR");
  });

  it("refuses data that is cut short", () => {
    for (const cut of ["", "18", "19ff", "1a0000", "1b00000000", "4401", "6261", "8301", "a1"]) {
      expect(code(() => decodeCbor(hex(cut)))).toBe("BAD_CBOR");
    }
  });

  it("refuses extra bytes after the item", () => {
    expect(code(() => decodeCbor(hex("0100")))).toBe("BAD_CBOR");
  });

  it("refuses lengths that promise more than the data holds, without allocating anything", () => {
    expect(code(() => decodeCbor(hex("5affffffff00")))).toBe("BAD_CBOR");
    expect(code(() => decodeCbor(hex("9affffffff00")))).toBe("BAD_CBOR");
    expect(code(() => decodeCbor(hex("bbffffffffffffffff")))).toBe("BAD_CBOR");
    expect(code(() => decodeCbor(hex("1bffffffffffffffff")))).toBe("BAD_CBOR");
  });

  it("refuses duplicate keys, bad UTF-8 and absurd nesting", () => {
    expect(code(() => decodeCbor(hex("a201020103")))).toBe("BAD_CBOR");
    expect(code(() => decodeCbor(hex("62c328")))).toBe("BAD_CBOR");
    expect(code(() => decodeCbor(Buffer.concat([Buffer.alloc(50, 0x81), hex("00")])))).toBe(
      "BAD_CBOR"
    );
  });
});
