function Icon({ children, size = 18, className, strokeWidth = 1.7 }) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="none"
      height={size}
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={strokeWidth}
      viewBox="0 0 24 24"
      width={size}
    >
      {children}
    </svg>
  );
}

export function GridIcon(props) {
  return (
    <Icon {...props}>
      <rect height="6" rx="1.4" width="6" x="4" y="4" />
      <rect height="6" rx="1.4" width="6" x="14" y="4" />
      <rect height="6" rx="1.4" width="6" x="4" y="14" />
      <rect height="6" rx="1.4" width="6" x="14" y="14" />
    </Icon>
  );
}

export function PromptIcon(props) {
  return (
    <Icon {...props}>
      <path d="M8 4H5v16h3M16 4h3v16h-3M10 12h4M12 10v4" />
    </Icon>
  );
}

export function SkillIcon(props) {
  return (
    <Icon {...props}>
      <path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Zm-8 4.5 8 4.5 8-4.5M12 12v9M8 5.25l8 4.5" />
    </Icon>
  );
}

export function McpIcon(props) {
  return (
    <Icon {...props}>
      <path d="M10 13.9l4-3.8m-6.6 2-2 2a3.3 3.3 0 0 0 4.7 4.7l2-2m-.2-9.6 2-2a3.3 3.3 0 1 1 4.7 4.7l-2 2" />
    </Icon>
  );
}

export function SearchIcon(props) {
  return (
    <Icon {...props}>
      <circle cx="10.7" cy="10.7" r="5.6" />
      <path d="m15 15 4 4" />
    </Icon>
  );
}

export function PlusIcon(props) {
  return (
    <Icon {...props} strokeWidth={2}>
      <path d="M12 5v14M5 12h14" />
    </Icon>
  );
}

export function MoreIcon(props) {
  return (
    <Icon {...props} strokeWidth={2.4}>
      <circle cx="5" cy="12" fill="currentColor" r="1.1" stroke="none" />
      <circle cx="12" cy="12" fill="currentColor" r="1.1" stroke="none" />
      <circle cx="19" cy="12" fill="currentColor" r="1.1" stroke="none" />
    </Icon>
  );
}

export function EditIcon(props) {
  return (
    <Icon {...props}>
      <path d="m14 6 4 4M5 19l1-5L16 4a1.5 1.5 0 0 1 2 0l2 2a1.5 1.5 0 0 1 0 2L10 18l-5 1Z" />
    </Icon>
  );
}

export function CopyIcon(props) {
  return (
    <Icon {...props}>
      <rect height="12" rx="2" width="12" x="8" y="8" />
      <path d="M16 5a2 2 0 0 0-2-1H6a2 2 0 0 0-2 2v8a2 2 0 0 0 1 2" />
    </Icon>
  );
}

export function TrashIcon(props) {
  return (
    <Icon {...props}>
      <path d="M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13m-6 3v6m2-6v6" />
    </Icon>
  );
}

export function TagIcon(props) {
  return (
    <Icon {...props}>
      <path d="M12 4h7v7l-8 8-7-7 8-8Z" />
      <circle cx="15.5" cy="7.5" fill="currentColor" r="1" stroke="none" />
    </Icon>
  );
}

export function RefreshIcon(props) {
  return (
    <Icon {...props}>
      <path d="M19 10A7 7 0 1 0 19 14m0-9v5h-5" />
    </Icon>
  );
}

export function SignOutIcon(props) {
  return (
    <Icon {...props}>
      <path d="M10 5H5v14h5m-1-7h10m-4-4 4 4-4 4" />
    </Icon>
  );
}

export function PinIcon({ filled = false, ...props }) {
  return (
    <Icon {...props}>
      <path
        d="M9 4h6l-1 5 3 3v2H7v-2l3-3-1-5Zm3 10v6"
        fill={filled ? "currentColor" : "none"}
        fillOpacity={filled ? 0.16 : 0}
      />
    </Icon>
  );
}

