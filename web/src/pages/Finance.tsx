import { useState, type FormEvent } from "react";
import { api, useApi, type ChargeStatus, type Me } from "../api.ts";
import { navigate } from "../router.ts";
import { brl, fullName, fmtDate, MONTHS, toCents } from "../format.ts";
import { CATEGORY_LABEL, LEDGER_CATEGORIES, type LedgerCategory } from "../../../shared/constants.ts";
import { Button, Card, cx, Empty, ErrorText, Input, Select, Spinner, StatusDot, Title } from "../components/ui.tsx";
import { breakEvenFee, FORECAST_2027, FORECAST_YEAR, lineTotal, sumMonths } from "../../../shared/forecast.ts";

interface Overview {
  year: string;
  balanceCents: number;
  incomeCents: number;
  expenseCents: number;
  athletes: {
    id: number;
    name: string;
    nickname: string | null;
    active: boolean;
    months: Record<string, ChargeStatus>;
    owedCents: number;
    creditCents: number;
    overdueCount: number;
  }[];
}

interface LedgerRow {
  id: number;
  date: string;
  kind: "entrada" | "saida";
  category: LedgerCategory;
  description: string;
  amountCents: number;
  source: "manual" | "picpay" | "planilha";
  userName: string | null;
}

export function Finance({ me }: { me: Me }) {
  const [tab, setTab] = useState<"mensalidades" | "caixa" | "previsão">("mensalidades");
  return (
    <>
      <div className="grid grid-cols-3 rounded-xl bg-slate-200 p-1 text-sm font-semibold dark:bg-white/10">
        {(["mensalidades", "caixa", "previsão"] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)} className={cx("rounded-lg py-2 capitalize", tab === t && "bg-white shadow dark:bg-navy-900")}>
            {t}
          </button>
        ))}
      </div>
      {tab === "mensalidades" ? <Fees /> : tab === "caixa" ? <CashBook me={me} /> : <Forecast />}
    </>
  );
}

