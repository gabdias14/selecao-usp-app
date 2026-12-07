import { useState, type FormEvent } from "react";
import { api, useApi, type Me, type Role } from "../api.ts";
import { brl, fmtDate, toCents } from "../format.ts";
import { CATEGORY_LABEL, LEDGER_CATEGORIES, type LedgerCategory } from "../../../shared/constants.ts";
import { Button, Card, cx, ErrorText, Input, Select, Spinner, Title } from "../components/ui.tsx";
import { PushCard } from "../components/PushCard.tsx";

interface Settings {
  teamName: string;
  pixKey: string;
  pixName: string;
  pixCity: string;
  defaultFeeCents: number;
  dueDay: number;
}

interface Athlete {
  id: number;
  name: string;
  nickname: string | null;
  role: Role;
  active: boolean;
  monthlyFeeCents: number | null;
  email?: string;
  phone?: string | null;
  bankName?: string | null;
}

export function Admin({ me, onLogout }: { me: Me; onLogout: () => void }) {
  const admin = me.role !== "atleta";
  return (
    <>
      <Profile me={me} onLogout={onLogout} />
      <PushCard />
      {admin && (
        <>
          <SettingsForm />
          <Athletes />
          <StatementImport kind="picpay" />
          <StatementImport kind="planilha" />
          <DailyJob />
        </>
      )}
    </>
  );
}

function Profile({ me, onLogout }: { me: Me; onLogout: () => void }) {
  const [nickname, setNickname] = useState(me.nickname ?? "");
  const [phone, setPhone] = useState("");
  const [saved, setSaved] = useState(false);
  return (
    <Card>
      <Title>Meu perfil</Title>
      <p className="font-semibold">{me.name}</p>
      <p className="mb-3 text-sm text-slate-500">
        {me.email} · {me.role}
      </p>
      <form
        className="grid grid-cols-2 gap-3"
        onSubmit={async (e) => {
          e.preventDefault();
          await api("/me", { method: "PATCH", body: { nickname: nickname || null, ...(phone ? { phone } : {}) } });
          setSaved(true);
        }}
      >
        <Input label="Apelido no time" value={nickname} onChange={(e) => setNickname(e.target.value)} />
        <Input label="WhatsApp" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="11 9...." />
        <Button variant="secondary">{saved ? "Salvo ✓" : "Salvar"}</Button>
        <Button
          type="button"
          variant="ghost"
          onClick={async () => {
            await api("/auth/logout", { method: "POST" });
            onLogout();
          }}
        >
          Sair
        </Button>
      </form>
    </Card>
  );
}

function SettingsForm() {
  const { data } = useApi<Settings>("/settings");
  return data ? <SettingsFields initial={data} /> : <Spinner />;
}

function SettingsFields({ initial }: { initial: Settings }) {
  const [f, setF] = useState({ ...initial, fee: (initial.defaultFeeCents / 100).toFixed(2).replace(".", ",") });
  const [msg, setMsg] = useState("");
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      const { fee, ...rest } = f;
      await api("/settings", { method: "PUT", body: { ...rest, dueDay: Number(f.dueDay), defaultFeeCents: toCents(fee) } });
      setMsg("Salvo ✓");
    } catch (err) {
      setMsg((err as Error).message);
    }
  }

  return (
    <Card>
      <Title>Cobrança e Pix do time</Title>
      <form onSubmit={submit} className="grid grid-cols-2 gap-3">
        <Input label="Nome do time" value={f.teamName} onChange={set("teamName")} className="col-span-2" />
        <Input label="Chave Pix" value={f.pixKey} onChange={set("pixKey")} className="col-span-2" placeholder="e-mail, celular, CPF ou aleatória" />
        <Input label="Nome do recebedor" value={f.pixName} onChange={set("pixName")} />
        <Input label="Cidade" value={f.pixCity} onChange={set("pixCity")} />
        <Input label="Mensalidade padrão (R$)" inputMode="decimal" value={f.fee} onChange={set("fee")} />
        <Input label="Dia do vencimento" type="number" min={1} max={28} value={f.dueDay} onChange={set("dueDay")} />
        <Button className="col-span-2">Salvar</Button>
        {msg && <p className="col-span-2 text-sm text-slate-500">{msg}</p>}
      </form>
      <p className="mt-2 text-xs text-slate-500">
        Todo dia 1º o app gera a mensalidade de cada atleta ativo e avisa quem está para vencer ou atrasado.
      </p>
    </Card>
  );
}

