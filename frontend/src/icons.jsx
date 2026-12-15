import {
  ArrowLeft as LucideArrowLeft,
  Box as LucideBox,
  Cable as LucideCable,
  Check as LucideCheck,
  Copy as LucideCopy,
  Ellipsis as LucideEllipsis,
  Eye as LucideEye,
  EyeOff as LucideEyeOff,
  Image as LucideImage,
  Keyboard as LucideKeyboard,
  LayoutGrid as LucideLayoutGrid,
  Lock as LucideLock,
  LogOut as LucideLogOut,
  Maximize2 as LucideMaximize2,
  Merge as LucideMerge,
  MessageSquareText as LucideMessageSquareText,
  Moon as LucideMoon,
  PencilLine as LucidePencilLine,
  Pin as LucidePin,
  Plus as LucidePlus,
  RefreshCw as LucideRefreshCw,
  RotateCcw as LucideRotateCcw,
  Search as LucideSearch,
  Sparkles as LucideSparkles,
  Sun as LucideSun,
  Tag as LucideTag,
  Trash2 as LucideTrash2,
  Upload as LucideUpload,
  User as LucideUser,
  X as LucideX,
} from "lucide-react";

function createIcon(Component, defaultStrokeWidth = 1.7) {
  return function Icon({ size = 18, className, strokeWidth, ...props }) {
    return (
      <Component
        aria-hidden="true"
        className={className}
        size={size}
        strokeWidth={strokeWidth ?? defaultStrokeWidth}
        {...props}
      />
    );
  };
}

export const GridIcon = createIcon(LucideLayoutGrid);
export const PromptIcon = createIcon(LucideMessageSquareText);
export const SkillIcon = createIcon(LucideBox);
export const McpIcon = createIcon(LucideCable);
export const SearchIcon = createIcon(LucideSearch);
export const PlusIcon = createIcon(LucidePlus, 2);
export const MoreIcon = createIcon(LucideEllipsis, 2);
export const EditIcon = createIcon(LucidePencilLine);
export const CopyIcon = createIcon(LucideCopy);
export const TrashIcon = createIcon(LucideTrash2);
export const TagIcon = createIcon(LucideTag);
export const RefreshIcon = createIcon(LucideRefreshCw);
export const SignOutIcon = createIcon(LucideLogOut);
export const KeyboardIcon = createIcon(LucideKeyboard);
export const ExpandIcon = createIcon(LucideMaximize2);
export const CloseIcon = createIcon(LucideX, 1.9);
export const CheckIcon = createIcon(LucideCheck, 1.9);
export const SunIcon = createIcon(LucideSun);
export const MoonIcon = createIcon(LucideMoon);
export const ArrowLeftIcon = createIcon(LucideArrowLeft, 1.9);
export const ImageIcon = createIcon(LucideImage);
export const UploadIcon = createIcon(LucideUpload);
export const SparklesIcon = createIcon(LucideSparkles);
export const RestoreIcon = createIcon(LucideRotateCcw);
export const MergeIcon = createIcon(LucideMerge);
export const EyeIcon = createIcon(LucideEye);
export const EyeOffIcon = createIcon(LucideEyeOff);
export const LockIcon = createIcon(LucideLock);
export const UserIcon = createIcon(LucideUser);

const PinBase = createIcon(LucidePin);

export function PinIcon({ filled = false, ...props }) {
  return (
    <PinBase
      fill={filled ? "currentColor" : "none"}
      fillOpacity={filled ? 0.16 : 0}
      {...props}
    />
  );
}
