import logo from "../../../assets/images/core/logo_pharma_sense.png";

export function AuthBrand({ compact = false }) {
  return (
    <span
      className={compact ? "pharma-brand pharma-brand-compact" : "pharma-brand"}
    >
      <img src={logo} className="pharma-brand-mark" alt="" />
      <span className="pharma-brand-name">Pharma Sense</span>
    </span>
  );
}
