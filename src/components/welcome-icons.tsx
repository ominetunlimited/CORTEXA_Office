import React from 'react';
import { OminetIcon, type OminetIconVariant } from './OminetIcon';
import type { OminetIconName } from './ominet-icons-data';

/* Public Welcome page icons — unified on the Ominet Digital Universal Icon System. */
const mk = (name: OminetIconName, defaultVariant: OminetIconVariant = 'outline') =>
  function WelcomeIcon({ size = 20, variant = defaultVariant }: { size?: number; variant?: OminetIconVariant }) {
    return <OminetIcon name={name} size={size} variant={variant} />;
  };

export const IcFile = mk('document', 'branded');
export const IcStamp = mk('approval', 'branded');
export const IcBranch = mk('workflow', 'branded');
export const IcCheckSquare = mk('tasks', 'branded');
export const IcCalendar = mk('calendar', 'branded');
export const IcScan = mk('scan', 'branded');
export const IcArchive = mk('archive', 'branded');
export const IcChart = mk('analytics', 'branded');
export const IcHybrid = mk('hybrid', 'branded');
export const IcOffline = mk('offline', 'branded');
export const IcCollab = mk('collabhub', 'branded');
export const IcGov = mk('registry', 'branded');

export function IcArrowRightSafe() {
  return <OminetIcon name="arrowright" size={14} strokeWidth={2} />;
}
