import { Navigate, Route, Routes } from "react-router-dom";
import { RequirePage } from "./components/auth/RequirePage";
import { Profile } from "./pages/app/Profile";
import { Users } from "./pages/app/Users";
import { OrderDetails } from "./pages/app/OrderDetails";
import { Protected } from "./components/auth/Protected";
import { FirstRun } from "./pages/auth/FirstRun";
import { Landing, Login } from "./pages/AuthPages";
import {
  Dashboard,
  Stock,
  Expiry,
  Sales,
  Orders,
  Suppliers,
  MedicineDetails,
  InvoiceDetails,
  Reports,
  Settings,
} from "./pages/AppPages";
export default function App() {
  return (
    <Routes>
      <Route element={<FirstRun />}>
        <Route path="/" element={<Landing />} />
        <Route path="/register" element={null} />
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
