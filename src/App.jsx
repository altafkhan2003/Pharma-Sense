import { lazy } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { RequirePage } from "./components/auth/RequirePage";
import { Protected } from "./components/auth/Protected";
import { FirstRun } from "./pages/auth/FirstRun";
import { Landing, Login } from "./pages/AuthPages";
import { RegisterShop } from "./pages/auth/RegisterShop";
import { Dashboard } from "./pages/app/Dashboard";

function lazyPage(load, name) {
  return lazy(() => load().then((module) => ({ default: module[name] })));
}

const Stock = lazyPage(() => import("./pages/app/Stock"), "Stock");
const Expiry = lazyPage(() => import("./pages/app/Expiry"), "Expiry");
const Sales = lazyPage(() => import("./pages/app/Sales"), "Sales");
const Orders = lazyPage(() => import("./pages/app/Orders"), "Orders");
const Suppliers = lazyPage(() => import("./pages/app/Suppliers"), "Suppliers");
const MedicineDetails = lazyPage(
  () => import("./pages/app/MedicineDetails"),
  "MedicineDetails",
);
const InvoiceDetails = lazyPage(
  () => import("./pages/app/InvoiceDetails"),
  "InvoiceDetails",
);
const Reports = lazyPage(() => import("./pages/app/Reports"), "Reports");
const Settings = lazyPage(() => import("./pages/app/Settings"), "Settings");
const Profile = lazyPage(() => import("./pages/app/Profile"), "Profile");
const Users = lazyPage(() => import("./pages/app/Users"), "Users");
const OrderDetails = lazyPage(
  () => import("./pages/app/OrderDetails"),
  "OrderDetails",
);

export default function App() {
  return (
    <Routes>
      <Route element={<FirstRun />}>
        <Route path="/" element={<Landing />} />
        <Route path="/register" element={<RegisterShop />} />
        <Route path="/login" element={<Login />} />
      </Route>
      <Route element={<Protected />}>
        <Route path="/dashboard" element={<Dashboard />} />
        <Route
          path="/stock"
          element={
            <RequirePage page="stock">
              <Stock />
            </RequirePage>
          }
        />
        <Route
          path="/stock/:medicineId"
          element={
            <RequirePage page="stock">
              <MedicineDetails />
            </RequirePage>
          }
        />
        <Route
          path="/expiry"
          element={
            <RequirePage page="expiry">
              <Expiry />
            </RequirePage>
          }
        />
        <Route
          path="/sales"
          element={
            <RequirePage page="sales">
              <Sales />
            </RequirePage>
          }
        />
        <Route
          path="/sales/:invoiceId"
          element={
            <RequirePage page="invoice">
              <InvoiceDetails />
            </RequirePage>
          }
        />
        <Route
          path="/orders"
          element={
            <RequirePage page="orders">
              <Orders />
            </RequirePage>
          }
        />
        <Route
          path="/suppliers"
          element={
            <RequirePage page="suppliers">
              <Suppliers />
            </RequirePage>
          }
        />
        <Route
          path="/reports"
          element={
            <RequirePage page="reports">
              <Reports />
            </RequirePage>
          }
        />
        <Route
          path="/orders/:orderId"
          element={
            <RequirePage page="order">
              <OrderDetails />
            </RequirePage>
          }
        />
        <Route
          path="/users"
          element={
            <RequirePage page="users">
              <Users />
            </RequirePage>
          }
        />
        <Route path="/profile" element={<Profile />} />
        <Route path="/settings" element={<Settings />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
