import { Contract, Interface, JsonRpcProvider } from "ethers";

export const createEthersSource = ({ rpcUrl, address, abi }) => {
  const provider = new JsonRpcProvider(rpcUrl);
  const iface = new Interface(abi);
  const contract = new Contract(address, abi, provider);

  const toPlainArgs = (parsed) =>
    Object.fromEntries(
      parsed.fragment.inputs.map((input, i) => [input.name, String(parsed.args[i])])
    );

  return {
    getHeadNumber: () => provider.getBlockNumber(),

    getBlockHash: async (number) => (await provider.getBlock(number))?.hash ?? null,

    getEvents: async (from, to) => {
      const logs = await provider.getLogs({
        address,
        fromBlock: from,
        toBlock: to
      });

      return logs
        .map((log) => {
          const parsed = iface.parseLog({
            topics: [...log.topics],
            data: log.data
          });

          if (!parsed) return null;

          return {
            name: parsed.name,
            blockNumber: log.blockNumber,
            blockHash: log.blockHash,
            txHash: log.transactionHash,
            logIndex: log.index,
            args: toPlainArgs(parsed)
          };
        })
        .filter(Boolean)
        .sort((a, b) => a.blockNumber - b.blockNumber || a.logIndex - b.logIndex);
    },

    getContractResults: async (electionId, blockNumber) => {
      const [info, [candidates, names, counts]] = await Promise.all([
        contract.getElection(electionId, { blockTag: blockNumber }),
        contract.getResults(electionId, { blockTag: blockNumber })
      ]);

      return {
        title: info.title,
        eligible: Number(info.eligibleCount),
        totalVotes: Number(info.totalVotes),
        results: candidates.map((candidate, i) => ({
          candidate: String(candidate),
          name: names[i],
          votes: Number(counts[i])
        }))
      };
    },

    close: () => provider.destroy()
  };
};
