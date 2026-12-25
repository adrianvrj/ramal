import { useEffect } from "react";
import { Footer } from "./components/Footer";
import { Home } from "./components/Home";
import { Mark } from "./components/ui";
import { hasSession } from "./lib/session";

/** The public website. The product itself is a separate page, at /app/. */
export default function Site() {
  const signedIn = hasSession();
  // The sections don't exist yet when the browser first looks for the hash.
  useEffect(() => document.getElementById(location.hash.slice(1))?.scrollIntoView(), []);
  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header className="topbar">
        <div className="wrap">
          <a className="logo" href="/" aria-label="Ramal home">
            <Mark />
            Ramal
          </a>
          <nav aria-label="Main">
            <a href="#how">How it works</a>
            <a href="#pricing">Pricing</a>
            <a href="#developers">Developers</a>
          </nav>
          <a className="btn small primary" href="/app/">
            {signedIn ? "Open dashboard" : "Sign in"}
          </a>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="home">
        <Home onUse={(percents) => location.assign(`/app/#/create/${percents.join("-")}`)} />
      </main>
      <Footer signedIn={signedIn} />
    </>
  );
}
