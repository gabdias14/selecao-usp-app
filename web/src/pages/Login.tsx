import { useState, type FormEvent, type ReactNode } from "react";
import { api, useApi } from "../api.ts";
import { Button, Card, cx, ErrorText, Input } from "../components/ui.tsx";

const URL_ERRORS: Record<string, string> = {
  google: "Não deu para entrar com o Google. Tente de novo.",
  "google-off": "O login com Google ainda não foi configurado.",
  inativo: "Sua conta está desativada. Fale com a comissão.",
};

/** Lê (e limpa da barra de endereço) o que o retorno do Google deixou na URL. */
function readGoogleReturn() {
  const q = new URLSearchParams(window.location.search);
  const result = { finishGoogle: q.get("google") === "cadastro", error: URL_ERRORS[q.get("erro") ?? ""] ?? "" };
  if (q.has("google") || q.has("erro")) window.history.replaceState(null, "", "/");
  return result;
}

export function Login({ onDone }: { onDone: () => void }) {
  const [fromGoogle] = useState(readGoogleReturn);
  const [mode, setMode] = useState<"login" | "register">("login");
  const [form, setForm] = useState({ name: "", email: "", password: "", inviteCode: "" });
  const [error, setError] = useState(fromGoogle.error);
  const [busy, setBusy] = useState(false);
  const config = useApi<{ google: boolean }>("/auth/config");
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

  if (fromGoogle.finishGoogle) {
    return (
      <Shell>
        <GoogleFinish onDone={onDone} />
      </Shell>
    );
  }

  return (
    <Shell>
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
      {config.data?.google && (
        <>
          <GoogleButton label={mode === "login" ? "Entrar com Google" : "Cadastrar com Google"} />
          <div className="my-4 flex items-center gap-3 text-xs text-slate-400">
            <span className="h-px flex-1 bg-slate-200 dark:bg-white/10" />
            ou com e-mail
            <span className="h-px flex-1 bg-slate-200 dark:bg-white/10" />
          </div>
        </>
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
    </Shell>
  );
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-navy-900 px-4 py-8">
      <img src="/icon.svg" alt="Bola de handebol" className="mb-3 size-20" />
      <h1 className="mb-1 text-2xl font-bold text-white">HM SELEÇÃO USP</h1>
      <p className="mb-6 text-sm text-white/70">Treinos, presença e mensalidade num lugar só.</p>
      <Card className="w-full max-w-sm">{children}</Card>
    </div>
  );
}

function GoogleButton({ label }: { label: string }) {
  return (
    <a
      href="/api/auth/google"
      className="flex min-h-11 w-full items-center justify-center gap-3 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 transition hover:bg-slate-50 dark:border-white/15 dark:bg-white dark:text-slate-800"
    >
      <svg viewBox="0 0 48 48" className="size-5" aria-hidden>
        <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
        <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
        <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
        <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
      </svg>
      {label}
    </a>
  );
}

/** Primeira vez com o Google: confirma o nome e pede o código do time. */
function GoogleFinish({ onDone }: { onDone: () => void }) {
  const pending = useApi<{ name: string; email: string }>("/auth/google/pending");
  if (pending.error) {
    return (
      <div className="space-y-3">
        <ErrorText>O tempo para concluir o cadastro acabou.</ErrorText>
        <GoogleButton label="Entrar com Google de novo" />
      </div>
    );
  }
  if (!pending.data) return <p className="text-center text-sm text-slate-500">Carregando…</p>;
  return <GoogleFinishForm pending={pending.data} onDone={onDone} />;
}

function GoogleFinishForm({ pending, onDone }: { pending: { name: string; email: string }; onDone: () => void }) {
  const [name, setName] = useState(pending.name);
  const [inviteCode, setInviteCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        try {
          await api("/auth/google/register", { body: { name, inviteCode } });
          onDone();
        } catch (err) {
          setError((err as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <p className="text-sm text-slate-600 dark:text-slate-300">
        Falta pouco! Confirme seu nome e digite o código do time para criar sua conta com <b>{pending.email}</b>.
      </p>
      <Input label="Nome completo" value={name} onChange={(e) => setName(e.target.value)} required autoComplete="name" />
      <Input label="Código do time" value={inviteCode} onChange={(e) => setInviteCode(e.target.value)} required placeholder="Peça para a comissão" />
      <ErrorText>{error}</ErrorText>
      <Button className="w-full" disabled={busy}>
        Concluir cadastro
      </Button>
    </form>
  );
}
