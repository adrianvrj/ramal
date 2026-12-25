// Brand colours that are drawn from code. The same values are tokens in styles.css.
export const COBALT = "#1a44f2";
export const CORAL = "#ff5a36";
export const SKY = "#6fb1ff";
export const MINT = "#16c2a3";
export const AMBER = "#ffab1a"; // Only for Ramal's fee.

const PEOPLE = [COBALT, CORAL, SKY, MINT, "#8a6bff", "#ff9fb2", "#0b1638", "#b8d432"];
/** Colour of the person at position i of a split. */
export const colorOf = (i: number) => PEOPLE[i % PEOPLE.length];
