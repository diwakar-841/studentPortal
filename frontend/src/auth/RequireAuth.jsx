import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "./useAuth.js";

export default function RequireAuth() {
  const { status } = useAuth();
  const location = useLocation();

  if (status === "loading") return <p>Checking your session...</p>;

  if (status === "out") return <Navigate to="/login" replace state={{ from: location.pathname }} />;

  return <Outlet />;
}
