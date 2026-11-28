// The browser sizes the suite runs at. One module, imported by the config and the journeys,
// so a size is never written twice.

export const DESKTOP_VIEWPORT = { width: 1280, height: 800 } as const;
export const PHONE_VIEWPORT = { width: 360, height: 800 } as const;
export const PHONE_WIDTH = PHONE_VIEWPORT.width;
