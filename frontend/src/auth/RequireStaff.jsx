import { Navigate, Outlet } from "react-router-dom";
import { isStaff } from "../api/client.js";

export default function RequireStaff() {
  return isStaff() ? <Outlet /> : <Navigate to="/" replace />;
}
