import { Link } from "react-router-dom";
import EmptyState from "../components/EmptyState.jsx";

export default function NotFound() {
  return (
    <>
      <h1>Page not found</h1>
      <EmptyState icon="🧭" title="Nothing here.">
        <Link className="button-link primary" to="/">
          Go home
        </Link>
      </EmptyState>
    </>
  );
}
