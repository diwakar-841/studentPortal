import { Navigate, Outlet, useLocation } from "react-router-dom";
import { mustChangePassword } from "../api/client.js";
import { useAuth } from "./useAuth.js";

export default function RequireAuth() {
  const { status } = useAuth();
  const location = useLocation();

  if (status === "loading") return <p>Checking your session...</p>;

  if (status === "out") return <Navigate to="/login" replace state={{ from: location.pathname }} />;

  if (mustChangePassword() && location.pathname !== "/account") {
    return <Navigate to="/account" replace />;
  }

  return <Outlet />;
}
