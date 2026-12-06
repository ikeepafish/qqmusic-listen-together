import { StrictMode, useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { CaramelMount } from "../components/ui/caramel.tsx";
import { AuthView } from "../components/una-aure/auth-view.tsx";
import { _resetEngineForTest, setOnUnauthorized } from "../components/una-aure/engine.ts";
import { UnaEngineHost } from "../components/una-aure/engine-host.tsx";
import { getUaNight } from "../components/una-aure/night.ts";
import { UnaAure } from "../components/una-aure/player.tsx";
import { getJson } from "../lib/client/api.ts";
import "../styles/globals.css";

// Sync initial night attribute before first paint
getUaNight();

function App() {
  const [auth, setAuth] = useState<{ loaded: boolean; initialized: boolean; authenticated: boolean }>({
    loaded: false,
    initialized: true,
    authenticated: false,
  });

  const checkAuth = useCallback(async () => {
    const r = await getJson<{ initialized: boolean; authenticated: boolean }>("/api/auth/status");
    if (r.ok && r.data) {
      setAuth({
        loaded: true,
        initialized: Boolean(r.data.initialized),
        authenticated: Boolean(r.data.authenticated),
      });
    } else {
      setAuth((prev) => ({ ...prev, loaded: true }));
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => void checkAuth(), 0);
    return () => window.clearTimeout(t);
  }, [checkAuth]);

  useEffect(() => {
    setOnUnauthorized(() => {
      _resetEngineForTest();
      void checkAuth();
    });
    return () => setOnUnauthorized(null);
  }, [checkAuth]);

  // Keep `--ua-cover` pinned to the tallest viewport height so keyboard toggles don't shrink fixed backdrops
  useEffect(() => {
    let tallest = window.innerHeight;
    const syncCover = () => {
      if (window.innerHeight > tallest) tallest = window.innerHeight;
      document.documentElement.style.setProperty("--ua-cover", `${tallest}px`);
    };
    syncCover();
    window.addEventListener("resize", syncCover);
    return () => window.removeEventListener("resize", syncCover);
  }, []);

  if (!auth.loaded) return null;

  return (
    <>
      <CaramelMount />
      {auth.authenticated ? (
        <>
          <UnaEngineHost />
          <UnaAure
            onLogout={() => {
              _resetEngineForTest();
              setAuth({ loaded: true, initialized: true, authenticated: false });
            }}
          />
        </>
      ) : (
        <AuthView
          initialized={auth.initialized}
          onAuthenticated={() => setAuth({ loaded: true, initialized: true, authenticated: true })}
        />
      )}
    </>
  );
}

const rootEl = document.getElementById("root");
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
