import { useEffect, useState } from "react";
import { localTodayKey } from "./dateUtils";

/** Keeps local-date consumers correct across midnight and tab focus changes. */
export function useLocalTodayKey(): string {
  const [today, setToday] = useState(localTodayKey);

  useEffect(() => {
    let timer = 0;
    const refresh = () => setToday(localTodayKey());
    const scheduleMidnightRefresh = () => {
      const now = new Date();
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      timer = window.setTimeout(() => {
        refresh();
        scheduleMidnightRefresh();
      }, Math.max(1, midnight.getTime() - now.getTime() + 25));
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") refresh();
    };

    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", onVisibilityChange);
    scheduleMidnightRefresh();
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.clearTimeout(timer);
    };
  }, []);

  return today;
}
