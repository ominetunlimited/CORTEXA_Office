# CORTEXA Office brand files

The approved transparent logo set. Use these files as supplied. Do not
stretch, rotate, recolour or add effects to them.

| File (in `svg/`) | Use |
| --- | --- |
| `cortexa-office-logo-horizontal-on-dark.svg` / `-on-light.svg` | App sidebar, sign-in page, headers |
| `cortexa-office-logo-stacked-on-dark.svg` / `-on-light.svg` | Tall, centred layouts |
| `cortexa-office-symbol-on-dark.svg` / `-on-light.svg` | Mobile top bar, small spaces, boot screen |
| `cortexa-office-favicon.svg` | Browser tab (also `/favicon.svg` and `/favicon.ico`) |

`png/` holds the favicon sizes. `public/icons/` holds the app icons referenced
by the web manifest. The two solid-tile icons (`apple-touch-icon.png`,
`icon-maskable-512.png`) are the official symbol centred on the brand navy
(#170F42), because iOS and maskable icons cannot be transparent.

In code, use `BrandHorizontal`, `BrandStacked`, `BrandSymbol` and
`BrandLockup` from `src/components/brand.tsx`; they choose the right file for
the surface (`onDark` or `onLight`).

The start-up animation (`src/components/Launch.tsx`) uses the approved
"Page riffle" design on every screen size.
