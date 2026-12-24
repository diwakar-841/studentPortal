import { randomBytes } from "node:crypto";
import AppError from "../utils/AppError.js";
import { PHASES, phaseOf, validateElectionInput } from "./phase.js";
import { toAppError } from "./errors.js";
import {
  LEGACY_META,
  MAX_NOMINEES,
  OUTCOMES,
  canDeclare,
  outcomeOf,
  resultsVisible,
  validateOptions
} from "./rules.js";

const ELECTION_ID = /^0x[0-9a-fA-F]{64}$/;
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const BATCH = 200;

const guard = async (task) => {
  try {
    return await task();
  } catch (error) {
    throw toAppError(error);
  }
};

const assertId = (id) => {
  if (typeof id !== "string" || !ELECTION_ID.test(id)) {
    throw new AppError("Election id must be 0x followed by 64 hex characters", 400);
  }
};

const keyOf = (id) => id.toLowerCase();

const sameAddress = (a, b) => a.toLowerCase() === b.toLowerCase();

const leadersOf = (results) => {
  const top = Math.max(0, ...results.map((r) => r.votes));

  return top === 0 ? [] : results.filter((r) => r.votes === top);
};

const chunks = (items, size) =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) =>
    items.slice(i * size, (i + 1) * size)
  );

export const createElectionService = ({ chain, directory, store, notify = async () => {} }) => {
  const metaOf = async (id) => (await store.get(keyOf(id))) ?? LEGACY_META;

  const summary = (id, info, now, meta) => {
    const phase = phaseOf(info, now);

    return {
      id,
      ...info,
      phase,
      outcome: outcomeOf(meta, phase),
      startRule: meta.startRule,
      resultsMode: meta.resultsMode,
      declared: meta.declared,
      canDeclare: canDeclare(meta, phase, outcomeOf(meta, phase))
    };
  };

  const hideCounts = (election, visible) =>
    visible ? election : { ...election, totalVotes: null };

  const list = () =>
    guard(async () => {
      const [ids, now] = await Promise.all([chain.listElectionIds(), chain.now()]);
      const metas = await store.getMany(ids.map(keyOf));
      const items = await Promise.all(
        ids.map(async (id) => {
          const meta = metas.get(keyOf(id)) ?? LEGACY_META;
          const election = summary(id, await chain.getElection(id), now, meta);

          return hideCounts(election, resultsVisible(meta, election.phase, election.outcome));
        })
      );

      return items.sort((a, b) => b.candidacyStart - a.candidacyStart);
    });

  const get = (id, userId) =>
    guard(async () => {
      assertId(id);

      const address = chain.addressOf(userId);
      const [info, rows, now, eligible, voted, meta] = await Promise.all([
        chain.getElection(id),
        chain.getResults(id),
        chain.now(),
        chain.isEligible(id, address),
        chain.hasVoted(id, address),
        metaOf(id)
      ]);

      const base = summary(id, info, now, meta);
      const visible = resultsVisible(meta, base.phase, base.outcome);
      const election = hideCounts(base, visible);
      const results = visible ? rows : rows.map((r) => ({ ...r, votes: null }));
      const isCandidate = rows.some((r) => sameAddress(r.address, address));
      const nomination = meta.nominees.find((n) => n.userId === String(userId))?.status ?? null;
      const open = base.phase === PHASES.CANDIDACY && base.outcome !== OUTCOMES.CANCELLED;

      return {
        election,
        results,
        leaders:
          visible && base.phase === PHASES.CLOSED && base.outcome === OUTCOMES.GOING
            ? leadersOf(rows)
            : [],
        nominees: meta.nominees.map((n) => ({ name: n.name, status: n.status })),
        me: {
          address,
          eligible,
          voted,
          isCandidate,
          nomination,
          canRespond: open && (meta.legacy ? eligible && !isCandidate : nomination === "pending"),
          canVote:
            base.phase === PHASES.VOTING &&
            base.outcome === OUTCOMES.GOING &&
            eligible &&
            !voted &&
            rows.length > 0
        },
        serverTime: now
      };
    });

  const lookupNominees = async (input) => {
    const emails = Array.isArray(input)
      ? [
          ...new Set(
            input
              .filter((e) => typeof e === "string")
              .map((e) => e.trim().toLowerCase())
              .filter(Boolean)
          )
        ]
      : [];

    if (emails.length < 2) throw new AppError("Nominate at least two students", 400);
    if (emails.length > MAX_NOMINEES) {
      throw new AppError(`Nominate at most ${MAX_NOMINEES} students`, 400);
    }

    const users = await directory.byEmails(emails);
    const found = new Set(users.map((u) => u.email));
    const missing = emails.filter((e) => !found.has(e));

    if (missing.length > 0) {
      throw new AppError(`No verified account for: ${missing.join(", ")}`, 400);
    }

    return users;
  };

  const create = (input) =>
    guard(async () => {
      const data = validateElectionInput(input, await chain.now());
      const options = validateOptions(input);
      const users = await lookupNominees(input?.nominees);
      const id = `0x${randomBytes(32).toString("hex")}`;

      await store.create({
        electionId: keyOf(id),
        ...options,
        nominees: users.map((u) => ({ userId: u.id, name: u.name, email: u.email }))
      });

      await chain.createElection(
        id,
        data.title,
        data.candidacyStart,
        data.candidacyEnd,
        data.votingStart,
        data.votingEnd
      );

      const everyone = await directory.allVoters();
      const addresses = [...new Set([...everyone, ...users].map((u) => chain.addressOf(u.id)))];

      for (const batch of chunks(addresses, BATCH)) {
        await chain.authorizeVoters(id, batch);
      }

      await notify(
        users.map((u) => u.id),
        {
          title: `You are nominated: ${data.title}`,
          body: "Open the election to accept or decline.",
          data: { electionId: id }
        }
      ).catch(() => {});

      return { id, ...data, ...options };
    });

  const phaseNow = async (id) => phaseOf(await chain.getElection(id), await chain.now());

  const assertOpenForAnswer = async (id, meta) => {
    const phase = await phaseNow(id);

    if (phase !== PHASES.CANDIDACY) {
      throw new AppError("Candidate requests are not open right now", 409);
    }

    if (outcomeOf(meta, phase) === OUTCOMES.CANCELLED) {
      throw new AppError("This election has been cancelled", 409);
    }
  };

  const nominationOf = (meta, userId) => meta.nominees.find((n) => n.userId === String(userId));

  const accept = (id, user) =>
    guard(async () => {
      assertId(id);

      const meta = await metaOf(id);

      if (meta.legacy) {
        await chain.registerCandidate(id, user.id, user.name);

        return { address: chain.addressOf(user.id) };
      }

      const nomination = nominationOf(meta, user.id);

      if (!nomination) throw new AppError("You were not nominated for this election", 403);
      if (nomination.status !== "pending") {
        throw new AppError(`You already ${nomination.status} this request`, 409);
      }

      await assertOpenForAnswer(id, meta);

      if (typeof user.name !== "string" || !user.name.trim()) {
        throw new AppError("Your account has no name. Add a name to your account first.", 400);
      }

      const address = chain.addressOf(user.id);

      if (!(await chain.isEligible(id, address))) {
        throw new AppError(
          "Your wallet is not on this election's voter list. Ask the admin to add you.",
          403
        );
      }

      const standing = await chain.getResults(id);

      if (standing.some((r) => sameAddress(r.address, address))) {
        await store.setStatus(keyOf(id), String(user.id), "accepted");

        return { address };
      }

      await chain.registerCandidate(id, user.id, user.name.trim());
      await store.setStatus(keyOf(id), String(user.id), "accepted");

      return { address: chain.addressOf(user.id) };
    });

  const decline = (id, user) =>
    guard(async () => {
      assertId(id);

      const meta = await metaOf(id);
      const nomination = nominationOf(meta, user.id);

      if (!nomination) throw new AppError("You were not nominated for this election", 403);
      if (nomination.status !== "pending") {
        throw new AppError(`You already ${nomination.status} this request`, 409);
      }

      await assertOpenForAnswer(id, meta);
      await store.setStatus(keyOf(id), String(user.id), "declined");

      return { declined: true };
    });

  const vote = (id, user, candidate) =>
    guard(async () => {
      assertId(id);

      if (typeof candidate !== "string" || !ADDRESS.test(candidate)) {
        throw new AppError("candidate must be an address from the candidate list", 400);
      }

      const meta = await metaOf(id);
      const phase = await phaseNow(id);

      if (outcomeOf(meta, phase) === OUTCOMES.CANCELLED) {
        throw new AppError("This election has been cancelled", 409);
      }

      await chain.castVote(id, user.id, candidate);

      return { voted: true };
    });

  const declare = (id) =>
    guard(async () => {
      assertId(id);

      const meta = await metaOf(id);
      const phase = await phaseNow(id);

      if (!canDeclare(meta, phase, outcomeOf(meta, phase))) {
        throw new AppError("Results can be declared once voting has closed", 409);
      }

      await store.declare(keyOf(id));

      const [info, everyone] = await Promise.all([chain.getElection(id), directory.allVoters()]);

      await notify(
        everyone.map((u) => u.id),
        {
          title: `Results are out: ${info.title}`,
          body: "Open the election to see who won.",
          data: { electionId: id }
        }
      ).catch(() => {});

      return { declared: true };
    });

  return { list, get, create, accept, decline, vote, declare };
};
