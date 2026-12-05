import { useState } from "react";
import { api, useApi, type Account, type Me, type TrainingRow } from "../api.ts";
import { navigate } from "../router.ts";
import { brl, fmtDate, fmtDay, fmtTime, untilLabel, useNow } from "../format.ts";
import { KindBadge } from "../components/EventTitle.tsx";
import { Button, Card, Empty, Spinner, StatusBadge, Title } from "../components/ui.tsx";
import { AttendanceButtons } from "../components/Attendance.tsx";
import { CheckinForm } from "../components/Checkin.tsx";
import { PixBox } from "../components/PixBox.tsx";
import { PushBanner } from "../components/PushCard.tsx";

export type MyFinance = Account & { pix: string | null; pixKey: string; today: string };
interface Detail {
  checkins: { userId: number }[];
}

export function Home({ me }: { me: Me }) {
  const upcoming = useApi<TrainingRow[]>("/trainings");
  const games = useApi<TrainingRow[]>("/trainings?kind=jogo");
  const past = useApi<TrainingRow[]>("/trainings?scope=past");
  const fin = useApi<MyFinance>("/finance/me");

  const next = upcoming.data?.find((t) => !t.cancelled);
  const nextGame = games.data?.find((t) => !t.cancelled);
  const refresh = () => {
    upcoming.reload();
    games.reload();
  };
  // Pós-treino pendente: o último treino que já começou em que eu disse "vou".
  const now = useNow();
  const started = [...(upcoming.data ?? []), ...(past.data ?? [])]
    .filter((t) => !t.cancelled && t.mine === "vou" && Date.parse(t.startsAt) < now)
    .sort((a, b) => b.startsAt.localeCompare(a.startsAt))[0];

  return (
    <>
      <h1 className="text-xl font-bold">Fala, {me.nickname || me.name.split(" ")[0]}!</h1>

      <PushBanner />

      {fin.data && fin.data.owedCents > 0 && <PayCard fin={fin.data} onChange={fin.reload} />}

      {nextGame && nextGame.id !== next?.id && <NextGame game={nextGame} now={now} onChange={refresh} />}

      <Card className={next?.kind === "jogo" ? "ring-2 ring-gold-400" : ""}>
        <Title
          action={
            <Button variant="ghost" onClick={() => navigate("/treinos")}>
              Agenda
            </Button>
          }
        >
          Próximo compromisso
        </Title>
        {upcoming.loading ? (
          <Spinner />
        ) : next ? (
          <div className="space-y-3">
            <button className="block w-full text-left" onClick={() => navigate(`/treinos/${next.id}`)}>
              <div className="mb-1 flex items-center gap-2">
                <KindBadge kind={next.kind} />
                <span className="text-sm font-semibold text-navy-700 dark:text-gold-300">{untilLabel(next.startsAt, now)}</span>
              </div>
              {next.title && <p className="text-lg font-bold">{next.title}</p>}
              <p className={next.title ? "font-medium capitalize" : "text-lg font-semibold capitalize"}>
                {fmtDay(next.startsAt)} · {fmtTime(next.startsAt)}
              </p>
              <p className="text-sm text-slate-500">
                {next.location} · {next.going} confirmados{next.maybe ? `, ${next.maybe} talvez` : ""}
              </p>
              {next.notes && <p className="mt-1 text-sm">{next.notes}</p>}
              {next.kind !== "outro" && (
                <p
                  className={
                    next.vestWasherId === me.id
                      ? "mt-2 rounded-lg bg-gold-400/20 px-2 py-1 text-sm font-semibold"
                      : "mt-1 text-sm text-slate-500"
                  }
                >
                  🦺{" "}
                  {next.vestWasherId === me.id
                    ? "Você leva os coletes para lavar"
                    : next.vestWasherName
                      ? `Coletes: ${next.vestWasherName.split(" ")[0]}`
                      : "Coletes: ninguém escalado ainda"}
                </p>
              )}
            </button>
            <AttendanceButtons training={next} onChange={refresh} />
          </div>
        ) : (
          <Empty>Nada marcado ainda. Que tal marcar o próximo treino ou jogo?</Empty>
        )}
      </Card>

      {started && <PendingCheckin key={started.id} training={started} me={me} />}

      {fin.data && fin.data.owedCents === 0 && (
        <Card>
          <Title>Mensalidade</Title>
          <p className="text-emerald-700 dark:text-emerald-400">
            Tudo em dia ✓{fin.data.creditCents > 0 && <> · crédito de {brl(fin.data.creditCents)}</>}
          </p>
        </Card>
      )}
    </>
  );
}

