import { useCallback, useEffect, useState } from "react";

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function api<T = unknown>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method: init?.method ?? (init?.body !== undefined ? "POST" : "GET"),
    headers: init?.body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
    credentials: "same-origin",
  });
  const data = res.headers.get("content-type")?.includes("json") ? await res.json() : null;
  if (!res.ok) {
    // "/me" é justamente quem descobre se há login: avisar a si mesmo de novo criaria um loop infinito
    // de requisições para quem ainda não entrou.
    if (res.status === 401 && path !== "/me") window.dispatchEvent(new Event("auth:expired"));
    throw new ApiError(res.status, data?.error ?? "Algo deu errado");
  }
  return data as T;
}

/** Busca dados e expõe `reload` para atualizar depois de uma ação. */
export function useApi<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!path) return;
    let alive = true;
    api<T>(path)
      .then((d) => alive && (setData(d), setError(null)))
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [path, version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { data, error, reload, loading: data === null && error === null };
}

// ---- Tipos das respostas ----
export type Role = "atleta" | "tesoureiro" | "tecnico";
export interface Me { id: number; name: string; nickname: string | null; email: string; role: Role }
export interface TrainingRow {
  id: number;
  kind: "treino" | "jogo" | "outro";
  title: string | null;
  startsAt: string;
  location: string;
  notes: string | null;
  cancelled: boolean;
  going: number;
  maybe: number;
  notGoing: number;
  mine: "vou" | "talvez" | "nao_vou" | null;
  vestWasherId: number | null;
  vestWasherName: string | null;
}
export type ChargeStatus = "paga" | "parcial" | "informada" | "aberta" | "atrasada";
export interface ChargeItem {
  charge: { id: number; kind: string; competence: string | null; description: string; amountCents: number; dueDate: string };
  coveredCents: number;
  status: ChargeStatus;
}
export interface Account { items: ChargeItem[]; creditCents: number; owedCents: number; overdueCount: number; paidCents: number }
