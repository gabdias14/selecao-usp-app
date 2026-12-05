import { useEffect } from "react";
import { useApi, type Me } from "./api.ts";
import { navigate, usePath } from "./router.ts";
import { cx, Spinner } from "./components/ui.tsx";
import { Login } from "./pages/Login.tsx";
import { Home } from "./pages/Home.tsx";
import { Trainings } from "./pages/Trainings.tsx";
import { TrainingDetail } from "./pages/TrainingDetail.tsx";
import { Finance } from "./pages/Finance.tsx";
import { AthleteAccount } from "./pages/AthleteAccount.tsx";
import { Admin } from "./pages/Admin.tsx";
import { AssetDetail, Patrimonio } from "./pages/Patrimonio.tsx";

const TABS = [
  { to: "/", label: "Início", icon: "M3 11l9-7 9 7v9a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1z" },
  { to: "/treinos", label: "Agenda", icon: "M8 2v4M16 2v4M3 9h18M5 5h14a2 2 0 012 2v12a2 2 0 01-2 2H5a2 2 0 01-2-2V7a2 2 0 012-2z" },
  { to: "/financeiro", label: "Financeiro", icon: "M12 1v22M17 5H9.5a3.5 3.5 0 000 7h5a3.5 3.5 0 010 7H6" },
  { to: "/patrimonio", label: "Patrimônio", icon: "M21 8l-9-5-9 5v8l9 5 9-5zM3 8l9 5 9-5M12 13v8" },
  { to: "/perfil", label: "Perfil", icon: "M20 21a8 8 0 10-16 0M12 11a4 4 0 100-8 4 4 0 000 8z" },
];

export function App() {
  const path = usePath();
  const me = useApi<Me>("/me");
  const { reload } = me;

  useEffect(() => {
    window.addEventListener("auth:expired", reload);
    return () => window.removeEventListener("auth:expired", reload);
  }, [reload]);

  if (me.loading) return <Spinner />;
  if (!me.data) return <Login onDone={reload} />;
  const user = me.data;

  let page;
  const training = path.match(/^\/treinos\/(\d+)$/);
  const athlete = path.match(/^\/atletas\/(\d+)$/);
  const asset = path.match(/^\/patrimonio\/(\d+)$/);
  if (training) page = <TrainingDetail id={Number(training[1])} me={user} />;
  else if (asset) page = <AssetDetail id={Number(asset[1])} me={user} />;
  else if (path.startsWith("/patrimonio")) page = <Patrimonio me={user} />;
  else if (athlete) page = <AthleteAccount id={Number(athlete[1])} me={user} />;
  else if (path.startsWith("/treinos")) page = <Trainings />;
  else if (path.startsWith("/financeiro")) page = <Finance me={user} />;
  else if (path.startsWith("/perfil")) page = <Admin me={user} onLogout={reload} />;
  else page = <Home me={user} />;

  return (
    <div className="mx-auto min-h-dvh max-w-2xl pb-24">
      <header className="sticky top-0 z-10 bg-navy-900 px-4 pb-3 pt-[max(env(safe-area-inset-top),0.75rem)] text-white shadow">
        <div className="flex items-center gap-2">
          <img src="/icon.svg" alt="" className="size-7" />
          <span className="font-bold tracking-tight">HM SELEÇÃO USP</span>
          <span className="ml-auto text-sm text-white/70">{user.nickname || user.name.split(" ")[0]}</span>
        </div>
      </header>
      <main className="space-y-4 px-4 py-4">{page}</main>
      <nav className="fixed inset-x-0 bottom-0 z-10 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur dark:border-white/10 dark:bg-navy-950/95">
        <div className="mx-auto grid max-w-2xl grid-cols-5">
          {TABS.map((t) => {
            const active = t.to === "/" ? path === "/" : path.startsWith(t.to) || (t.to === "/financeiro" && path.startsWith("/atletas"));
            return (
              <button
                key={t.to}
                onClick={() => navigate(t.to)}
                className={cx("flex flex-col items-center gap-0.5 py-2 text-[11px]",active ? "text-navy-900 dark:text-gold-400" : "text-slate-500")}
              >
                <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={active ? 2.2 : 1.7} strokeLinecap="round" strokeLinejoin="round">
                  <path d={t.icon} />
                </svg>
                {t.label}
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
