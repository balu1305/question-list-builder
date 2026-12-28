import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, Copy, X } from 'lucide-react';
import { Button, type ButtonProps } from './Button';

type CopyState = 'idle' | 'copied' | 'failed';

async function writeToClipboard(value: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    // Fall through to the legacy path (e.g. insecure context or denied permission).
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = value;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export interface CopyButtonProps {
  value: string;
  label?: string;
  copiedLabel?: string;
  failedLabel?: string;
  variant?: ButtonProps['variant'];
  size?: ButtonProps['size'];
  className?: string;
  iconOnly?: boolean;
  ariaLabel?: string;
  disabled?: boolean;
  /** Custom icon shown in the idle state (defaults to the copy icon). */
  icon?: ReactNode;
}

/** Copy-to-clipboard button with "Copied!" confirmation and a fallback path. */
export function CopyButton({
  value,
  label = 'Copy',
  copiedLabel = 'Copied!',
  failedLabel = 'Copy failed',
  variant = 'secondary',
  size = 'md',
  className,
  iconOnly = false,
  ariaLabel,
  disabled = false,
  icon: idleIcon,
}: CopyButtonProps) {
  const [state, setState] = useState<CopyState>('idle');
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    [],
  );

  const handleCopy = async () => {
    const ok = await writeToClipboard(value);
    setState(ok ? 'copied' : 'failed');
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setState('idle'), 2000);
  };

  const icon =
    state === 'copied' ? (
      <Check className="h-4 w-4" aria-hidden="true" />
    ) : state === 'failed' ? (
      <X className="h-4 w-4" aria-hidden="true" />
    ) : (
      idleIcon ?? <Copy className="h-4 w-4" aria-hidden="true" />
    );

  const text =
    state === 'copied' ? copiedLabel : state === 'failed' ? failedLabel : label;

  return (
    <Button
      variant={variant}
      size={size}
      onClick={() => void handleCopy()}
      leftIcon={icon}
      className={className}
      aria-label={iconOnly ? (ariaLabel ?? label) : undefined}
      disabled={disabled || !value}
    >
      {iconOnly ? <span className="sr-only">{text}</span> : text}
    </Button>
  );
}
