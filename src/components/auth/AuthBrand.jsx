import logo from "../../../assets/images/core/logo_pharma_sense.png";

export function AuthBrand() {
  return (
    <div className="flex items-center gap-3">
      <img src={logo} className="h-12 w-12" alt="Pharma Sense" />
      <div>
        <h1 className="text-xl font-bold text-brand-700">Pharma Sense</h1>
        <p className="text-sm text-slate-500">Pharmacy Management System</p>
      </div>
    </div>
  );
}
