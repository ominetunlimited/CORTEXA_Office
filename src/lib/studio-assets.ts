/* ==========================================================================
   CORTEXA OFFICE — STATICALLY BUNDLED STUDIO & WALLPAPER IMAGES
   --------------------------------------------------------------------------
   Using static ES imports guarantees Vite bundles, hashes, and serves every
   image reliably in development, production/shared builds, offline PWA cache,
   and when migrated into CORTEXA_Office — no broken /src/assets/... paths.
   ========================================================================== */

import midnightGeometryImg from '../assets/images/lock_midnight_geometry_1798551104515.jpg';
import zenLibraryImg from '../assets/images/lock_zen_library_1798551105016.jpg';
import lagosSkylineImg from '../assets/images/lock_lagos_skyline_1798551105367.jpg';
import obsidianBoardroomImg from '../assets/images/lock_obsidian_boardroom_1798551105933.jpg';
import botanicalCourtyardImg from '../assets/images/lock_botanical_courtyard_1798551106000.jpg';
import quantumHorizonImg from '../assets/images/lock_quantum_horizon_1798551106661.jpg';
import orbitalEmblemImg from '../assets/images/graphic_orbital_emblem_1798548175799.jpg';
import civicWorkspaceImg from '../assets/images/hero_civic_workspace_1798548175454.jpg';
import hybridOfficeImg from '../assets/images/graphic_hybrid_office_1798548175213.jpg';
import govRegistryImg from '../assets/images/graphic_gov_registry_1798548175294.jpg';
import editorialAtriumImg from '../assets/images/signin_editorial_atrium_1798546616261.jpg';
import architectureOfficeImg from '../assets/images/hero_architecture_office_1798546615523.jpg';

export const STUDIO_ASSETS = {
  midnightGeometry: midnightGeometryImg,
  zenLibrary: zenLibraryImg,
  lagosSkyline: lagosSkylineImg,
  obsidianBoardroom: obsidianBoardroomImg,
  botanicalCourtyard: botanicalCourtyardImg,
  quantumHorizon: quantumHorizonImg,
  orbitalEmblem: orbitalEmblemImg,
  civicWorkspace: civicWorkspaceImg,
  hybridOffice: hybridOfficeImg,
  govRegistry: govRegistryImg,
  editorialAtrium: editorialAtriumImg,
  architectureOffice: architectureOfficeImg,
} as const;
