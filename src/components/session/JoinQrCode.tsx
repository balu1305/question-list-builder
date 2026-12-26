import { QRCodeSVG } from 'qrcode.react';
import { cn } from '@/lib/utils';

export interface JoinQrCodeProps {
  /** The join URL encoded in the QR code. */
  value: string;
  size?: number;
  title?: string;
  className?: string;
}

/** Printable, high-contrast QR code for the session join link. */
export function JoinQrCode({ value, size = 168, title, className }: JoinQrCodeProps) {
  return (
    <div
      className={cn(
        'inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white p-3 shadow-sm',
        className,
      )}
    >
      <QRCodeSVG
        value={value}
        size={size}
        level="M"
        marginSize={0}
        bgColor="#ffffff"
        fgColor="#0f172a"
        title={title ?? 'QR code to join the session'}
      />
    </div>
  );
}
