import ChatShell from "./ChatShell.jsx";
import Unlock from "./Unlock.jsx";
import { useKeyring } from "./useKeyring.js";

export default function Chat() {
  const { unlocked } = useKeyring();
  return unlocked ? <ChatShell /> : <Unlock />;
}
