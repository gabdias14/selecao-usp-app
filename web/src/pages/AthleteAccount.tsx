import { useState, type FormEvent } from "react";
import { api, useApi, type Account, type Me } from "../api.ts";
import { navigate } from "../router.ts";
import { brl, fmtDate, toCents } from "../format.ts";
import { Button, Card, Empty, ErrorText, Input, Spinner, StatusBadge, Title } from "../components/ui.tsx";

interface AccountDetail extends Account {
  person: { id: number; name: string; nickname: string | null; role: string; active: boolean };
  payments: { id: number; date: string; amountCents: number; description: string; source: string }[];
}

export function AthleteAccount({ id, me }: { id: number; me: Me }) {
  const { data, reload } = useApi<AccountDetail>(`/athletes/${id}/account`);
  const athletes = useApi<{ id: number; phone?: string | null }[]>(me.role !== "atleta" ? "/athletes" : null);
  const admin = me.role !== "atleta";
  if (!data) return <Spinner />;

  const phone = athletes.data?.find((a) => a.id === id)?.phone?.replace(/\D/g, "");
  const first = data.person.nickname || data.person.name.split(" ")[0];
  const whatsapp =
    phone && data.owedCents > 0
      ? `https://wa.me/${phone.length <= 11 ? "55" + phone : phone}?text=${encodeURIComponent(
          `Oi, ${first}! Passando para lembrar da mensalidade da Seleção: ${brl(data.owedCents)} em aberto. ` +
            `Dá para pagar pelo app com Pix: ${location.origin}`,
        )}`
      : null;

  return (
    <>
      <button className="text-sm text-navy-700 dark:text-gold-300" onClick={() => navigate("/financeiro")}>
        ← Financeiro
      </button>
      <Card>
        <h1 className="text-lg font-bold">{data.person.name}</h1>
        <div className="mt-2 grid grid-cols-3 text-center text-sm">
          <div>
            <p className="text-xs text-slate-500">Pago</p>
            <p className="font-semibold tabular-nums">{brl(data.paidCents)}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Em aberto</p>
            <p className="font-semibold tabular-nums text-red-600">{brl(data.owedCents)}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Crédito</p>
            <p className="font-semibold tabular-nums text-emerald-600">{brl(data.creditCents)}</p>
          </div>
        </div>
        {admin && whatsapp && (
          <a href={whatsapp} target="_blank" rel="noreferrer" className="mt-3 block">
            <Button variant="secondary" className="w-full">Cobrar no WhatsApp</Button>
          </a>
        )}
      </Card>

      {admin && <RegisterPayment userId={id} onDone={reload} />}

      <Card>
        <Title>Cobranças</Title>
        {data.items.length === 0 && <Empty>Sem cobranças.</Empty>}
        <ul className="divide-y divide-slate-100 dark:divide-white/10">
          {[...data.items].reverse().map((i) => (
            <li key={i.charge.id} className="flex items-center gap-2 py-2 text-sm">
              <div className="flex-1">
                <p className="font-medium">{i.charge.description}</p>
                <p className="text-xs text-slate-500">
                  vence {fmtDate(i.charge.dueDate)} · {brl(i.charge.amountCents)}
                </p>
              </div>
              <StatusBadge status={i.status} />
              {admin && i.status !== "paga" && (
                <button
                  className="text-xs text-slate-400 hover:text-red-600"
                  onClick={async () => {
                    if (!confirm("Cancelar esta cobrança (ex.: atleta isento no mês)?")) return;
                    await api(`/charges/${i.charge.id}`, { method: "PATCH", body: { cancelled: true } });
                    reload();
                  }}
                >
                  cancelar
                </button>
              )}
            </li>
          ))}
        </ul>
      </Card>

      <Card>
        <Title>Pagamentos</Title>
        {data.payments.length === 0 && <Empty>Nenhum pagamento registrado.</Empty>}
        <ul className="divide-y divide-slate-100 dark:divide-white/10">
          {data.payments.map((p) => (
            <li key={p.id} className="flex justify-between py-2 text-sm">
              <span>
                {fmtDate(p.date)} · {p.description}
                {p.source === "picpay" && <span className="text-xs text-slate-500"> · PicPay</span>}
                {p.source === "planilha" && <span className="text-xs text-slate-500"> · Planilha</span>}
              </span>
              <span className="font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">{brl(p.amountCents)}</span>
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}

function RegisterPayment({ userId, onDone }: { userId: number; onDone: () => void }) {
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }));
  const [error, setError] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      await api("/ledger", {
        body: { date, kind: "entrada", category: "mensalidade", description: "Pagamento de mensalidade", amountCents: toCents(amount), userId },
      });
      setAmount("");
      onDone();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <Card>
      <Title>Registrar pagamento</Title>
      <form onSubmit={submit} className="grid grid-cols-2 gap-3">
        <Input label="Valor (R$)" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required placeholder="0,00" />
        <Input label="Data" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        <div className="col-span-2">
          <ErrorText>{error}</ErrorText>
        </div>
        <Button className="col-span-2">Confirmar pagamento</Button>
      </form>
      <p className="mt-2 text-xs text-slate-500">O valor quita as mensalidades mais antigas primeiro; o que sobrar vira crédito.</p>
    </Card>
  );
}
