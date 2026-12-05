import { useState, type FormEvent } from "react";
import { api } from "../api.ts";
import { Button, Card, cx, ErrorText, Input } from "../components/ui.tsx";

export function Login({ onDone }: { onDone: () => void }) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [form, setForm] = useState({ name: "", email: "", password: "", inviteCode: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api(mode === "login" ? "/auth/login" : "/auth/register", { body: form });
      onDone();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-navy-900 px-4">
      <img src="/icon.svg" alt="Bola de handebol" className="mb-3 size-20" />
      <h1 className="mb-1 text-2xl font-bold text-white">HM SELEÇÃO USP</h1>
      <p className="mb-6 text-sm text-white/70">Treinos, presença e mensalidade num lugar só.</p>
      <Card className="w-full max-w-sm">
        <div className="mb-4 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-white/10" role="tablist">
          {(
            [
              ["login", "Entrar"],
              ["register", "Cadastro"],
            ] as const
          ).map(([m, label]) => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={mode === m}
              onClick={() => {
                setMode(m);
                setError("");
              }}
              className={cx(
                "min-h-10 rounded-lg text-sm font-semibold transition",
                mode === m ? "bg-white text-navy-900 shadow-sm dark:bg-navy-700 dark:text-white" : "text-slate-500",
              )}
            >
              {label}
            </button>
          ))}
        </div>
        {mode === "register" && (
          <p className="mb-3 text-sm text-slate-600 dark:text-slate-300">Primeira vez no app? Crie sua conta com o código que a comissão mandou no grupo.</p>
        )}
        <form onSubmit={submit} className="space-y-3">
          {mode === "register" && <Input label="Nome completo" value={form.name} onChange={set("name")} required autoComplete="name" />}
          <Input label="E-mail" type="email" value={form.email} onChange={set("email")} required autoComplete="email" />
          <Input label="Senha" type="password" value={form.password} onChange={set("password")} required minLength={6} autoComplete={mode === "login" ? "current-password" : "new-password"} />
          {mode === "register" && (
            <Input label="Código do time" value={form.inviteCode} onChange={set("inviteCode")} required placeholder="Peça para a comissão" />
          )}
          <ErrorText>{error}</ErrorText>
          <Button className="w-full" disabled={busy}>{mode === "login" ? "Entrar" : "Cadastrar"}</Button>
        </form>
      </Card>
    </div>
  );
}
