import { useState } from "react";
import { api, type TrainingRow } from "../api.ts";
import { cx } from "./ui.tsx";

const OPTIONS = [
  { v: "vou", label: "Vou", on: "bg-emerald-600 text-white" },
  { v: "talvez", label: "Talvez", on: "bg-amber-500 text-white" },
  { v: "nao_vou", label: "Não vou", on: "bg-slate-700 text-white" },
] as const;

export function AttendanceButtons({
  training,
  onChange,
}: {
  training: Pick<TrainingRow, "id" | "mine" | "cancelled">;
  onChange: () => void;
}) {
  const [busy, setBusy] = useState(false);
  if (training.cancelled) return <p className="text-sm font-semibold text-red-600">Treino cancelado</p>;
  return (
    <div className="grid grid-cols-3 gap-2">
      {OPTIONS.map((o) => (
        <button
          key={o.v}
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await api(`/trainings/${training.id}/attendance`, { method: "PUT", body: { status: o.v } });
              onChange();
            } finally {
              setBusy(false);
            }
          }}
          className={cx(
            "min-h-11 rounded-xl text-sm font-semibold transition",
            training.mine === o.v
              ? o.on
              : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-white/10 dark:text-slate-200",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
