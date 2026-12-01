import { Navigate, Route, Routes } from "react-router-dom";
import { Protected } from "./components/auth/Protected";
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
export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route element={<Protected />}>
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/stock" element={<Stock />} />
        <Route path="/stock/:medicineId" element={<MedicineDetails />} />
        <Route path="/expiry" element={<Expiry />} />
        <Route path="/sales" element={<Sales />} />
        <Route path="/sales/:invoiceId" element={<InvoiceDetails />} />
        <Route path="/orders" element={<Orders />} />
        <Route path="/suppliers" element={<Suppliers />} />
        <Route path="/reports" element={<Reports />} />
        <Route path="/settings" element={<Settings />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
