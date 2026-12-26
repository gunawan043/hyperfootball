/**
 * Standard gamepad button edges. PS5: Cross=0, Circle=1, L1=4, R1=5,
 * D-pad up/right/down/left=12/15/13/14.
 * Pure and testable; no dependency on browser input APIs.
 */
export const MANAGEMENT_PAD_BUTTONS = Object.freeze({
  select: 0, back: 1, previousMenu: 4, nextMenu: 5,
  up: 12, down: 13, left: 14, right: 15,
});

export function gamepadEdges(buttons = [], previous = []) {
  const pressed = Array.from({ length: 16 }, (_, index) => Boolean(buttons[index]?.pressed ?? buttons[index]));
  const actions = Object.entries(MANAGEMENT_PAD_BUTTONS)
    .filter(([, index]) => pressed[index] && !previous[index])
    .map(([action]) => action);
  return { pressed, actions };
}

export function nextManagementMenu(menu, direction, menus) {
  const index = menus.indexOf(menu);
  if (index < 0 || !menus.length) return menu;
  return menus[(index + direction + menus.length) % menus.length];
}
