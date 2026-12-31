import React from 'react';
import { OminetIcon, type OminetIconVariant, type OminetIconState } from './OminetIcon';
import type { OminetIconName } from './ominet-icons-data';

/* ==========================================================================
   CORTEXA OFFICE — UNIFIED OMINET DIGITAL ICON SYSTEM
   Every icon delegates to the canonical Ominet Digital Universal Icon System
   (24x24 optical grid, 1.75 stroke, outline / solid / branded variants).
   All legacy exported `Ic*` names remain identical for seamless main-repo drop-in.
   ========================================================================== */

export { OminetIcon, type OminetIconVariant, type OminetIconState, type OminetIconName };

export type IcProps = {
  size?: number;
  className?: string;
  sw?: number;
  variant?: OminetIconVariant;
  state?: OminetIconState;
  title?: string;
};

function bind(name: OminetIconName, defaultVariant: OminetIconVariant = 'outline') {
  return function BoundIcon({ size = 18, className, sw, variant = defaultVariant, state, title }: IcProps) {
    return (
      <OminetIcon
        name={name}
        size={size}
        strokeWidth={sw}
        variant={variant}
        state={state}
        title={title}
        className={className}
      />
    );
  };
}

/* Primary & Workspace Navigation */
export const IcHome = bind('home');
export const IcGrid = bind('dashboard');
export const IcRegistry = bind('registry');
export const IcEnvelope = bind('email');
export const IcMail = bind('email');
export const IcSeal = bind('certificate');
export const IcStamp = bind('stamp');
export const IcFile = bind('document');
export const IcPdf = bind('pdf');
export const IcSheet = bind('sheet');
export const IcUsers = bind('group');
export const IcCheckSquare = bind('tasks');
export const IcCalendar = bind('calendar');
export const IcBook = bind('book');
export const IcColumns = bind('organisation');
export const IcChart = bind('analytics');
export const IcArchive = bind('archive');
export const IcShield = bind('trustcentre');
export const IcBell = bind('notification');
export const IcSearch = bind('search');
export const IcPlus = bind('plus');
export const IcX = bind('close');
export const IcChevD = bind('chevrondown');
export const IcChevL = bind('chevronleft');
export const IcChevR = bind('chevronright');
export const IcArrowLeft = bind('arrowleft');
export const IcArrowRight = bind('arrowright');
export const IcClock = bind('clock');
export const IcAlert = bind('warning');
export const IcCheck = bind('check');
export const IcDownload = bind('download');
export const IcUpload = bind('upload');
export const IcEye = bind('insightful');
export const IcLink = bind('connect');
export const IcFilter = bind('filter');
export const IcFilters = bind('sliders');
export const IcPin = bind('pin');
export const IcSend = bind('send');
export const IcPaperclip = bind('attachment');
export const IcSpark = bind('aitools');
export const IcLogout = bind('login');
export const IcSidebar = bind('sidebar');
export const IcMenu = bind('menu');
export const IcEdit = bind('edit');
export const IcHistory = bind('history');
export const IcRestore = bind('history');
export const IcLock = bind('privacy');
export const IcScan = bind('scan');
export const IcInbox = bind('inbox');
export const IcBranch = bind('workflow');
export const IcFlag = bind('flag');
export const IcFingerprint = bind('fingerprint');
export const IcPrinter = bind('printer');
export const IcCamera = bind('camera');
export const IcCrop = bind('crop');
export const IcRotateCw = bind('rotatecw');
export const IcRotateCcw = bind('rotateccw');
export const IcPageSize = bind('pagesize');
export const IcTrash = bind('delete');
export const IcRetake = bind('retake');
export const IcFlipH = bind('fliph');
export const IcFlipV = bind('flipv');
export const IcBolt = bind('zap');

/* 22nd-Century Work Mode & Office Schema Icons */
export const IcHybrid = bind('hybrid');
export const IcRemote = bind('remote');
export const IcOffline = bind('offline');
export const IcCloud = bind('cloud');
export const IcGov = bind('bank');
export const IcCollab = bind('collabhub');
export const IcDecision = bind('decision');
export const IcApproval = bind('approval');
export const IcNetwork = bind('network');
export const IcSettings = bind('settings');
export const IcLightMode = bind('lightmode');
export const IcDarkMode = bind('darkmode');
export const IcVerified = bind('verified');
export const IcInfo = bind('info');
export const IcCopy = bind('copy');
export const IcSliders = bind('sliders');

/* Communication, Reactions & Access Governance */
export const IcChat = bind('comment');
export const IcReply = bind('reply');
export const IcBookmark = bind('bookmark');
export const IcLike = bind('like');
export const IcTrust = bind('trustworthy');
export const IcCelebrate = bind('celebrate');
export const IcSupport = bind('support');
export const IcShare = bind('share');
export const IcUserRemove = bind('personblock');
export const IcCall = bind('call');
export const IcVideoCall = bind('videocall');
export const IcMoreVert = bind('morevertical');

/* Brand Orbital Seal (preserves official circular geometry) */
export function CortexaSeal({ size = 34, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="cx-seal-g" x1="4" y1="4" x2="36" y2="36" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#05E1F7" />
          <stop offset="0.52" stopColor="#2B58E8" />
          <stop offset="1" stopColor="#8E0FEF" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="36" height="36" rx="11" fill="url(#cx-seal-g)" fillOpacity="0.16" />
      <circle cx="20" cy="20" r="12.5" fill="none" stroke="url(#cx-seal-g)" strokeWidth="1.25" strokeDasharray="4 2.5" opacity="0.88" />
      <circle cx="20" cy="20" r="8.2" fill="none" stroke="currentColor" strokeWidth="0.9" opacity="0.45" />
      <path d="M25.2 14.8a7.4 7.4 0 1 0 0 10.4" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
      <circle cx="26.5" cy="13.5" r="2" fill="#05E1F7" />
    </svg>
  );
}
