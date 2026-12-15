import { useEffect, useRef, useState } from "react";
import { Button, Tooltip } from "@heroui/react";
import { CheckIcon, CopyIcon, MoonIcon, SunIcon } from "../icons.jsx";
import { copyText, types } from "../lib.js";

export function TypeMark({ type, size = 34 }) {
  return (
    <span className="type-mark" data-type={type} style={{ width: size, height: size }}>
      <TypeGlyph type={type} size={Math.round(size * 0.5)} />
    </span>
  );
}

export function TypeGlyph({ type, size = 18 }) {
  const icons = {
    prompt: <path d="M8 4H5v16h3M16 4h3v16h-3M10 12h4M12 10v4" />,
    skill: (
      <path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Zm-8 4.5 8 4.5 8-4.5M12 12v9M8 5.25l8 4.5" />
    ),
    mcp: (
      <path d="M10 13.9l4-3.8m-6.6 2-2 2a3.3 3.3 0 0 0 4.7 4.7l2-2m-.2-9.6 2-2a3.3 3.3 0 1 1 4.7 4.7l-2 2" />
    ),
  };
  return (
    <svg
      aria-hidden="true"
      fill="none"
      height={size}
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.6"
      viewBox="0 0 24 24"
      width={size}
    >
      {icons[type] || icons.prompt}
    </svg>
  );
}

export function TypeChip({ type }) {
  return (
    <span className="pl-type-chip" data-type={type}>
      <TypeGlyph size={11} type={type} />
      <span translate="no">{types[type] || type}</span>
    </span>
  );
}

export function CopyButton({
  text,
  label,
  copiedLabel = "已复制",
  onManual,
  onCopied,
  variant = "secondary",
  size = "sm",
  className = "",
  iconOnly = false,
  ariaLabel,
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef(null);

  useEffect(() => () => clearTimeout(timer.current), []);

  const handlePress = async () => {
    const ok = await copyText(text, onManual);
    if (!ok) return;
    setCopied(true);
    onCopied?.();
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 1600);
  };

  return (
    <Button
      aria-label={ariaLabel || (copied ? copiedLabel : label)}
      className={`copy-button ${className}`.trim()}
      data-copied={copied ? "true" : undefined}
      isIconOnly={iconOnly}
      size={size}
      variant={copied ? "tertiary" : variant}
      onPress={handlePress}
    >
      {copied ? <CheckIcon size={16} /> : <CopyIcon size={16} />}
      {!iconOnly && <span>{copied ? copiedLabel : label}</span>}
    </Button>
  );
}

export function ThemeToggle() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains("dark"));

  const toggle = () => {
    const next = !dark;
    const root = document.documentElement;
    root.classList.toggle("dark", next);
    root.classList.toggle("light", !next);
    root.dataset.theme = next ? "dark" : "light";
    try {
      localStorage.setItem("prompt-library:theme", next ? "dark" : "light");
    } catch {
      /* storage may be unavailable */
    }
    setDark(next);
  };

  return (
    <Tooltip delay={500}>
      <Button
        isIconOnly
        aria-label={dark ? "切换到浅色模式" : "切换到深色模式"}
        className="pl-icon-btn"
        size="sm"
        variant="ghost"
        onPress={toggle}
      >
        {dark ? <SunIcon size={18} /> : <MoonIcon size={18} />}
      </Button>
      <Tooltip.Content>{dark ? "浅色模式" : "深色模式"}</Tooltip.Content>
    </Tooltip>
  );
}

export function EmptyState({ icon, title, description, children, className = "" }) {
  return (
    <div className={`pl-empty ${className}`}>
      {icon ? <div className="pl-empty-mark">{icon}</div> : null}
      <div className="space-y-1.5">
        <h2 className="pl-empty-title">{title}</h2>
        {description ? <p className="pl-empty-desc">{description}</p> : null}
      </div>
      {children ? <div className="pl-empty-actions">{children}</div> : null}
    </div>
  );
}

export function TagPill({ children }) {
  return <span className="pl-tag">{children}</span>;
}

export function SpinnerBlock({ label = "正在载入…" }) {
  return (
    <div className="pl-spinner">
      <span className="pl-spinner-ring" />
      {label}
    </div>
  );
}
