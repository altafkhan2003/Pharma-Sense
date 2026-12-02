import logo from "../../../assets/images/core/logo_pharma_sense.png";

export function AuthBrand({ compact = false, subtitle = false }) {
  return (
    <span
      className={compact ? "pharma-brand pharma-brand-compact" : "pharma-brand"}
    >
      <img src={logo} className="pharma-brand-mark" alt="" />
      <span className="pharma-brand-name">
        <span className="block">Pharma Sense</span>
        {subtitle && (
          <small className="block text-[11px] font-normal opacity-85">
            Medicine Management
          </small>
        )}
      </span>
    </span>
  );
}
