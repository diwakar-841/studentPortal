import http from "node:http";
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from "vitest";
import request from "supertest";
import { io as connect } from "socket.io-client";
import app from "../src/app.js";
import { initSocket, closeSocket, emitToUser } from "../src/config/socket.js";
import { startDB, stopDB, clearDB } from "./helpers/db.js";
import { createVerifiedUser, loginAs } from "./helpers/auth.js";

let server;
let url;
let clients = [];

beforeAll(async () => {
  await startDB();
  server = http.createServer(app);
  initSocket(server);
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, resolve);
  });
  url = `http://localhost:${server.address().port}`;
});

afterAll(async () => {
  await new Promise((resolve) => closeSocket(resolve));
  await stopDB();
});

beforeEach(clearDB);

afterEach(() => {
  clients.forEach((c) => c.disconnect());
  clients = [];
});

const connectAs = (token) =>
  new Promise((resolve, reject) => {
    const socket = connect(url, {
      auth: { token },
      transports: ["websocket"],
      reconnection: false
    });

    clients.push(socket);
    socket.on("ready", () => resolve(socket));
    socket.on("connect_error", reject);
  });

const login = async (email = "user@test.com") => loginAs(await createVerifiedUser({ email }));

describe("socket authentication", () => {
  it("accepts a valid access token", async () => {
    const { accessToken } = await login();
    const socket = await connectAs(accessToken);

    const reply = await new Promise((resolve) => socket.emit("ping:check", resolve));
    expect(reply.ok).toBe(true);
  });

  it("rejects a missing or garbage token", async () => {
    await expect(connectAs(undefined)).rejects.toThrow("AUTH_REQUIRED");
    await expect(connectAs("not-a-token")).rejects.toThrow("AUTH_INVALID");
  });

  it("rejects a token whose session was logged out", async () => {
    const { accessToken } = await login();

    await request(app)
      .post("/api/auth/logout")
      .set("Authorization", `Bearer ${accessToken}`)
      .expect(200);

    await expect(connectAs(accessToken)).rejects.toThrow("SESSION_REVOKED");
  });

  it("disconnects a live socket when the user logs out", async () => {
    const { accessToken } = await login();
    const socket = await connectAs(accessToken);

    const disconnected = new Promise((resolve) => socket.on("disconnect", resolve));

    await request(app)
      .post("/api/auth/logout")
      .set("Authorization", `Bearer ${accessToken}`)
      .expect(200);

    expect(await disconnected).toBe("io server disconnect");
  });

  it("allows at most 5 connections per user", async () => {
    const { accessToken } = await login();

    for (let i = 0; i < 5; i++) {
      await connectAs(accessToken);
    }

    await expect(connectAs(accessToken)).rejects.toThrow("TOO_MANY_CONNECTIONS");
  });
});

describe("rooms", () => {
  it("delivers a user event only to that user", async () => {
    const alice = await login("alice@test.com");
    const bob = await login("bob@test.com");

    const aliceSocket = await connectAs(alice.accessToken);
    const bobSocket = await connectAs(bob.accessToken);

    const aliceId = JSON.parse(
      Buffer.from(alice.accessToken.split(".")[1], "base64url").toString()
    ).userId;

    const aliceGot = new Promise((resolve) => aliceSocket.on("test:event", resolve));
    let bobGot = false;
    bobSocket.on("test:event", () => {
      bobGot = true;
    });

    emitToUser(aliceId, "test:event", { hello: "alice" });

    expect(await aliceGot).toEqual({ hello: "alice" });

    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(bobGot).toBe(false);
  });
});