function Athletes() {
  const { data, reload } = useApi<Athlete[]>("/athletes");
  const [open, setOpen] = useState<number | null>(null);
  if (!data) return <Spinner />;
  return (
    <Card>
      <Title>Atletas ({data.filter((a) => a.active).length} ativos)</Title>
      <ul className="divide-y divide-slate-100 dark:divide-white/10">
        {data.map((a) => (
          <li key={a.id} className="py-2">
            <button className="flex w-full items-center justify-between text-left" onClick={() => setOpen(open === a.id ? null : a.id)}>
              <span className={cx("font-medium", !a.active && "line-through opacity-60")}>{a.name}</span>
              <span className="text-xs text-slate-500">
                {a.role} · {a.monthlyFeeCents === null ? "padrão" : a.monthlyFeeCents === 0 ? "isento" : brl(a.monthlyFeeCents)}
              </span>
            </button>
            {open === a.id && <AthleteEditor athlete={a} onDone={reload} />}
          </li>
        ))}
      </ul>
    </Card>
  );
}

function AthleteEditor({ athlete, onDone }: { athlete: Athlete; onDone: () => void }) {
  const [role, setRole] = useState<Role>(athlete.role);
  const [fee, setFee] = useState(athlete.monthlyFeeCents === null ? "" : (athlete.monthlyFeeCents / 100).toFixed(2).replace(".", ","));
  const [bankName, setBankName] = useState(athlete.bankName ?? "");
  const [active, setActive] = useState(athlete.active);
  const [error, setError] = useState("");

  return (
    <form
      className="mt-2 grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3 dark:bg-white/5"
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          await api(`/athletes/${athlete.id}`, {
            method: "PATCH",
            body: { role, active, bankName: bankName || null, monthlyFeeCents: fee.trim() === "" ? null : toCents(fee) },
          });
          onDone();
        } catch (err) {
          setError((err as Error).message);
        }
      }}
    >
      <p className="col-span-2 text-xs text-slate-500">
        {athlete.email} {athlete.phone && `· ${athlete.phone}`}
      </p>
      <Select label="Papel" value={role} onChange={(e) => setRole(e.target.value as Role)}>
        <option value="atleta">Atleta</option>
        <option value="tesoureiro">Tesoureiro</option>
        <option value="tecnico">Técnico</option>
      </Select>
      <Input label="Mensalidade (vazio = padrão)" inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)} placeholder="padrão" />
      <Input
        label="Nome no extrato do banco"
        value={bankName}
        onChange={(e) => setBankName(e.target.value)}
        className="col-span-2"
        placeholder="Como aparece no Pix (ajuda a importar o PicPay)"
      />
      <label className="col-span-2 flex items-center gap-2 text-sm">
        <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="size-5" /> Ativo (recebe mensalidade)
      </label>
      <div className="col-span-2">
        <ErrorText>{error}</ErrorText>
      </div>
      <Button className="col-span-2">Salvar atleta</Button>
    </form>
  );
}

// ---------- Importação do extrato PicPay ----------

interface PreviewRow {
  externalId: string;
  date: string;
  time: string;
  type: string;
  counterpart: string;
  amountCents: number;
  alreadyImported: boolean;
  suggestion: { action: "importar" | "ignorar" | "revisar"; category?: LedgerCategory; userId?: number | null; reason: string };
}

interface Decision {
  include: boolean;
  category: LedgerCategory;
  userId: string;
  description: string;
}

const IMPORTS = {
  picpay: {
    title: "Importar extrato PicPay",
    help: "No PicPay: Extrato → Exportar → CSV. O arquivo chega por e-mail. Linhas já importadas são puladas.",
  },
  planilha: {
    title: "Importar planilha financeira",
    help: 'Na planilha do time, abra a aba "Caixa AAAA" e use Arquivo → Baixar → CSV. Escolha o ano da aba abaixo. Linhas já importadas são puladas.',
  },
} as const;