function Fees() {
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const { data } = useApi<Overview>(`/finance/overview?year=${year}`);
  if (!data) return <Spinner />;

  const people = data.athletes.filter((a) => a.active || Object.keys(a.months).length);
  const owing = people.filter((a) => a.owedCents > 0);
  const totalOwed = owing.reduce((s, a) => s + a.owedCents, 0);

  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <Card>
          <p className="text-xs text-slate-500">Saldo do caixa</p>
          <p className={cx("text-xl font-bold tabular-nums", data.balanceCents < 0 && "text-red-600")}>{brl(data.balanceCents)}</p>
        </Card>
        <Card>
          <p className="text-xs text-slate-500">Em aberto ({owing.length} atletas)</p>
          <p className="text-xl font-bold tabular-nums">{brl(totalOwed)}</p>
        </Card>
      </div>

      <Card className="overflow-hidden p-0">
        <div className="flex items-center justify-between p-4 pb-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Mensalidades {data.year}</h2>
          <div className="flex gap-1">
            <Button variant="ghost" className="min-h-8 px-2" onClick={() => setYear(String(Number(year) - 1))}>‹</Button>
            <Button variant="ghost" className="min-h-8 px-2" onClick={() => setYear(String(Number(year) + 1))}>›</Button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-slate-500">
                <th className="sticky left-0 bg-white px-3 py-1 text-left font-medium dark:bg-navy-900">Atleta</th>
                {MONTHS.map((m) => (
                  <th key={m} className="px-1 py-1 font-medium">{m}</th>
                ))}
                <th className="px-3 py-1 text-right font-medium">Deve</th>
              </tr>
            </thead>
            <tbody>
              {people.map((a) => (
                <tr key={a.id} className="border-t border-slate-100 dark:border-white/5">
                  <td className="sticky left-0 bg-white px-3 py-2 dark:bg-navy-900">
                    <button className="max-w-48 truncate text-left font-medium hover:underline" title={fullName(a.name, a.nickname)} onClick={() => navigate(`/atletas/${a.id}`)}>
                      {fullName(a.name, a.nickname)}
                    </button>
                  </td>
                  {MONTHS.map((_, i) => (
                    <td key={i} className="px-1 py-2 text-center">
                      <StatusDot status={a.months[String(i + 1).padStart(2, "0")]} />
                    </td>
                  ))}
                  <td className={cx("px-3 py-2 text-right tabular-nums", a.overdueCount > 0 && "font-semibold text-red-600")}>
                    {a.owedCents ? brl(a.owedCents) : a.creditCents ? <span className="text-emerald-600">+{brl(a.creditCents)}</span> : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap gap-3 p-4 pt-2 text-xs text-slate-500">
          {(["paga", "informada", "parcial", "aberta", "atrasada"] as const).map((s) => (
            <span key={s} className="flex items-center gap-1">
              <StatusDot status={s} /> {s}
            </span>
          ))}
        </div>
      </Card>
    </>
  );
}

const ADHERENCE = [
  { label: "Todos pagam", value: 1 },
  { label: "80% pagam", value: 0.8 },
  { label: "60% pagam", value: 0.6 },
];

function Forecast() {
  const { data } = useApi<Overview>(`/finance/overview?year=${FORECAST_YEAR - 1}`);
  const [adherence, setAdherence] = useState(0.8);
  if (!data) return <Spinner />;

  const byMonth = sumMonths(FORECAST_2027);
  const total = byMonth.reduce((s, v) => s + v, 0);
  const total2025 = FORECAST_2027.reduce((s, l) => s + l.actual2025Cents, 0);
  const total2026 = FORECAST_2027.reduce((s, l) => s + l.actual2026Cents, 0);
  const peak = Math.max(...byMonth, 1);
  const active = data.athletes.filter((a) => a.active).length;
  const fee = breakEvenFee(total, active, adherence, data.balanceCents);

  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <Card>
          <p className="text-xs text-slate-500">Gastos previstos {FORECAST_YEAR}</p>
          <p className="text-xl font-bold tabular-nums">{brl(total)}</p>
          <p className="text-xs text-slate-500">média de {brl(Math.round(total / 12))}/mês</p>
        </Card>
        <Card>
          <p className="text-xs text-slate-500">Mensalidade p/ empatar</p>
          <p className="text-xl font-bold tabular-nums">{active ? brl(fee) : "—"}</p>
          <p className="text-xs text-slate-500">{active} atletas ativos</p>
        </Card>
      </div>

      <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-200 p-1 text-xs font-semibold dark:bg-white/10">
        {ADHERENCE.map((a) => (
          <button key={a.value} onClick={() => setAdherence(a.value)} className={cx("rounded-lg py-2", adherence === a.value && "bg-white shadow dark:bg-navy-900")}>
            {a.label}
          </button>
        ))}
      </div>

      <Card>
        <Title>Mês a mês</Title>
        <div className="flex h-32 items-end gap-1">
          {byMonth.map((v, i) => (
            <div key={i} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
              <div
                title={`${MONTHS[i]}: ${brl(v)}`}
                className="w-full rounded-t bg-navy-700 dark:bg-gold-400"
                style={{ height: `${(v / peak) * 100}%`, minHeight: v ? 2 : 0 }}
              />
              <span className="text-[10px] text-slate-500">{MONTHS[i]![0]}</span>
            </div>
          ))}
        </div>
      </Card>

      <Card className="overflow-hidden p-0">
        <div className="p-4 pb-2">
          <Title>Por item</Title>
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-xs text-slate-500">
              <th className="px-4 py-1 text-left font-medium">Item</th>
              <th className="px-2 py-1 text-right font-medium">2025</th>
              <th className="px-2 py-1 text-right font-medium">2026*</th>
              <th className="px-4 py-1 text-right font-medium">{FORECAST_YEAR}</th>
            </tr>
          </thead>
          <tbody>
            {FORECAST_2027.map((l) => (
              <tr key={l.label} className="border-t border-slate-100 align-top dark:border-white/5">
                <td className="px-4 py-2">
                  <p className="font-medium">{l.label}</p>
                  <p className="text-xs text-slate-500">{l.basis}</p>
                </td>
                <td className="px-2 py-2 text-right text-slate-500 tabular-nums">{brl(l.actual2025Cents)}</td>
                <td className="px-2 py-2 text-right text-slate-500 tabular-nums">{brl(l.actual2026Cents)}</td>
                <td className="px-4 py-2 text-right font-semibold tabular-nums">{brl(lineTotal(l))}</td>
              </tr>
            ))}
            <tr className="border-t border-slate-200 font-bold dark:border-white/10">
              <td className="px-4 py-2">Total</td>
              <td className="px-2 py-2 text-right tabular-nums">{brl(total2025)}</td>
              <td className="px-2 py-2 text-right tabular-nums">{brl(total2026)}</td>
              <td className="px-4 py-2 text-right tabular-nums">{brl(total)}</td>
            </tr>
          </tbody>
        </table>
        <p className="p-4 pt-2 text-xs text-slate-500">
          Fonte: planilha financeira do time (Caixa 2025 e Caixa 2026). *2026 registrado até julho. Em 2025 a LAAUSP
          repassou R$ 4.400, que bancaram material e campeonato.
        </p>
      </Card>
    </>
  );
}

function CashBook({ me }: { me: Me }) {
  const list = useApi<LedgerRow[]>("/ledger");
  const [adding, setAdding] = useState(false);
  const admin = me.role !== "atleta";
  if (!list.data) return <Spinner />;

  const income = list.data.filter((r) => r.kind === "entrada").reduce((s, r) => s + r.amountCents, 0);
  const expense = list.data.filter((r) => r.kind === "saida").reduce((s, r) => s + r.amountCents, 0);

  return (
    <>
      <Card>
        <div className="grid grid-cols-3 text-center">
          <div>
            <p className="text-xs text-slate-500">Entradas</p>
            <p className="font-semibold text-emerald-700 tabular-nums dark:text-emerald-400">{brl(income)}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Saídas</p>
            <p className="font-semibold text-red-600 tabular-nums">{brl(expense)}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Saldo</p>
            <p className="font-bold tabular-nums">{brl(income - expense)}</p>
          </div>
        </div>
      </Card>

      {admin && (
        <Button variant={adding ? "secondary" : "primary"} className="w-full" onClick={() => setAdding(!adding)}>
          {adding ? "Fechar" : "+ Lançamento"}
        </Button>
      )}
      {adding && (
        <NewEntry
          onDone={() => {
            setAdding(false);
            list.reload();
          }}
        />
      )}

      <Card>
        <Title>Movimentações</Title>
        {list.data.length === 0 && <Empty>Nenhum lançamento ainda.</Empty>}
        <ul className="divide-y divide-slate-100 dark:divide-white/10">
          {list.data.map((r) => (
            <li key={r.id} className="flex items-center gap-3 py-2">
              <span className="w-11 shrink-0 text-xs text-slate-500 tabular-nums">{fmtDate(r.date)}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{r.userName ? `${r.description} · ${r.userName}` : r.description}</p>
                <p className="text-xs text-slate-500">
                  {CATEGORY_LABEL[r.category] ?? r.category}
                  {r.source === "picpay" && " · PicPay"}
                  {r.source === "planilha" && " · Planilha"}
                </p>
              </div>
              <span className={cx("shrink-0 text-sm font-semibold tabular-nums", r.kind === "entrada" ? "text-emerald-700 dark:text-emerald-400" : "text-red-600")}>
                {r.kind === "entrada" ? "+" : "−"}
                {brl(r.amountCents)}
              </span>
              {admin && (
                <button
                  aria-label="Apagar lançamento"
                  className="text-slate-400 hover:text-red-600"
                  onClick={async () => {
                    if (!confirm(`Apagar "${r.description}"?`)) return;
                    await api(`/ledger/${r.id}`, { method: "DELETE" });
                    list.reload();
                  }}
                >
                  ×
                </button>
              )}
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}

function NewEntry({ onDone }: { onDone: () => void }) {
  const athletes = useApi<{ id: number; name: string }[]>("/athletes");
  const [f, setF] = useState({
    date: new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }),
    kind: "saida" as "entrada" | "saida",
    category: "outros" as LedgerCategory,
    description: "",
    amount: "",
    userId: "",
  });
  const [error, setError] = useState("");
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      await api("/ledger", {
        body: {
          date: f.date,
          kind: f.kind,
          category: f.category,
          description: f.description,
          amountCents: toCents(f.amount),
          userId: f.userId ? Number(f.userId) : null,
        },
      });
      onDone();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <Card>
      <form onSubmit={submit} className="grid grid-cols-2 gap-3">
        <Select label="Tipo" value={f.kind} onChange={set("kind")}>
          <option value="saida">Saída</option>
          <option value="entrada">Entrada</option>
        </Select>
        <Input label="Data" type="date" value={f.date} onChange={set("date")} required />
        <Select label="Categoria" value={f.category} onChange={set("category")}>
          {LEDGER_CATEGORIES.map((c) => (
            <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>
          ))}
        </Select>
        <Input label="Valor (R$)" inputMode="decimal" value={f.amount} onChange={set("amount")} required placeholder="0,00" />
        <Input label="Descrição" value={f.description} onChange={set("description")} required className="col-span-2" />
        <Select label="Atleta (opcional)" value={f.userId} onChange={set("userId")} className="col-span-2">
          <option value="">—</option>
          {athletes.data?.map((a) => (
            <option key={a.id} value={a.id}>{a.name}</option>
          ))}
        </Select>
        <div className="col-span-2">
          <ErrorText>{error}</ErrorText>
        </div>
        <Button className="col-span-2">Lançar</Button>
      </form>
    </Card>
  );
}