export function KeyboardIcon(props) {
  return (
    <Icon {...props}>
      <rect height="12" rx="2" width="18" x="3" y="6" />
      <path d="M7 10h.1m4.9 0h.1m4.9 0h.1M7 14h.1m2.9 0h4m3 0h.1" />
    </Icon>
  );
}

export function ExpandIcon(props) {
  return (
    <Icon {...props}>
      <path d="M14 5h5v5m0-5-6 6M10 19H5v-5m0 5 6-6" />
    </Icon>
  );
}

export function CloseIcon(props) {
  return (
    <Icon {...props} strokeWidth={1.9}>
      <path d="m7 7 10 10M17 7 7 17" />
    </Icon>
  );
}

export function CheckIcon(props) {
  return (
    <Icon {...props} strokeWidth={1.9}>
      <path d="m5 12 4 4L19 6" />
    </Icon>
  );
}

export function SunIcon(props) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </Icon>
  );
}

export function MoonIcon(props) {
  return (
    <Icon {...props}>
      <path d="M20 14.5A8 8 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5Z" />
    </Icon>
  );
}

export function ChevronDownIcon(props) {
  return (
    <Icon {...props} strokeWidth={1.9}>
      <path d="m6 9 6 6 6-6" />
    </Icon>
  );
}

export function ArrowLeftIcon(props) {
  return (
    <Icon {...props} strokeWidth={1.9}>
      <path d="M19 12H5m6-6-6 6 6 6" />
    </Icon>
  );
}

export function ImageIcon(props) {
  return (
    <Icon {...props}>
      <rect height="16" rx="2" width="18" x="3" y="4" />
      <circle cx="8.5" cy="9.5" r="1.5" />
      <path d="m21 15-4.5-4.5L7 20" />
    </Icon>
  );
}

export function UploadIcon(props) {
  return (
    <Icon {...props}>
      <path d="M12 16V4m-5 5 5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />
    </Icon>
  );
}

export function SparklesIcon(props) {
  return (
    <Icon {...props}>
      <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3ZM19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15Z" />
    </Icon>
  );
}

export function RestoreIcon(props) {
  return (
    <Icon {...props}>
      <path d="M4 10a8 8 0 1 1 2 5.3M4 5v5h5" />
    </Icon>
  );
}

export function MergeIcon(props) {
  return (
    <Icon {...props}>
      <path d="M6 4v5a4 4 0 0 0 4 4h8m0 0-3-3m3 3-3 3M6 20v-5" />
    </Icon>
  );
}

export function DownloadIcon(props) {
  return (
    <Icon {...props}>
      <path d="M12 4v12m-5-5 5 5 5-5M4 20h16" />
    </Icon>
  );
}

export function EyeIcon(props) {
  return (
    <Icon {...props}>
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="2.6" />
    </Icon>
  );
}

export function EyeOffIcon(props) {
  return (
    <Icon {...props}>
      <path d="M4 4l16 16M10 10a3 3 0 0 0 4 4M9.5 5.8A10.6 10.6 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-3 3.8M6.2 7.3A17 17 0 0 0 2.5 12S6 18.5 12 18.5a10 10 0 0 0 3.6-.7" />
    </Icon>
  );
}

export function BookIcon(props) {
  return (
    <Icon {...props}>
      <path d="M4 5a2 2 0 0 1 2-2h5v17H6a2 2 0 0 0-2 2V5Zm16 0a2 2 0 0 0-2-2h-5v17h5a2 2 0 0 1 2 2V5Z" />
    </Icon>
  );
}

export function LockIcon(props) {
  return (
    <Icon {...props}>
      <rect height="10" rx="2" width="14" x="5" y="11" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </Icon>
  );
}

export function UserIcon(props) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="8" r="3.5" />
      <path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
    </Icon>
  );
}

export function CommandIcon(props) {
  return (
    <Icon {...props}>
      <path d="M9 6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3V6Z" />
    </Icon>
  );
}
