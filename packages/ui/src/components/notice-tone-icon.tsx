import { CircleAlert, TriangleAlert } from 'lucide-react';

/**
 * The icon that goes with a warning or a destructive notice, so the tone never rests on colour alone. Hidden from
 * a screen reader: the words say the same thing. A success notice has no icon.
 */
export function NoticeToneIcon({ tone }: { readonly tone: 'warning' | 'destructive' }) {
  const Icon = tone === 'warning' ? TriangleAlert : CircleAlert;
  return <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />;
}
