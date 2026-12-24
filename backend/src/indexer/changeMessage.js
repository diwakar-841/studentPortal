export const CHANGE_CHANNEL = "chain:changes";

export const parseChange = (message) => {
  try {
    const change = JSON.parse(message);

    if (
      !change ||
      !Array.isArray(change.electionIds) ||
      !change.electionIds.every((id) => typeof id === "string")
    )
      return null;

    return {
      electionIds: change.electionIds,
      asOfBlock: Number.isSafeInteger(change.asOfBlock) ? change.asOfBlock : null,
      head: Number.isSafeInteger(change.head) ? change.head : null
    };
  } catch {
    return null;
  }
};
