import { describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import request from "supertest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { frontend } from "../src/ops/frontend.js";

let dir;
let app;

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "dist-"));
  fs.mkdirSync(path.join(dir, "assets"));
  fs.writeFileSync(path.join(dir, "index.html"), "<!doctype html><title>app</title>");
  fs.writeFileSync(path.join(dir, "robots.txt"), "User-agent: *");
  fs.writeFileSync(path.join(dir, "assets", "app-abc123.js"), "console.log(1)");

  app = express();
  app.get("/api/ping", (req, res) => res.json({ pong: true }));
  app.use(frontend(dir));
  app.use((req, res) => res.status(404).json({ message: "Not found" }));
});

afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("serving the built frontend", () => {
  it("serves index.html at / without caching it", async () => {
    const res = await request(app).get("/").set("Accept", "text/html").expect(200);
    expect(res.text.includes("<title>app</title>")).toBe(true);
    expect(res.headers["cache-control"]).toBe("no-cache");
  });

  it("gives deep links the app too, so a refresh on /students works", async () => {
    const res = await request(app).get("/students/123/edit").set("Accept", "text/html").expect(200);
    expect(res.text.includes("<title>app</title>")).toBe(true);
  });

  it("caches hashed assets for a year", async () => {
    const res = await request(app).get("/assets/app-abc123.js").expect(200);
    expect(res.headers["cache-control"].includes("immutable")).toBe(true);
    expect(res.headers["cache-control"].includes("max-age=31536000")).toBe(true);
  });

  it("a missing asset is a 404, never the HTML page", async () => {
    const res = await request(app).get("/assets/old-deadbeef.js").set("Accept", "*/*");
    expect(res.status).toBe(404);
    expect(res.text.includes("<title>app</title>")).toBe(false);
  });

  it("serves plain files from the root", async () => {
    const res = await request(app).get("/robots.txt").expect(200);
    expect(res.text).toBe("User-agent: *");
  });

  it("leaves the server's own paths alone", async () => {
    await request(app).get("/api/ping").expect(200);
    const unknown = await request(app).get("/api/nothing").set("Accept", "text/html");
    expect(unknown.status).toBe(404);
    expect(unknown.text.includes("<title>app</title>")).toBe(false);
    expect((await request(app).get("/socket.io/").set("Accept", "text/html")).status).toBe(404);
  });

  it("only answers GET and HEAD with the page", async () => {
    expect((await request(app).post("/students").set("Accept", "text/html")).status).toBe(404);
  });

  it("does not hand the page to clients that did not ask for HTML", async () => {
    expect((await request(app).get("/students").set("Accept", "application/json")).status).toBe(
      404
    );
  });

  it("refuses to start when the build is missing", () => {
    expect(() => frontend(path.join(dir, "nope"))).toThrow(/npm run build/);
  });
});
