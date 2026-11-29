import { useState, type FormEvent } from "react";
import { api, useApi, type TrainingRow } from "../api.ts";
import { navigate } from "../router.ts";
import { fmtDay, fmtTime } from "../format.ts";
import { Button, Card, cx, Empty, ErrorText, Input, Spinner, Title } from "../components/ui.tsx";
import { AttendanceButtons } from "../components/Attendance.tsx";
import { KindBadge } from "../components/EventTitle.tsx";
import { EVENT_EMOJI, EVENT_KINDS, EVENT_LABEL, type EventKind } from "../../../shared/constants.ts";

export function Trainings() {
  const [scope, setScope] = useState<"upcoming" | "past">("upcoming");
  const list = useApi<TrainingRow[]>(scope === "past" ? "/trainings?scope=past" : "/trainings");
  const [creating, setCreating] = useState(false);

  return (
    <>
      <div className="flex items-center gap-2">
        <div className="grid flex-1 grid-cols-2 rounded-xl bg-slate-200 p-1 text-sm font-semibold dark:bg-white/10">
          {(["upcoming", "past"] as const).map((s) => (
            <button
              key={s}
              onClick={() => setScope(s)}
              className={cx("rounded-lg py-2", scope === s && "bg-white shadow dark:bg-navy-900")}
            >
              {s === "upcoming" ? "Próximos" : "Anteriores"}
            </button>
          ))}
        </div>
        <Button onClick={() => setCreating(!creating)}>{creating ? "Fechar" : "+ Marcar"}</Button>
      </div>

      {creating && (
        <NewTraining
          onDone={() => {
            setCreating(false);
            list.reload();
          }}
        />
      )}

      {list.loading && <Spinner />}
      {list.data?.length === 0 && <Empty>Nada por aqui.</Empty>}
      {list.data?.map((t) => (
        <Card key={t.id} className={t.cancelled ? "opacity-60" : ""}>
          <button className="mb-3 block w-full text-left" onClick={() => navigate(`/treinos/${t.id}`)}>
            <div className="mb-1 flex items-center gap-2">
              <KindBadge kind={t.kind} />
              {t.title && <span className="truncate font-semibold">{t.title}</span>}
            </div>
            <div className="flex items-baseline justify-between">
              <p className="font-semibold capitalize">
                {fmtDay(t.startsAt)} · {fmtTime(t.startsAt)}
              </p>
              <span className="text-sm text-slate-500">{t.location}</span>
            </div>
            <p className="text-sm text-slate-500">
              ✅ {t.going} · 🤔 {t.maybe} · ❌ {t.notGoing}
              {t.kind !== "outro" && ` · 🦺 ${t.vestWasherName ? t.vestWasherName.split(" ")[0] : "sem escala"}`}
            </p>
            {t.notes && <p className="mt-1 text-sm">{t.notes}</p>}
          </button>
          {scope === "upcoming" ? (
            <AttendanceButtons training={t} onChange={list.reload} />
          ) : (
            <Button variant="secondary" className="w-full" onClick={() => navigate(`/treinos/${t.id}`)}>
              Ver presença e pós-treino
            </Button>
          )}
        </Card>
      ))}
    </>
  );
}

const TITLE_HINT: Record<EventKind, { label: string; placeholder: string }> = {
  treino: { label: "Título (opcional)", placeholder: "Ex.: Físico na raia" },
  jogo: { label: "Adversário / campeonato", placeholder: "Ex.: x Mackenzie — LigaUSP" },
  outro: { label: "O que é", placeholder: "Ex.: Reunião de planejamento" },
};

function NewTraining({ onDone }: { onDone: () => void }) {
  const [kind, setKind] = useState<EventKind>("treino");
  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("19:00");
  const [location, setLocation] = useState("CEPEUSP");
  const [notes, setNotes] = useState("");
  const [repeatWeeks, setRepeatWeeks] = useState(1);
  const [error, setError] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      // Horário de Brasília (sem horário de verão desde 2019).
      const startsAt = new Date(`${date}T${time}:00-03:00`).toISOString();
      await api("/trainings", { body: { kind, title, startsAt, location, notes, repeatWeeks } });
      onDone();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <Card>
      <Title>Marcar compromisso</Title>
      <form onSubmit={submit} className="grid grid-cols-2 gap-3">
        <div className="col-span-2 grid grid-cols-3 gap-2">
          {EVENT_KINDS.map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setKind(k)}
              className={cx(
                "min-h-11 rounded-xl text-sm font-semibold",
                kind === k ? "bg-navy-900 text-white dark:bg-gold-400 dark:text-navy-950" : "bg-slate-100 dark:bg-white/10",
              )}
            >
              {EVENT_EMOJI[k]} {EVENT_LABEL[k]}
            </button>
          ))}
        </div>
        <Input
          label={TITLE_HINT[kind].label}
          placeholder={TITLE_HINT[kind].placeholder}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          required={kind !== "treino"}
          maxLength={80}
          className="col-span-2"
        />
        <Input label="Dia" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        <Input label="Hora" type="time" value={time} onChange={(e) => setTime(e.target.value)} required />
        <Input label="Local" value={location} onChange={(e) => setLocation(e.target.value)} className="col-span-2" />
        <Input
          label="Observação"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Ex.: levar camiseta branca"
          className="col-span-2"
        />
        <Input
          label="Repetir por quantas semanas"
          type="number"
          min={1}
          max={26}
          value={repeatWeeks}
          onChange={(e) => setRepeatWeeks(Number(e.target.value))}
          className="col-span-2"
        />
        <div className="col-span-2">
          <ErrorText>{error}</ErrorText>
        </div>
        <Button className="col-span-2">Criar</Button>
      </form>
    </Card>
  );
}
