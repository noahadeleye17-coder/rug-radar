import { useEffect, useState } from "react";
import { Home } from "./pages/Home.tsx";
import { Pool } from "./pages/Pool.tsx";
import { TrackRecord } from "./pages/TrackRecord.tsx";

export const navigate = (to: string) => {
  history.pushState(null, "", to);
  window.dispatchEvent(new PopStateEvent("popstate"));
  window.scrollTo(0, 0);
};

export default function App() {
  const [path, setPath] = useState(location.pathname);
  useEffect(() => {
    const on = () => setPath(location.pathname);
    window.addEventListener("popstate", on);
    return () => window.removeEventListener("popstate", on);
  }, []);
  const pool = path.match(/^\/pool\/([1-9A-HJ-NP-Za-km-z]{32,44})\/?$/);
  if (pool) return <Pool address={pool[1]} />;
  if (/^\/track-record\/?$/.test(path)) return <TrackRecord />;
  return <Home />;
}
