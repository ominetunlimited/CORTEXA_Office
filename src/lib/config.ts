/* Runtime feature configuration (build-time, from Vite env).
   DEMO_MODE keeps the browser-only demonstration behaviour: one-click demo
   sign-in, on-screen verification codes and the seeded demo tenant. It is ON
   by default until the server-backed authentication of Phase 1 replaces it.
   Set VITE_DEMO_MODE=false on any deployment that must not expose demo
   shortcuts. Note: this is a convenience gate for a client-only app and is
   NOT a security boundary; real protection arrives with server-side auth. */
export const DEMO_MODE: boolean = import.meta.env.VITE_DEMO_MODE !== 'false';
