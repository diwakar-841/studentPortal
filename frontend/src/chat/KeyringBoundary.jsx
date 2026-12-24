import { useAuth } from "../auth/useAuth.js";
import KeyringProvider from "./KeyringProvider.jsx";

export default function KeyringBoundary({ children }) {
  const { status } = useAuth();

  return <KeyringProvider key={status}>{children}</KeyringProvider>;
}
