import { useState } from "react";
import { api, useApi, type Me } from "../api.ts";
import { firstName } from "../format.ts";
import { Button, Card, ErrorText, Select, Title } from "./ui.tsx";

export interface VestsInfo {
  washer: { id: number; name: string } | null;
  suggestion: { userId: number; name: string; count: number } | null;
}

/** Card "Coletes" do treino: quem leva para lavar, com sugestão da escala. */
export function VestsCard({
  trainingId,
  vests,
  me,
  canManage,
  onChange,
}: {
  trainingId: number;
  vests: VestsInfo;
  me: Me;
  canManage: boolean;
  onChange: () => void;
}) {
  const people = useApi<{ id: number; name: string; active: boolean }[]>(canManage ? "/athletes" : null);
  const [error, setError] = useState("");

  async function assign(userId: number | null) {
    setError("");
    try {
      await api(`/trainings/${trainingId}/vests`, { method: "PUT", body: { userId } });
      onChange();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const { washer, suggestion } = vests;
  const isMe = washer?.id === me.id;

  return (
    <Card className={isMe ? "ring-2 ring-gold-400" : ""}>
      <Title>🦺 Coletes</Title>
      {washer ? (
        <p className="mb-3">
          {isMe ? (
            <strong>Você leva os coletes para lavar.</strong>
          ) : (
            <>
              Quem lava: <strong>{washer.name}</strong>
            </>
          )}
        </p>
      ) : (
        <p className="mb-3 text-slate-600 dark:text-slate-300">
          Ninguém escalado ainda.
          {suggestion && (
            <>
              {" "}
              Pela escala, a vez é de <strong>{firstName(suggestion.name)}</strong>
              {suggestion.count === 0 ? " (ainda não lavou)" : ` (lavou ${suggestion.count}x)`}.
            </>
          )}
        </p>
      )}

      <div className="grid gap-2">
        {!washer && (
          <Button onClick={() => assign(me.id)}>Eu levo</Button>
        )}
        {isMe && (
          <Button variant="secondary" onClick={() => assign(null)}>
            Não vou conseguir levar
          </Button>
        )}
        {canManage && !washer && suggestion && suggestion.userId !== me.id && (
          <Button variant="secondary" onClick={() => assign(suggestion.userId)}>
            Escalar {firstName(suggestion.name)}
          </Button>
        )}
        {canManage && people.data && (
          <Select
            label="Escalar outra pessoa"
            value={washer?.id ?? ""}
            onChange={(e) => assign(e.target.value ? Number(e.target.value) : null)}
          >
            <option value="">— ninguém —</option>
            {people.data
              .filter((p) => p.active)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </Select>
        )}
      </div>
      <ErrorText>{error}</ErrorText>
    </Card>
  );
}
