import { useEffect, useRef, useState } from "react";
import { Button, Tooltip } from "@heroui/react";
import {
  CheckIcon,
  CopyIcon,
  McpIcon,
  MoonIcon,
  PromptIcon,
  SkillIcon,
  SunIcon,
} from "../icons.jsx";
import { copyText, types } from "../lib.js";

export function TypeMark({ type, size = 34 }) {
  return (
    <span className="type-mark" data-type={type} style={{ width: size, height: size }}>
      <TypeGlyph type={type} size={Math.round(size * 0.5)} />
    </span>
  );
}

export function TypeGlyph({ type, size = 18 }) {
  const Icon = { prompt: PromptIcon, skill: SkillIcon, mcp: McpIcon }[type] || PromptIcon;
  return <Icon size={size} strokeWidth={1.6} />;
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
