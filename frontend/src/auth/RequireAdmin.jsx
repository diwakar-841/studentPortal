import { Navigate, Outlet } from "react-router-dom";
import { isAdmin } from "../api/client.js";

export default function RequireAdmin() {
  return isAdmin() ? <Outlet /> : <Navigate to="/" replace />;
}
