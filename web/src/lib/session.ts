// Staying signed in. Only which wallet was used is stored.
export const SESSION_KEY = "ramal:session";
export const hasSession = () => localStorage.getItem(SESSION_KEY) !== null;
