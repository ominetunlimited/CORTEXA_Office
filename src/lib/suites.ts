import { BACKEND_MODE } from './supabase';

/* Design Direction 03 added several suites that keep their records in this browser only:
   office chat, filing folders and file jackets, legal hold and disposal certificates, access
   tokens, staff invite links, organisation branding, extended finance records, report schemas,
   public verification and the Ominet Admin Centre. Some of them also start with sample records.

   In the demonstration they are all on. On a live workspace they stay off, because a record that
   only one browser can see is not an institutional record. A preview deployment can switch them
   on for review with VITE_LOCAL_SUITES=true. Each one moves to live once it is server-backed. */
export const LOCAL_SUITES: boolean = !BACKEND_MODE || import.meta.env.VITE_LOCAL_SUITES === 'true';
