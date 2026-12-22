import { lazy, Suspense } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { useAuth, homeFor } from "./context/AppContext";
import { PageLoader } from "./components/UI";
import { AdminShell, MobileShell } from "./components/Layouts";
import Landing from "./pages/Landing";
import { Login, Register } from "./pages/Auth";

const Book = lazy(() => import("./pages/customer/Book"));
const Track = lazy(() => import("./pages/customer/Track"));
const History = lazy(() => import("./pages/shared/History"));
const Wallet = lazy(() => import("./pages/shared/Wallet"));
const Profile = lazy(() => import("./pages/shared/Profile"));
const DriverHome = lazy(() => import("./pages/driver/Home"));
const Earnings = lazy(() => import("./pages/driver/Earnings"));
const Dashboard = lazy(() => import("./pages/admin/Dashboard"));
const Live = lazy(() => import("./pages/admin/Live"));
const Orders = lazy(() => import("./pages/admin/Orders"));
const Users = lazy(() => import("./pages/admin/Users"));
const Requests = lazy(() => import("./pages/admin/Requests"));
const Settings = lazy(() => import("./pages/admin/Settings"));

function Guard({ role, children }) {
  const { user, ready } = useAuth();
  if (!ready) return <PageLoader />;
  if (!user) return <Navigate to="/login" replace />;
  if (user.role !== role) return <Navigate to={homeFor(user.role)} replace />;
  return children;
}

const customerTabs = [
  { to: "/app", icon: "map", label: "Pesan", end: true },
  { to: "/app/orders", icon: "list", label: "Riwayat" },
  { to: "/app/profile", icon: "user", label: "Akun" },
];
const driverTabs = [
  { to: "/driver", icon: "power", label: "Order", end: true },
  { to: "/driver/earnings", icon: "chart", label: "Pendapatan" },
  { to: "/driver/orders", icon: "list", label: "Riwayat" },
  { to: "/driver/wallet", icon: "wallet", label: "Tanggungan" },
  { to: "/driver/profile", icon: "user", label: "Akun" },
];

export default function App() {
  const { ready } = useAuth();
  if (!ready) return <PageLoader />;
  return (
    <Suspense fallback={<PageLoader />}>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />

        <Route
          path="/app"
          element={
            <Guard role="customer">
              <MobileShell tabs={customerTabs} roleLabel="Customer" />
            </Guard>
          }
        >
          <Route index element={<Book />} />
          <Route path="order/:id" element={<Track />} />
          <Route path="orders" element={<History base="/app" />} />
          <Route path="profile" element={<Profile />} />
          <Route path="settings" element={<Profile initial="settings" />} />
        </Route>

        <Route
          path="/driver"
          element={
            <Guard role="driver">
              <MobileShell tabs={driverTabs} roleLabel="Driver" />
            </Guard>
          }
        >
          <Route index element={<DriverHome />} />
          <Route path="earnings" element={<Earnings />} />
          <Route path="orders" element={<History base="/driver" />} />
          <Route path="wallet" element={<Wallet />} />
          <Route path="profile" element={<Profile />} />
          <Route path="settings" element={<Profile initial="settings" />} />
        </Route>

        <Route
          path="/admin"
          element={
            <Guard role="admin">
              <AdminShell />
            </Guard>
          }
        >
          <Route index element={<Dashboard />} />
          <Route path="live" element={<Live />} />
          <Route path="orders" element={<Orders />} />
          <Route path="users" element={<Users />} />
          <Route path="requests" element={<Requests />} />
          <Route path="settings" element={<Settings />} />
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}
