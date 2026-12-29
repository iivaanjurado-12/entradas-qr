import { Ban, Check, Mail, MailCheck, TriangleAlert } from 'lucide-react';

const ICON = { in: Check, sent: MailCheck, err: TriangleAlert, off: Ban } as const;

/** Estado de una entrada: icono y texto. */
export default function Status({ cls, label }: { cls: string; label: string }) {
  const I = cls === 'none' ? null : (ICON[cls as keyof typeof ICON] ?? Mail);
  return <span className={`st ${cls}`}>{I && <I />}{label}</span>;
}
