import { useState } from "react";
import { api } from "../api.ts";
import { FEELINGS, FEELING_EMOJI, FEELING_LABEL, type Feeling } from "../../../shared/constants.ts";
import { Button, cx, ErrorText } from "./ui.tsx";

const EFFORT_HINT = [
  "Repouso",
  "Muito leve",
  "Leve",
  "Moderado",
  "Moderado",
  "Puxado",
  "Puxado",
  "Muito puxado",
  "Muito puxado",
  "Quase no limite",
  "Máximo",
];

export function CheckinForm({
  trainingId,
  initial,
  onDone,
}: {
  trainingId: number;
  initial?: { feeling: Feeling; effort: number; comment: string | null };
  onDone: () => void;
}) {
  const [feeling, setFeeling] = useState<Feeling | null>(initial?.feeling ?? null);
  const [effort, setEffort] = useState(initial?.effort ?? 5);
  const [comment, setComment] = useState(initial?.comment ?? "");
  const [error, setError] = useState("");

  async function save() {
    if (!feeling) return setError("Escolha como você se sentiu");
    try {
      await api(`/trainings/${trainingId}/checkin`, { method: "PUT", body: { feeling, effort, comment } });
      onDone();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <p className="mb-2 text-sm font-medium">Como você saiu do treino?</p>
        <div className="grid grid-cols-5 gap-1.5">
          {FEELINGS.map((f) => (
            <button
              key={f}
              onClick={() => setFeeling(f)}
              className={cx(
                "flex flex-col items-center rounded-xl py-2 text-[11px] font-medium transition",
                feeling === f
                  ? "bg-navy-900 text-white ring-2 ring-gold-400 dark:bg-gold-400 dark:text-navy-950"
                  : "bg-slate-100 dark:bg-white/10",
              )}
            >
              <span className="text-2xl leading-8">{FEELING_EMOJI[f]}</span>
              {FEELING_LABEL[f]}
            </button>
          ))}
        </div>
      </div>
      <label className="block">
        <span className="mb-1 flex justify-between text-sm font-medium">
          <span>Esforço (0 a 10)</span>
          <span className="tabular-nums">
            {effort} · <span className="text-slate-500">{EFFORT_HINT[effort]}</span>
          </span>
        </span>
        <input
          type="range"
          min={0}
          max={10}
          value={effort}
          onChange={(e) => setEffort(Number(e.target.value))}
          className="w-full accent-navy-900 dark:accent-gold-400"
        />
      </label>
      <textarea
        value={comment}
        onChange={(e) => setComment(e.target.value)}
        maxLength={500}
        rows={2}
        placeholder="Quer comentar algo? (dor, sono, o que achou do treino)"
        className="w-full rounded-xl border border-slate-300 bg-white p-3 text-base dark:border-white/15 dark:bg-navy-950"
      />
      <ErrorText>{error}</ErrorText>
      <Button className="w-full" onClick={save}>
        Enviar pós-treino
      </Button>
      <p className="text-center text-xs text-slate-500">Todo o time vê as respostas.</p>
    </div>
  );
}
