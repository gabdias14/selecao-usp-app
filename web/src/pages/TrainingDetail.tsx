import { useState } from "react";
import { api, useApi, type Me } from "../api.ts";
import { navigate } from "../router.ts";
import { firstName, fmtDay, fmtTime, useNow } from "../format.ts";
import {
  EVENT_LABEL,
  FEELINGS,
  FEELING_EMOJI,
  FEELING_LABEL,
  type EventKind,
  type Feeling,
} from "../../../shared/constants.ts";
import { KindBadge } from "../components/EventTitle.tsx";
import { VestsCard, type VestsInfo } from "../components/Vests.tsx";
import { Button, Card, Empty, Spinner, Title } from "../components/ui.tsx";
import { AttendanceButtons } from "../components/Attendance.tsx";
import { CheckinForm } from "../components/Checkin.tsx";

interface Detail {
  training: {
    id: number;
    kind: EventKind;
    title: string | null;
    startsAt: string;
    location: string;
    notes: string | null;
    cancelled: boolean;
    createdBy: number | null;
    creatorName: string | null;
  };
  presence: { userId: number; name: string; nickname: string | null; status: "vou" | "talvez" | "nao_vou" }[];
  checkins: { userId: number; name: string; nickname: string | null; feeling: Feeling; effort: number; comment: string | null }[];
  avgEffort: number | null;
  vests: VestsInfo;
}

const GROUPS = [
  { status: "vou", label: "Vão" },
  { status: "talvez", label: "Talvez" },
  { status: "nao_vou", label: "Não vão" },
] as const;

export function TrainingDetail({ id, me }: { id: number; me: Me }) {
  const { data, reload } = useApi<Detail>(`/trainings/${id}`);
  const [editing, setEditing] = useState(false);
  const now = useNow();
  if (!data) return <Spinner />;

  const { training, presence, checkins, avgEffort } = data;
  const started = Date.parse(training.startsAt) <= now;
  const mine = presence.find((p) => p.userId === me.id)?.status ?? null;
  const myCheckin = checkins.find((c) => c.userId === me.id);
  const counts = FEELINGS.map((f) => ({ f, n: checkins.filter((c) => c.feeling === f).length })).filter((x) => x.n);

  return (
    <>
      <button className="text-sm text-navy-700 dark:text-gold-300" onClick={() => navigate("/treinos")}>
        ← Agenda
      </button>
      <Card className={training.kind === "jogo" ? "ring-2 ring-gold-400" : ""}>
        <div className="mb-1">
          <KindBadge kind={training.kind} />
        </div>
        {training.title && <h1 className="text-xl font-bold">{training.title}</h1>}
        <p className="text-lg font-semibold capitalize">
          {fmtDay(training.startsAt)} · {fmtTime(training.startsAt)}
        </p>
        <p className="mb-3 text-sm text-slate-500">
          {training.location}
          {training.creatorName && ` · marcado por ${training.creatorName.split(" ")[0]}`}
        </p>
        {training.notes && <p className="mb-3 text-sm">{training.notes}</p>}
        {!started && <AttendanceButtons training={{ id, mine, cancelled: training.cancelled }} onChange={reload} />}
        {(me.role !== "atleta" || training.createdBy === me.id) && !started && (
          <Button
            variant="ghost"
            className="mt-2 w-full"
            onClick={async () => {
              await api(`/trainings/${id}`, { method: "PATCH", body: { cancelled: !training.cancelled } });
              reload();
            }}
          >
            {training.cancelled ? "Reativar" : "Cancelar"} {EVENT_LABEL[training.kind].toLowerCase()}
          </Button>
        )}
      </Card>

      {!training.cancelled && training.kind !== "outro" && (
        <VestsCard
          trainingId={id}
          vests={data.vests}
          me={me}
          canManage={me.role !== "atleta" || training.createdBy === me.id}
          onChange={reload}
        />
      )}

      <Card>
        <Title>Presença</Title>
        {presence.length === 0 && <Empty>Ninguém respondeu ainda.</Empty>}
        <div className="space-y-3">
          {GROUPS.map((g) => {
            const people = presence.filter((p) => p.status === g.status);
            if (!people.length) return null;
            return (
              <div key={g.status}>
                <p className="mb-1 text-sm font-medium">
                  {g.label} ({people.length})
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {people.map((p) => (
                    <span key={p.userId} className="rounded-full bg-slate-100 px-2.5 py-1 text-sm dark:bg-white/10">
                      {firstName(p.name, p.nickname)}
                    </span>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      {started && (
        <Card>
          <Title>{training.kind === "jogo" ? "Pós-jogo" : "Pós-treino"}</Title>
          {(!myCheckin || editing) && (
            <div className="mb-5">
              <CheckinForm
                trainingId={id}
                initial={myCheckin}
                onDone={() => {
                  setEditing(false);
                  reload();
                }}
              />
            </div>
          )}
          {checkins.length === 0 ? (
            <Empty>Ninguém respondeu o pós-treino ainda.</Empty>
          ) : (
            <>
              <div className="mb-4 flex flex-wrap items-center gap-3 text-sm">
                {avgEffort !== null && (
                  <span className="rounded-lg bg-navy-900 px-2.5 py-1 font-semibold text-white dark:bg-gold-400 dark:text-navy-950">
                    Esforço médio {avgEffort.toFixed(1)}
                  </span>
                )}
                {counts.map(({ f, n }) => (
                  <span key={f}>
                    {FEELING_EMOJI[f]} {n}
                  </span>
                ))}
              </div>
              <ul className="divide-y divide-slate-100 dark:divide-white/10">
                {checkins.map((c) => (
                  <li key={c.userId} className="py-2">
                    <div className="flex items-center justify-between">
                      <span className="font-medium">
                        {FEELING_EMOJI[c.feeling]} {firstName(c.name, c.nickname)}
                      </span>
                      <span className="text-sm text-slate-500">
                        {FEELING_LABEL[c.feeling]} · esforço {c.effort}
                      </span>
                    </div>
                    {c.comment && <p className="text-sm text-slate-600 dark:text-slate-300">“{c.comment}”</p>}
                  </li>
                ))}
              </ul>
              {myCheckin && !editing && (
                <Button variant="ghost" className="mt-2 w-full" onClick={() => setEditing(true)}>
                  Editar minha resposta
                </Button>
              )}
            </>
          )}
        </Card>
      )}
    </>
  );
}
