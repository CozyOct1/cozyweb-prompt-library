import { useEffect, useRef, useState } from "react";
import { Button, Chip, Tooltip } from "@heroui/react";
import { CheckIcon, CopyIcon, MoonIcon, SunIcon } from "../icons.jsx";
import { copyText, types } from "../lib.js";

const typeColors = { prompt: "accent", skill: "success", mcp: "warning" };

export function TypeMark({ type, size = 38 }) {
  return (
    <span className="type-mark" data-type={type} style={{ width: size, height: size }}>
      <TypeGlyph type={type} />
    </span>
  );
}

export function TypeGlyph({ type, size = 18 }) {
  const icons = {
    prompt: (
      <path d="M8 4H5v16h3M16 4h3v16h-3M10 12h4M12 10v4" />
    ),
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
      strokeWidth="1.7"
      viewBox="0 0 24 24"
      width={size}
    >
      {icons[type] || icons.prompt}
    </svg>
  );
}

export function TypeChip({ type, size = "sm" }) {
  return (
    <Chip color={typeColors[type] || "default"} size={size} variant="soft">
      <Chip.Label translate="no">{types[type] || type}</Chip.Label>
    </Chip>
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
  className,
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
      className={className}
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
      <Button isIconOnly aria-label={dark ? "切换到浅色模式" : "切换到深色模式"} size="sm" variant="ghost" onPress={toggle}>
        {dark ? <SunIcon size={18} /> : <MoonIcon size={18} />}
      </Button>
      <Tooltip.Content>{dark ? "浅色模式" : "深色模式"}</Tooltip.Content>
    </Tooltip>
  );
}

export function EmptyState({ icon, title, description, children, className = "" }) {
  return (
    <div className={`flex flex-col items-center justify-center gap-4 px-6 py-16 text-center ${className}`}>
      {icon ? (
        <div className="grid size-16 place-items-center rounded-2xl bg-surface-secondary text-muted">{icon}</div>
      ) : null}
      <div className="space-y-1.5">
        <h2 className="text-lg font-semibold tracking-tight text-foreground">{title}</h2>
        {description ? <p className="max-w-sm text-sm text-muted">{description}</p> : null}
      </div>
      {children}
    </div>
  );
}

export function TagPill({ children, ...props }) {
  return (
    <Chip size="sm" variant="soft" {...props}>
      <Chip.Label>{children}</Chip.Label>
    </Chip>
  );
}

export function SpinnerBlock({ label = "正在载入…" }) {
  return (
    <div className="flex items-center justify-center gap-3 py-14 text-sm text-muted">
      <span className="inline-block size-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
      {label}
    </div>
  );
}