/** Destaque do próximo jogo quando ele não é o compromisso mais próximo. */
function NextGame({ game, now, onChange }: { game: TrainingRow; now: number; onChange: () => void }) {
  return (
    <Card className="bg-navy-900 text-white ring-0 dark:bg-navy-700">
      <button className="mb-3 block w-full text-left" onClick={() => navigate(`/treinos/${game.id}`)}>
        <p className="text-xs font-semibold uppercase tracking-wide text-gold-300">
          🤾 Próximo jogo · {untilLabel(game.startsAt, now)}
        </p>
        <p className="mt-1 text-lg font-bold">{game.title ?? "Jogo"}</p>
        <p className="text-sm text-white/80 capitalize">
          {fmtDay(game.startsAt)} · {fmtTime(game.startsAt)} · {game.location}
        </p>
        <p className="text-sm text-white/70">{game.going} confirmados</p>
      </button>
      <AttendanceButtons training={game} onChange={onChange} />
    </Card>
  );
}

function PayCard({ fin, onChange }: { fin: MyFinance; onChange: () => void }) {
  const [open, setOpen] = useState(fin.overdueCount > 0);
  const pending = fin.items.filter((i) => i.status !== "paga");
  const informed = pending.length > 0 && pending.every((i) => i.status === "informada");

  return (
    <Card className={fin.overdueCount ? "ring-2 ring-red-400" : ""}>
      <Title>Sua mensalidade</Title>
      <p className="text-3xl font-bold tabular-nums">{brl(fin.owedCents)}</p>
      <ul className="mt-2 space-y-1 text-sm">
        {pending.map((i) => (
          <li key={i.charge.id} className="flex items-center justify-between gap-2">
            <span>
              {i.charge.description} · vence {fmtDate(i.charge.dueDate)}
            </span>
            <StatusBadge status={i.status} />
          </li>
        ))}
      </ul>
      {informed ? (
        <p className="mt-3 text-sm text-sky-700 dark:text-sky-300">
          Você avisou que pagou. A tesouraria vai confirmar.
        </p>
      ) : !fin.pix ? (
        <p className="mt-3 text-sm text-slate-500">A tesouraria ainda não cadastrou a chave Pix do time.</p>
      ) : open ? (
        <div className="mt-4 space-y-3">
          <PixBox code={fin.pix} />
          <Button
            variant="secondary"
            className="w-full"
            onClick={async () => {
              await Promise.all(pending.map((i) => api(`/charges/${i.charge.id}/inform`, { method: "POST" })));
              onChange();
            }}
          >
            Já paguei
          </Button>
        </div>
      ) : (
        <Button className="mt-4 w-full" onClick={() => setOpen(true)}>
          Pagar com Pix
        </Button>
      )}
    </Card>
  );
}

function PendingCheckin({ training, me }: { training: TrainingRow; me: Me }) {
  const detail = useApi<Detail>(`/trainings/${training.id}`);
  const [done, setDone] = useState(false);
  if (!detail.data || done || detail.data.checkins.some((c) => c.userId === me.id)) return null;
  return (
    <Card className="ring-2 ring-gold-400">
      <Title>Pós-treino · {fmtDay(training.startsAt)}</Title>
      <CheckinForm trainingId={training.id} onDone={() => setDone(true)} />
    </Card>
  );
}
