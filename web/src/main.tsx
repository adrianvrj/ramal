import { Buffer } from "buffer";
(globalThis as unknown as { Buffer: typeof Buffer }).Buffer = Buffer;

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import Site from "./Site";
import "./styles.css";

// Hosts that serve this page for /app: the app needs the slash.
if (location.pathname === "/app") location.replace(`/app/${location.hash}`);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Site />
  </StrictMode>,
);
