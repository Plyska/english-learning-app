import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { m, useReducedMotion } from "framer-motion";
import { ChevronRight, Menu, Moon, NotebookTabs, Sun } from "lucide-react";
import {
  navigation,
  modules,
  overview,
  progress,
  settings,
} from "@/shared/config/sections";
import { Drawer } from "@/shared/ui/dialogs";

function Navigation({ close }: { close?: () => void }) {
  function item({ path, title, icon: Icon }: (typeof navigation)[number]) {
    return (
      <NavLink
        key={path}
        end={path === "/"}
        to={path}
        onClick={close}
        className={({ isActive }) =>
          isActive ? "nav-item active" : "nav-item"
        }
      >
        <Icon size={18} />
        {title}
      </NavLink>
    );
  }
  return (
    <nav aria-label="Основна навігація" className="navigation">
      {item(overview)}
      <p className="nav-label">Навчання</p>
      {modules.map(item)}
      <div className="nav-foot">
        {item(progress)}
        {item(settings)}
      </div>
    </nav>
  );
}
export function AppShell({
  dark,
  toggleTheme,
}: {
  dark: boolean;
  toggleTheme: () => void;
}) {
  const { pathname } = useLocation();
  const reduceMotion = useReducedMotion();
  const pageKey = pathname.startsWith("/songs/") ? "/songs/detail" : pathname;
  const [open, setOpen] = useState(false);
  const main = useRef<HTMLElement>(null);
  const previous = useRef(pathname);
  const title =
    navigation.find(
      (section) =>
        section.path === pathname ||
        (section.path !== "/" && pathname.startsWith(section.path + "/")),
    )?.title ?? (pathname.startsWith("/study/") ? "Повторення" : "Сторінка");
  useEffect(() => {
    document.title = title + " · Англійська";
    if (previous.current !== pathname) {
      main.current?.focus({ preventScroll: true });
      window.scrollTo(0, 0);
      previous.current = pathname;
    }
  }, [pathname, title]);
  const brand = (
    <Link className="brand" to="/">
      <span className="brand-mark">
        <NotebookTabs size={22} />
      </span>
      Англійська
    </Link>
  );
  return (
    <div className="shell">
      <aside className="sidebar">
        {brand}
        <Navigation />
      </aside>
      <div className="workspace">
        <header className="toolbar">
          <div className="mobile-menu">
            <Drawer
              open={open}
              onOpenChange={setOpen}
              title="Навігація"
              trigger={
                <button className="icon-button" aria-label="Відкрити меню">
                  <Menu size={21} />
                </button>
              }
            >
              <Navigation close={() => setOpen(false)} />
            </Drawer>
          </div>
          <div className="breadcrumb">
            <span>Мій простір</span>
            <ChevronRight size={14} />
            <strong>{title}</strong>
          </div>
          <button
            type="button"
            onClick={toggleTheme}
            className="icon-button theme-toggle"
            aria-label={dark ? "Увімкнути світлу тему" : "Увімкнути темну тему"}
          >
            {dark ? <Sun size={18} /> : <Moon size={18} />}
          </button>
        </header>
        <main tabIndex={-1} ref={main} id="workspace" className="page">
          <m.div
            key={pageKey}
            initial={reduceMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{
              duration: reduceMotion ? 0 : 0.8,
              ease: [0.22, 1, 0.36, 1],
            }}
          >
            <Outlet />
          </m.div>
        </main>
      </div>
    </div>
  );
}
