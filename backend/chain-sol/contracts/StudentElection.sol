// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/// The open election of Topic 21 (candidacy window, frozen roll, one vote per voter),
/// as a contract. Everything here is public, including who voted for whom.
contract StudentElection {
    // ---- errors: the same codes as ElectionError in Topic 21 --------------------------
    error NotAuthority();
    error UnknownElection();
    error ElectionExists();
    error InvalidSchedule();
    error ElectionAlreadyStarted();
    error RollClosed();
    error AlreadyAuthorized();
    error CandidacyClosed();
    error NotEligible();
    error AlreadyCandidate();
    error VotingNotOpen();
    error VotingClosed();
    error AlreadyVoted();
    error UnknownCandidate();
    error InvalidData();

    // ---- events: what the Topic 24 indexer will listen to -----------------------------
    event ElectionCreated(bytes32 indexed id, string title);
    event VoterAuthorized(bytes32 indexed id, address indexed voter);
    event CandidateRegistered(bytes32 indexed id, address indexed candidate, string name);
    event VoteCast(bytes32 indexed id, address indexed voter, address indexed candidate);

    uint256 public constant MAX_VOTERS_PER_CALL = 200;
    uint256 private constant MAX_TITLE_BYTES = 100;
    uint256 private constant MAX_NAME_BYTES = 60;

    // A struct that contains mappings can only live in storage, never in memory.
    struct Election {
        bool exists;
        uint64 candidacyStart; // all times are in SECONDS (block.timestamp), not milliseconds
        uint64 candidacyEnd;
        uint64 votingStart;
        uint64 votingEnd;
        uint32 eligibleCount;
        uint32 totalVotes;
        string title;
        address[] candidates;
        mapping(address => bool) eligible;
        mapping(address => bool) voted;
        mapping(address => bool) standing;
        mapping(address => string) names;
        mapping(address => uint32) votes;
    }

    // What getElection returns: a plain struct (no mappings), so it can be copied out.
    struct ElectionView {
        string title;
        uint64 candidacyStart;
        uint64 candidacyEnd;
        uint64 votingStart;
        uint64 votingEnd;
        uint32 eligibleCount;
        uint32 totalVotes;
        uint32 candidateCount;
    }

    mapping(address => bool) public isAuthority;
    mapping(bytes32 => Election) private elections;

    constructor(address[] memory authorities) {
        if (authorities.length == 0) revert InvalidData();

        for (uint256 i; i < authorities.length; ++i) {
            if (authorities[i] == address(0)) revert InvalidData();
            isAuthority[authorities[i]] = true;
        }
    }

    modifier onlyAuthority() {
        if (!isAuthority[msg.sender]) revert NotAuthority();
        _;
    }

    // The same job as getElection() in election.js: the id must exist.
    function _election(bytes32 id) private view returns (Election storage e) {
        e = elections[id];
        if (!e.exists) revert UnknownElection();
    }

    // ---- writes ---------------------------------------------------------------------

    function createElection(
        bytes32 id,
        string calldata title,
        uint64 candidacyStart,
        uint64 candidacyEnd,
        uint64 votingStart,
        uint64 votingEnd
    ) external onlyAuthority {
        if (bytes(title).length == 0 || bytes(title).length > MAX_TITLE_BYTES) revert InvalidData();

        // candidacy opens, candidacy closes (voting may open at the same moment), voting closes.
        if (
            !(candidacyStart < candidacyEnd && candidacyEnd <= votingStart && votingStart < votingEnd)
        ) revert InvalidSchedule();

        if (block.timestamp >= candidacyStart) revert ElectionAlreadyStarted();

        Election storage e = elections[id];
        if (e.exists) revert ElectionExists();

        e.exists = true;
        e.title = title;
        e.candidacyStart = candidacyStart;
        e.candidacyEnd = candidacyEnd;
        e.votingStart = votingStart;
        e.votingEnd = votingEnd;

        emit ElectionCreated(id, title);
    }

    function authorizeVoters(bytes32 id, address[] calldata voters) external onlyAuthority {
        Election storage e = _election(id);

        if (voters.length == 0 || voters.length > MAX_VOTERS_PER_CALL) revert InvalidData();

        // The electoral roll freezes when voting opens.
        if (block.timestamp >= e.votingStart) revert RollClosed();

        // A duplicate (in this batch or earlier) reverts the whole call, so the batch is
        // all-or-nothing without any extra code.
        for (uint256 i; i < voters.length; ++i) {
            address voter = voters[i];

            if (voter == address(0)) revert InvalidData();
            if (e.eligible[voter]) revert AlreadyAuthorized();

            e.eligible[voter] = true;
            emit VoterAuthorized(id, voter);
        }

        e.eligibleCount += uint32(voters.length);
    }

    function registerCandidate(bytes32 id, string calldata name) external {
        Election storage e = _election(id);

        if (bytes(name).length == 0 || bytes(name).length > MAX_NAME_BYTES) revert InvalidData();
        if (block.timestamp < e.candidacyStart || block.timestamp >= e.candidacyEnd) revert CandidacyClosed();
        if (!e.eligible[msg.sender]) revert NotEligible();
        if (e.standing[msg.sender]) revert AlreadyCandidate();

        e.standing[msg.sender] = true;
        e.names[msg.sender] = name;
        e.candidates.push(msg.sender);

        emit CandidateRegistered(id, msg.sender, name);
    }

    function castVote(bytes32 id, address candidate) external {
        Election storage e = _election(id);

        if (block.timestamp < e.votingStart) revert VotingNotOpen();
        if (block.timestamp >= e.votingEnd) revert VotingClosed();
        if (!e.eligible[msg.sender]) revert NotEligible();
        if (e.voted[msg.sender]) revert AlreadyVoted();
        if (!e.standing[candidate]) revert UnknownCandidate();

        // Checks first, then state changes. (This contract calls no one else, so there is
        // nothing to re-enter, but this is the order you should always keep.)
        e.voted[msg.sender] = true;
        e.votes[candidate] += 1;
        e.totalVotes += 1;

        emit VoteCast(id, msg.sender, candidate);
    }

    // ---- reads (free when called from outside, no transaction needed) --------------------

    function getElection(bytes32 id) external view returns (ElectionView memory v) {
        Election storage e = _election(id);

        v.title = e.title;
        v.candidacyStart = e.candidacyStart;
        v.candidacyEnd = e.candidacyEnd;
        v.votingStart = e.votingStart;
        v.votingEnd = e.votingEnd;
        v.eligibleCount = e.eligibleCount;
        v.totalVotes = e.totalVotes;
        v.candidateCount = uint32(e.candidates.length);
    }

    function isEligible(bytes32 id, address voter) external view returns (bool) {
        return _election(id).eligible[voter];
    }

    function hasVoted(bytes32 id, address voter) external view returns (bool) {
        return _election(id).voted[voter];
    }

    /// Candidates in the order they registered. The winner is decided off-chain (or see Exercise C).
    function getResults(bytes32 id)
        external
        view
        returns (address[] memory candidates, string[] memory names, uint32[] memory counts)
    {
        Election storage e = _election(id);

        candidates = e.candidates; // copies the storage array into memory
        names = new string[](candidates.length);
        counts = new uint32[](candidates.length);

        for (uint256 i; i < candidates.length; ++i) {
            names[i] = e.names[candidates[i]];
            counts[i] = e.votes[candidates[i]];
        }
    }
}