function StatementImport({ kind }: { kind: keyof typeof IMPORTS }) {
  const athletes = useApi<Athlete[]>("/athletes");
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [rows, setRows] = useState<PreviewRow[] | null>(null);
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  async function load(file: File) {
    setError("");
    setMsg("");
    try {
      const preview = await api<PreviewRow[]>(`/import/${kind}/preview`, {
        body: kind === "planilha" ? { csv: await file.text(), year: Number(year) } : { csv: await file.text() },
      });
      setRows(preview);
      setDecisions(
        Object.fromEntries(
          preview.map((r) => [
            r.externalId,
            {
              include: !r.alreadyImported && r.suggestion.action === "importar",
              category: r.suggestion.category ?? (r.amountCents > 0 ? "mensalidade" : "outros"),
              userId: r.suggestion.userId ? String(r.suggestion.userId) : "",
              description: `${r.type} · ${r.counterpart}`,
            },
          ]),
        ),
      );
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function commit() {
    if (!rows) return;
    const chosen = rows.filter((r) => decisions[r.externalId]?.include && !r.alreadyImported);
    const bad = chosen.find((r) => decisions[r.externalId]!.category === "mensalidade" && !decisions[r.externalId]!.userId);
    if (bad) return setError(`Escolha o atleta da mensalidade de ${bad.counterpart} (${fmtDate(bad.date)})`);
    try {
      const res = await api<{ imported: number }>(`/import/${kind}/commit`, {
        body: {
          rows: chosen.map((r) => {
            const d = decisions[r.externalId]!;
            return {
              externalId: r.externalId,
              date: r.date,
              kind: r.amountCents > 0 ? "entrada" : "saida",
              category: d.category,
              description: d.description,
              amountCents: Math.abs(r.amountCents),
              userId: d.userId ? Number(d.userId) : null,
            };
          }),
        },
      });
      setMsg(`${res.imported} lançamentos importados ✓`);
      setRows(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const update = (id: string, patch: Partial<Decision>) => setDecisions((d) => ({ ...d, [id]: { ...d[id]!, ...patch } }));
  /** Na planilha o mesmo destino se repete dezenas de vezes: a categoria vale para todas as linhas dele. */
  const setCategory = (row: PreviewRow, category: LedgerCategory) =>
    setDecisions((d) => {
      const next = { ...d };
      for (const r of rows ?? []) {
        if (r.counterpart === row.counterpart && r.amountCents > 0 === row.amountCents > 0 && !r.alreadyImported) {
          next[r.externalId] = { ...next[r.externalId]!, category };
        }
      }
      return next;
    });
  const selected = rows?.filter((r) => decisions[r.externalId]?.include && !r.alreadyImported) ?? [];

  return (
    <Card>
      <Title>{IMPORTS[kind].title}</Title>
      <p className="mb-3 text-sm text-slate-500">{IMPORTS[kind].help}</p>
      {kind === "planilha" && (
        <Input label="Ano da aba" inputMode="numeric" value={year} onChange={(e) => setYear(e.target.value)} className="mb-3" />
      )}
      <input
        type="file"
        accept=".csv,text/csv"
        onChange={(e) => e.target.files?.[0] && load(e.target.files[0])}
        className="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-navy-900 file:px-3 file:py-2 file:text-white"
      />
      <ErrorText>{error}</ErrorText>
      {msg && <p className="mt-2 text-sm text-emerald-700">{msg}</p>}

      {rows && (
        <div className="mt-4 space-y-2">
          {rows.map((r) => {
            const d = decisions[r.externalId]!;
            return (
              <div
                key={r.externalId}
                className={cx(
                  "rounded-xl border p-3 text-sm dark:border-white/10",
                  r.alreadyImported ? "opacity-40" : d.include ? "border-navy-700 bg-navy-900/5" : "border-slate-200",
                )}
              >
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    className="size-5"
                    disabled={r.alreadyImported}
                    checked={d.include}
                    onChange={(e) => update(r.externalId, { include: e.target.checked })}
                  />
                  <span className="flex-1 truncate font-medium">{r.counterpart}</span>
                  <span className={cx("font-semibold tabular-nums", r.amountCents > 0 ? "text-emerald-700" : "text-red-600")}>
                    {r.amountCents > 0 ? "+" : "−"}
                    {brl(Math.abs(r.amountCents))}
                  </span>
                </label>
                <p className="mt-0.5 pl-7 text-xs text-slate-500">
                  {fmtDate(r.date)} {r.time} · {r.type} · {r.alreadyImported ? "já importado" : r.suggestion.reason}
                </p>
                {d.include && (
                  <div className="mt-2 grid grid-cols-2 gap-2 pl-7">
                    <Select value={d.category} onChange={(e) => setCategory(r, e.target.value as LedgerCategory)}>
                      {LEDGER_CATEGORIES.map((c) => (
                        <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>
                      ))}
                    </Select>
                    <Select value={d.userId} onChange={(e) => update(r.externalId, { userId: e.target.value })}>
                      <option value="">Sem atleta</option>
                      {athletes.data?.map((a) => (
                        <option key={a.id} value={a.id}>{a.name}</option>
                      ))}
                    </Select>
                  </div>
                )}
              </div>
            );
          })}
          <Button className="sticky bottom-20 w-full shadow-lg" onClick={commit} disabled={!selected.length}>
            Importar {selected.length} lançamentos
          </Button>
        </div>
      )}
    </Card>
  );
}

function DailyJob() {
  const [result, setResult] = useState("");
  return (
    <Card>
      <Title>Cobrança automática</Title>
      <p className="mb-3 text-sm text-slate-500">Roda sozinha a cada 6 horas. Use o botão se acabou de mudar valores.</p>
      <Button
        variant="secondary"
        className="w-full"
        onClick={async () => {
          const r = await api<{ chargesCreated: number; remindersDue: number; emailed: number }>("/jobs/daily", { method: "POST" });
          setResult(`${r.chargesCreated} mensalidades criadas · ${r.remindersDue} lembretes devidos · ${r.emailed} e-mails enviados`);
        }}
      >
        Rodar agora
      </Button>
      {result && <p className="mt-2 text-sm">{result}</p>}
    </Card>
  );
}
