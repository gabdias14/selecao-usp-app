import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from "react";
import type { ChargeStatus } from "../api.ts";

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <section className={cx("rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200 dark:bg-navy-900 dark:ring-white/10", className)}>
      {children}
    </section>
  );
}

export function Title({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-2">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{children}</h2>
      {action}
    </div>
  );
}

type Variant = "primary" | "secondary" | "ghost" | "danger";
const variants: Record<Variant, string> = {
  primary: "bg-navy-900 text-white hover:bg-navy-700 dark:bg-gold-400 dark:text-navy-950 dark:hover:bg-gold-300",
  secondary: "bg-slate-100 text-slate-800 hover:bg-slate-200 dark:bg-white/10 dark:text-slate-100 dark:hover:bg-white/15",
  ghost: "text-navy-700 hover:bg-slate-100 dark:text-gold-300 dark:hover:bg-white/10",
  danger: "bg-red-600 text-white hover:bg-red-700",
};

export function Button({ variant = "primary", className, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      {...props}
      className={cx(
        "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition disabled:opacity-50",
        variants[variant],
        className,
      )}
    />
  );
}

const field =
  "w-full min-h-11 rounded-xl border border-slate-300 bg-white px-3 text-base outline-none focus:border-navy-700 focus:ring-2 focus:ring-navy-700/20 dark:border-white/15 dark:bg-navy-950";

export function Input({ label, className, ...props }: InputHTMLAttributes<HTMLInputElement> & { label?: string }) {
  return (
    <label className={cx("block text-sm", className)}>
      {label && <span className="mb-1 block font-medium text-slate-600 dark:text-slate-300">{label}</span>}
      <input {...props} className={field} />
    </label>
  );
}

export function Select({ label, className, children, ...props }: SelectHTMLAttributes<HTMLSelectElement> & { label?: string }) {
  return (
    <label className={cx("block text-sm", className)}>
      {label && <span className="mb-1 block font-medium text-slate-600 dark:text-slate-300">{label}</span>}
      <select {...props} className={field}>
        {children}
      </select>
    </label>
  );
}

const STATUS: Record<ChargeStatus, { label: string; cls: string }> = {
  paga: { label: "Paga", cls: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300" },
  informada: { label: "Informada", cls: "bg-sky-100 text-sky-800 dark:bg-sky-500/20 dark:text-sky-300" },
  parcial: { label: "Parcial", cls: "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300" },
  aberta: { label: "Em aberto", cls: "bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-300" },
  atrasada: { label: "Atrasada", cls: "bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-300" },
};

export function StatusBadge({ status }: { status: ChargeStatus }) {
  const s = STATUS[status];
  return <span className={cx("rounded-full px-2 py-0.5 text-xs font-semibold", s.cls)}>{s.label}</span>;
}

/** Célula compacta da grade de mensalidades. */
export function StatusDot({ status }: { status?: ChargeStatus }) {
  const map: Record<ChargeStatus, string> = {
    paga: "bg-emerald-500",
    informada: "bg-sky-500",
    parcial: "bg-amber-400",
    aberta: "bg-slate-300 dark:bg-slate-600",
    atrasada: "bg-red-500",
  };
  return (
    <span
      title={status ? STATUS[status].label : "Sem cobrança"}
      className={cx("inline-block size-3 rounded-full", status ? map[status] : "border border-dashed border-slate-300 dark:border-slate-600")}
    />
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-6 text-center text-sm text-slate-500">{children}</p>;
}

export function ErrorText({ children }: { children: ReactNode }) {
  return children ? <p className="rounded-lg bg-red-50 p-2 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300">{children}</p> : null;
}

export function Spinner() {
  return <div className="mx-auto my-10 size-6 animate-spin rounded-full border-2 border-slate-300 border-t-navy-700" />;
}
