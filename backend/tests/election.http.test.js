import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from "vitest";
import request from "supertest";
import app from "../src/app.js";
import { directory, useElectionService } from "../src/controller/electionController.js";
import { createElectionService } from "../src/election/service.js";
import { startDB, stopDB, clearDB } from "./helpers/db.js";
import { createVerifiedUser, loginAs } from "./helpers/auth.js";
import { createFakeElectionChain } from "./helpers/fakeElectionChain.js";
import { createFakeElectionStore } from "./helpers/fakeElectionStore.js";

beforeAll(startDB);
afterAll(stopDB);
beforeEach(clearDB);

let chain;

beforeEach(() => {
  chain = createFakeElectionChain();
  useElectionService(createElectionService({ chain, directory, store: createFakeElectionStore() }));
});

afterEach(() => useElectionService(null));

const as = async (name, role = "user") => {
  const email = `${name}@test.com`;
  const { accessToken } = await loginAs(await createVerifiedUser({ name, email, role }));

  return { Authorization: `Bearer ${accessToken}` };
};

const draft = (extra = {}) => ({
  title: "Class leader",
  candidacyStart: chain.clock() + 100,
  candidacyEnd: chain.clock() + 1100,
  votingStart: chain.clock() + 1200,
  votingEnd: chain.clock() + 2200,
  nominees: ["asha@test.com", "ravi@test.com"],
  ...extra
});

describe("election API access", () => {
  it("needs a login", async () => {
    await request(app).get("/api/election").expect(401);
  });

  it("says elections are not set up when the server has no chain settings", async () => {
    useElectionService(null);
    delete process.env.ELECTION_CONTRACT;

    const user = await as("asha");
    const res = await request(app).get("/api/election").set(user).expect(503);

    expect(res.body.message).toMatch(/not set up/);
  });

  it("lets only an admin create, add voters and declare", async () => {
    const asha = await as("asha");
    await as("ravi");

    await request(app).post("/api/election").set(asha).send(draft()).expect(403);

    const admin = await as("boss", "admin");
    const { body } = await request(app).post("/api/election").set(admin).send(draft()).expect(201);
    const id = body.election.id;

    await request(app)
      .post(`/api/election/${id}/voters`)
      .set(admin)
      .send({ all: true })
      .expect(404);
    await request(app).post(`/api/election/${id}/declare`).set(asha).expect(403);
  });

  it("rejects bad nominees, options and schedules", async () => {
    const admin = await as("boss", "admin");
    await as("asha");
    await as("ravi");

    const post = (extra) => request(app).post("/api/election").set(admin).send(draft(extra));

    await post({ nominees: ["asha@test.com"] }).expect(400);
    await post({ nominees: ["asha@test.com", "ghost@test.com"] }).expect(400);
    await post({ startRule: "sometimes" }).expect(400);
    await post({ votingStart: chain.clock() + 500 }).expect(400);
    await post({ votingEnd: chain.clock() + 1300 }).expect(400);
  });
});

describe("election API flow", () => {
  it("runs nominate, accept, vote and a manual declaration", async () => {
    const admin = await as("boss", "admin");
    const asha = await as("asha");
    const ravi = await as("ravi");
    const meena = await as("meena");

    const { body } = await request(app)
      .post("/api/election")
      .set(admin)
      .send(draft({ resultsMode: "manual" }))
      .expect(201);
    const id = body.election.id;

    const listed = await request(app).get("/api/election").set(asha).expect(200);

    expect(listed.body.elections[0]).toMatchObject({ id, phase: "upcoming", outcome: "pending" });

    await request(app).post(`/api/election/${id}/candidacy`).set(asha).expect(409);

    chain.advance(150);

    await request(app).post(`/api/election/${id}/candidacy`).set(meena).expect(403);
    await request(app).post(`/api/election/${id}/candidacy`).set(asha).expect(201);
    await request(app).post(`/api/election/${id}/candidacy`).set(asha).expect(409);
    await request(app).post(`/api/election/${id}/candidacy`).set(ravi).expect(201);

    chain.advance(1100);

    const detail = await request(app).get(`/api/election/${id}`).set(meena).expect(200);

    expect(detail.body.election).toMatchObject({ phase: "voting", outcome: "going" });
    expect(detail.body.me.canVote).toBe(true);

    const [first] = detail.body.results;
    const vote = (who, candidate) =>
      request(app).post(`/api/election/${id}/vote`).set(who).send({ candidate });

    await vote(meena, first.address).expect(201);
    await vote(meena, first.address).expect(409);
    await vote(asha, first.address).expect(201);
    await vote(admin, "nope").expect(400);

    const hidden = await request(app).get(`/api/election/${id}`).set(meena).expect(200);

    expect(hidden.body.results.every((r) => r.votes === null)).toBe(true);

    chain.advance(1100);

    await request(app).post(`/api/election/${id}/declare`).set(admin).expect(200);
    await request(app).post(`/api/election/${id}/declare`).set(admin).expect(409);

    const closed = await request(app).get(`/api/election/${id}`).set(meena).expect(200);

    expect(closed.body.leaders.map((l) => l.address)).toEqual([first.address]);
    expect(closed.body.results.find((r) => r.address === first.address).votes).toBe(2);
  });

  it("cancels the election when a nominee declines under the all-accept rule", async () => {
    const admin = await as("boss", "admin");
    const asha = await as("asha");
    const ravi = await as("ravi");

    const { body } = await request(app)
      .post("/api/election")
      .set(admin)
      .send(draft({ startRule: "allAccept" }))
      .expect(201);
    const id = body.election.id;

    chain.advance(150);

    await request(app).post(`/api/election/${id}/candidacy`).set(asha).expect(201);
    await request(app).post(`/api/election/${id}/decline`).set(ravi).expect(200);

    const detail = await request(app).get(`/api/election/${id}`).set(asha).expect(200);

    expect(detail.body.election.outcome).toBe("cancelled");
  });

  it("answers 404 for an election that does not exist", async () => {
    const asha = await as("asha");

    await request(app)
      .get(`/api/election/0x${"cd".repeat(32)}`)
      .set(asha)
      .expect(404);
    await request(app).get("/api/election/not-an-id").set(asha).expect(400);
  });
});
