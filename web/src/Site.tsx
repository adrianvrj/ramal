import { Menu, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Footer } from "./components/Footer";
import { Home } from "./components/Home";
import { Mark } from "./components/ui";
import { hasSession } from "./lib/session";

/** The public website. The product itself is a separate page, at /app/. */
export default function Site() {
  const signedIn = hasSession();
  // The sections don't exist yet when the browser first looks for the hash.
  useEffect(() => document.getElementById(location.hash.slice(1))?.scrollIntoView(), []);
  // On phones the links live in a menu.
  const [open, setOpen] = useState(false);
  const bar = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      toggle.current?.focus();
    };
    const onPress = (e: PointerEvent) => {
      if (!bar.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPress);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPress);
    };
  }, [open]);
  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header className="topbar" ref={bar}>
        <div className="wrap">
          <a className="logo" href="/" aria-label="Ramal home">
            <Mark />
            Ramal
          </a>
          <nav id="menu" aria-label="Main" className={open ? "open" : undefined} onClick={() => setOpen(false)}>
            <a href="#how">How it works</a>
            <a href="#pricing">Pricing</a>
            <a href="#developers">Developers</a>
          </nav>
          <a className="btn small primary" href="/app/">
            {signedIn ? "Open dashboard" : "Sign in"}
          </a>
          <button ref={toggle} className="menu-toggle" aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} aria-controls="menu" onClick={() => setOpen(!open)}>
            {open ? <X size={24} aria-hidden /> : <Menu size={24} aria-hidden />}
          </button>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="home">
        <Home onUse={(percents) => location.assign(`/app/#/create/${percents.join("-")}`)} />
      </main>
      <Footer signedIn={signedIn} />
    </>
  );
}
