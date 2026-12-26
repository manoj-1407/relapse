/** Tiny event bus so any component can open the command palette without importing it. */
export const PALETTE_EVENT = 'relapse:palette'

export function openPalette(): void {
  window.dispatchEvent(new Event(PALETTE_EVENT))
}
