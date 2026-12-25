import { Route, Routes } from "react-router-dom";

import { AuthProvider } from "./auth/AuthContext.jsx";
import { NotificationProvider } from "./realtime/NotificationContext.jsx";
import KeyringBoundary from "./chat/KeyringBoundary.jsx";

import Layout from "./components/Layout.jsx";
import RequireAuth from "./auth/RequireAuth.jsx";
import RequireAdmin from "./auth/RequireAdmin.jsx";
import RequireStaff from "./auth/RequireStaff.jsx";

import Login from "./pages/Login.jsx";
import Home from "./pages/Home.jsx";
import NotFound from "./pages/NotFound.jsx";
import Students from "./pages/Students.jsx";
import StudentForm from "./pages/StudentForm.jsx";
import Trash from "./pages/Trash.jsx";
import Security from "./pages/Security.jsx";
import Notifications from "./pages/Notifications.jsx";
import Election from "./pages/Election.jsx";
import Elections from "./pages/Elections.jsx";
import ElectionNew from "./pages/ElectionNew.jsx";
import ElectionDetail from "./pages/ElectionDetail.jsx";
import Courses from "./pages/Courses.jsx";
import Course from "./pages/Course.jsx";
import CourseNew from "./pages/CourseNew.jsx";
import Person from "./pages/Person.jsx";
import Chat from "./chat/Chat.jsx";
import RotateKeys from "./chat/RotateKeys.jsx";
import AddAccount from "./pages/AddAccount.jsx";
import VerifyEmail from "./pages/VerifyEmail.jsx";
import ResendVerification from "./pages/ResendVerification.jsx";
import ForgotPassword from "./pages/ForgotPassword.jsx";
import ResetPassword from "./pages/ResetPassword.jsx";
import Account from "./pages/Account.jsx";
import Dashboard from "./pages/Dashboard.jsx";
import AuditLog from "./pages/AuditLog.jsx";
import ImportStudents from "./pages/ImportStudents.jsx";

export default function App() {
  return (
    <AuthProvider>
      <KeyringBoundary>
        <NotificationProvider>
          <Layout>
            <Routes>
              <Route path="/login" element={<Login />} />
              <Route path="/verify-email" element={<VerifyEmail />} />
              <Route path="/resend-verification" element={<ResendVerification />} />
              <Route path="/forgot-password" element={<ForgotPassword />} />
              <Route path="/reset-password" element={<ResetPassword />} />

              <Route element={<RequireAuth />}>
                <Route path="/" element={<Home />} />

                <Route path="/security" element={<Security />} />
                <Route path="/notifications" element={<Notifications />} />
                <Route path="/account" element={<Account />} />

                <Route path="/courses" element={<Courses />} />
                <Route path="/courses/:courseId" element={<Course />} />

                <Route path="/elections" element={<Elections />} />
                <Route path="/elections/:id" element={<ElectionDetail />} />
                <Route path="/elections/:electionId/live" element={<Election />} />

                <Route path="/people/:id" element={<Person />} />

                <Route path="/chat" element={<Chat />} />
                <Route path="/chat/:id" element={<Chat />} />
                <Route path="/chat/keys" element={<RotateKeys />} />

                <Route element={<RequireStaff />}>
                  <Route path="/students" element={<Students />} />
                </Route>

                <Route element={<RequireAdmin />}>
                  <Route path="/students/new" element={<StudentForm />} />
                  <Route path="/students/:id/edit" element={<StudentForm />} />
                  <Route path="/students/trash" element={<Trash />} />
                  <Route path="/students/import" element={<ImportStudents />} />
                  <Route path="/elections/new" element={<ElectionNew />} />
                  <Route path="/courses/new" element={<CourseNew />} />
                  <Route path="/accounts/new" element={<AddAccount />} />
                  <Route path="/dashboard" element={<Dashboard />} />
                  <Route path="/admin/audit" element={<AuditLog />} />
                </Route>
              </Route>

              <Route path="*" element={<NotFound />} />
            </Routes>
          </Layout>
        </NotificationProvider>
      </KeyringBoundary>
    </AuthProvider>
  );
}
