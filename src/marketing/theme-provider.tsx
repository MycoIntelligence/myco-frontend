"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

export type MycoTheme = "dark" | "light";

export const THEME_STORAGE_KEY = "myco_theme_v1";

export const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem("${THEME_STORAGE_KEY}");var theme=(t==="light"||t==="dark")?t:"light";var r=document.documentElement;if(r){r.setAttribute("data-theme",theme);r.style.colorScheme=theme;}var m=document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute("content",theme==="dark"?"#090a0c":"#f5f7fa");}catch(e){}})();`;

type ThemeContextValue = {
  theme: MycoTheme;
  mounted: boolean;
  applyTheme: (next: MycoTheme) => void;
};

const ThemeContext = createContext<ThemeContextValue>({
  theme: "dark",
  mounted: false,
  applyTheme: () => {},
});

function syncDomTheme(next: MycoTheme) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (!root) return;
  root.setAttribute("data-theme", next);
  root.style.colorScheme = next;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute("content", next === "light" ? "#f5f7fa" : "#090a0c");
  }
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, next);
  } catch {
    // Ignore storage restrictions
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<MycoTheme>("light");
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const attr = document.documentElement.getAttribute("data-theme");
    if (attr === "light" || attr === "dark") {
      setTheme(attr);
    }
    setMounted(true);
  }, []);

  const applyTheme = useCallback((next: MycoTheme) => {
    syncDomTheme(next);
    setTheme(next);
  }, []);

  return (
    <ThemeContext.Provider value={{ theme, mounted, applyTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
