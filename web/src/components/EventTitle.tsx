import { EVENT_EMOJI, EVENT_LABEL, type EventKind } from "../../../shared/constants.ts";
import { cx } from "./ui.tsx";

const KIND_STYLE: Record<EventKind, string> = {
  treino: "bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-200",
  jogo: "bg-gold-400 text-navy-950",
  outro: "bg-sky-100 text-sky-800 dark:bg-sky-500/20 dark:text-sky-300",
};

export function KindBadge({ kind }: { kind: EventKind }) {
  return (
    <span className={cx("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold", KIND_STYLE[kind])}>
      {EVENT_EMOJI[kind]} {EVENT_LABEL[kind]}
    </span>
  );
}
