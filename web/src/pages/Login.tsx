import { useState, type FormEvent } from "react";
import { api } from "../api.ts";
import { Button, Card, ErrorText, Input } from "../components/ui.tsx";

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
        <form onSubmit={submit} className="space-y-3">
          {mode === "register" && <Input label="Nome completo" value={form.name} onChange={set("name")} required autoComplete="name" />}
          <Input label="E-mail" type="email" value={form.email} onChange={set("email")} required autoComplete="email" />
          <Input label="Senha" type="password" value={form.password} onChange={set("password")} required minLength={6} autoComplete={mode === "login" ? "current-password" : "new-password"} />
          {mode === "register" && (
            <Input label="Código do time" value={form.inviteCode} onChange={set("inviteCode")} required placeholder="Peça para a comissão" />
          )}
          <ErrorText>{error}</ErrorText>
          <Button className="w-full" disabled={busy}>{mode === "login" ? "Entrar" : "Criar conta"}</Button>
        </form>
        <button className="mt-3 w-full text-center text-sm text-navy-700 dark:text-gold-300" onClick={() => setMode(mode === "login" ? "register" : "login")}>
          {mode === "login" ? "Primeira vez? Criar conta" : "Já tenho conta"}
        </button>
      </Card>
    </div>
  );
}
