import Icon, { iconName } from "./Icon.jsx";

export default function EmptyState({ icon, title, children }) {
  return (
    <div className="empty">
      {icon && (
        <span className="icon" aria-hidden="true">
          {iconName(icon) ? <Icon name={icon} /> : icon}
        </span>
      )}
      <span className="empty-title">{title}</span>
      {children && <p>{children}</p>}
    </div>
  );
}
