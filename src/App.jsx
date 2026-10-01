import { Navigate, Route, Routes } from "react-router-dom";
import { session } from "./services/auth";
import { Landing, Login, Register } from "./pages/AuthPages";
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
function Protected({ children }) {
  return session() ? children : <Navigate to="/login" replace />;
}
export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route
        path="/dashboard"
        element={
          <Protected>
            <Dashboard />
          </Protected>
        }
      />
      <Route
        path="/stock"
        element={
          <Protected>
            <Stock />
          </Protected>
        }
      />
      <Route
        path="/stock/:medicineId"
        element={
          <Protected>
            <MedicineDetails />
          </Protected>
        }
      />
      <Route
        path="/expiry"
        element={
          <Protected>
            <Expiry />
          </Protected>
        }
      />
      <Route
        path="/sales"
        element={
          <Protected>
            <Sales />
          </Protected>
        }
      />
      <Route
        path="/sales/:invoiceId"
        element={
          <Protected>
            <InvoiceDetails />
          </Protected>
        }
      />
      <Route
        path="/orders"
        element={
          <Protected>
            <Orders />
          </Protected>
        }
      />
      <Route
        path="/suppliers"
        element={
          <Protected>
            <Suppliers />
          </Protected>
        }
      />
      <Route
        path="/reports"
        element={
          <Protected>
            <Reports />
          </Protected>
        }
      />
      <Route
        path="/settings"
        element={
          <Protected>
            <Settings />
          </Protected>
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
