import PageHeader from "../components/PageHeader.jsx";
import MfaPanel from "./security/MfaPanel.jsx";
import PasskeyPanel from "./security/PasskeyPanel.jsx";

export default function Security() {
  return (
    <div>
      <PageHeader
        title="Account security"
        subtitle="Protect your account with a second step and passkeys."
        back={{ to: "/", label: "Back" }}
      />
      <MfaPanel />
      <PasskeyPanel />
    </div>
  );
}
