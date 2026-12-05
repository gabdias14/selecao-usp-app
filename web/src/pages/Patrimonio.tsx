import { useState, type FormEvent } from "react";
import { api, useApi, type Me } from "../api.ts";
import { navigate } from "../router.ts";
import { brl, fullName, fmtDate, toCents } from "../format.ts";
import {
  ASSET_CATEGORIES,
  ASSET_CATEGORY_LABEL,
  ASSET_STATUS,
  ASSET_STATUS_LABEL,
  type AssetCategory,
  type AssetStatus,
} from "../../../shared/constants.ts";
import { Button, Card, cx, Empty, ErrorText, Input, Select, Spinner, Title } from "../components/ui.tsx";

interface AssetRow {
  id: number;
  name: string;
  category: AssetCategory;
  quantity: number;
  purchasedAt: string | null;
  priceCents: number | null;
  status: AssetStatus;
  notes: string | null;
  holderId: number | null;
  holderName: string | null;
  createdBy: number | null;
  lastMoveAt: string | null;
}

interface Person {
  id: number;
  name: string;
  active: boolean;
}

const STATUS_STYLE: Record<AssetStatus, string> = {
  em_uso: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300",
  desgastado: "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300",
  perdido: "bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-300",
  baixado: "bg-slate-200 text-slate-600 dark:bg-white/10 dark:text-slate-400",
};

function StatusPill({ status }: { status: AssetStatus }) {
  return <span className={cx("rounded-full px-2 py-0.5 text-xs font-semibold", STATUS_STYLE[status])}>{ASSET_STATUS_LABEL[status]}</span>;
}

const holderLabel = (name: string | null) => (name ? `📍 Com ${name}` : "📍 No depósito");

export function Patrimonio({ me }: { me: Me }) {
  const list = useApi<AssetRow[]>("/assets");
  const [adding, setAdding] = useState(false);
  const [filter, setFilter] = useState<AssetCategory | "todos" | "comigo">("todos");

  if (!list.data) return <Spinner />;
  const active = list.data.filter((a) => a.status !== "baixado");
  const total = active.reduce((s, a) => s + (a.priceCents ?? 0), 0);
  const shown = list.data.filter((a) =>
    filter === "todos" ? a.status !== "baixado" : filter === "comigo" ? a.holderId === me.id : a.category === filter,
  );
  const mine = list.data.filter((a) => a.holderId === me.id && a.status !== "baixado").length;

  return (
    <>
      <div className="grid grid-cols-3 gap-3">
        <Card>
          <p className="text-xs text-slate-500">Itens</p>
          <p className="text-xl font-bold tabular-nums">{active.reduce((s, a) => s + a.quantity, 0)}</p>
        </Card>
        <Card>
          <p className="text-xs text-slate-500">Valor pago</p>
          <p className="text-xl font-bold tabular-nums">{brl(total)}</p>
        </Card>
        <Card>
          <p className="text-xs text-slate-500">Comigo</p>
          <p className="text-xl font-bold tabular-nums">{mine}</p>
        </Card>
      </div>

      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
        {(["todos", "comigo", ...ASSET_CATEGORIES] as const).map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={cx(
              "shrink-0 rounded-full px-3 py-1.5 text-sm font-medium",
              filter === f ? "bg-navy-900 text-white dark:bg-gold-400 dark:text-navy-950" : "bg-white ring-1 ring-slate-200 dark:bg-white/10 dark:ring-0",
            )}
          >
            {f === "todos" ? "Todos" : f === "comigo" ? "Comigo" : ASSET_CATEGORY_LABEL[f]}
          </button>
        ))}
      </div>

      <Button variant={adding ? "secondary" : "primary"} className="w-full" onClick={() => setAdding(!adding)}>
        {adding ? "Fechar" : "+ Cadastrar material"}
      </Button>
      {adding && (
        <NewAsset
          onDone={() => {
            setAdding(false);
            list.reload();
          }}
        />
      )}

      <Card>
        {shown.length === 0 && <Empty>Nenhum material aqui.</Empty>}
        <ul className="divide-y divide-slate-100 dark:divide-white/10">
          {shown.map((a) => (
            <li key={a.id}>
              <button className="flex w-full items-start gap-3 py-3 text-left" onClick={() => navigate(`/patrimonio/${a.id}`)}>
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    {a.quantity > 1 && <span className="tabular-nums">{a.quantity}× </span>}
                    {a.name}
                  </p>
                  <p className={cx("text-sm", a.holderId === me.id ? "font-semibold text-navy-700 dark:text-gold-300" : "text-slate-500")}>
                    {holderLabel(a.holderName)}
                  </p>
                  <p className="text-xs text-slate-500">
                    {ASSET_CATEGORY_LABEL[a.category]}
                    {a.purchasedAt && ` · comprado em ${fmtDate(a.purchasedAt)}/${a.purchasedAt.slice(0, 4)}`}
                    {a.priceCents != null && ` · ${brl(a.priceCents)}`}
                  </p>
                </div>
                <StatusPill status={a.status} />
              </button>
            </li>
          ))}
        </ul>
      </Card>

      <VestRanking />
    </>
  );
}

function NewAsset({ onDone }: { onDone: () => void }) {
  const people = useApi<Person[]>("/athletes");
  const [f, setF] = useState({
    name: "",
    category: "bola" as AssetCategory,
    quantity: "1",
    purchasedAt: "",
    price: "",
    holderId: "",
    notes: "",
  });
  const [error, setError] = useState("");
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      await api("/assets", {
        body: {
          name: f.name,
          category: f.category,
          quantity: Number(f.quantity) || 1,
          purchasedAt: f.purchasedAt || null,
          priceCents: f.price ? toCents(f.price) : null,
          holderId: f.holderId ? Number(f.holderId) : null,
          notes: f.notes || null,
        },
      });
      onDone();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <Card>
      <Title>Novo material</Title>
      <form onSubmit={submit} className="grid grid-cols-2 gap-3">
        <Input label="O que é" value={f.name} onChange={set("name")} required placeholder="Ex.: Bola Molten H3 oficial" className="col-span-2" />
        <Select label="Categoria" value={f.category} onChange={set("category")}>
          {ASSET_CATEGORIES.map((c) => (
            <option key={c} value={c}>{ASSET_CATEGORY_LABEL[c]}</option>
          ))}
        </Select>
        <Input label="Quantidade" type="number" min={1} value={f.quantity} onChange={set("quantity")} />
        <Input label="Comprado em" type="date" value={f.purchasedAt} onChange={set("purchasedAt")} />
        <Input label="Valor total (R$)" inputMode="decimal" value={f.price} onChange={set("price")} placeholder="opcional" />
        <Select label="Com quem está" value={f.holderId} onChange={set("holderId")} className="col-span-2">
          <option value="">No depósito / CEPEUSP</option>
          {people.data
            ?.filter((p) => p.active)
            .map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
        </Select>
        <Input label="Observação" value={f.notes} onChange={set("notes")} placeholder="Ex.: 12 coletes laranja, numerados" className="col-span-2" />
        <div className="col-span-2">
          <ErrorText>{error}</ErrorText>
        </div>
        <Button className="col-span-2">Cadastrar</Button>
      </form>
    </Card>
  );
}

function VestRanking() {
  const { data } = useApi<{ userId: number; name: string; nickname: string | null; count: number; lastAt: string | null }[]>(
    "/vests/ranking",
  );
  if (!data) return null;
  const max = Math.max(1, ...data.map((d) => d.count));
  return (
    <Card>
      <Title>🦺 Escala dos coletes</Title>
      <p className="mb-3 text-xs text-slate-500">Quantas vezes cada um levou os coletes para lavar. A sugestão de cada treino vai para quem lavou menos.</p>
      <ul className="space-y-1.5">
        {data.map((d) => (
          <li key={d.userId} className="flex items-center gap-2 text-sm">
            <span className="w-40 shrink-0 truncate" title={fullName(d.name, d.nickname)}>{fullName(d.name, d.nickname)}</span>
            <div className="h-2 flex-1 rounded-full bg-slate-100 dark:bg-white/10">
              <div className="h-2 rounded-full bg-navy-700 dark:bg-gold-400" style={{ width: `${(d.count / max) * 100}%` }} />
            </div>
            <span className="w-6 text-right tabular-nums">{d.count}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

// ---------- Detalhe do item ----------

interface AssetDetailData {
  asset: Omit<AssetRow, "holderName" | "lastMoveAt">;
  moves: { id: number; movedAt: string; note: string | null; toName: string | null; byName: string | null }[];
}

export function AssetDetail({ id, me }: { id: number; me: Me }) {
  const { data, reload } = useApi<AssetDetailData>(`/assets/${id}`);
  const people = useApi<Person[]>("/athletes");
  const [to, setTo] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  if (!data) return <Spinner />;

  const { asset, moves } = data;
  const admin = me.role !== "atleta";
  const canEdit = admin || asset.createdBy === me.id;
  const holder = moves[0]?.toName ?? null;

  async function move(toUserId: number | null, why?: string) {
    setError("");
    try {
      await api(`/assets/${id}/move`, { body: { toUserId, note: why ?? note } });
      setNote("");
      setTo("");
      reload();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function setStatus(status: AssetStatus) {
    try {
      await api(`/assets/${id}`, { method: "PATCH", body: { status } });
      reload();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <>
      <button className="text-sm text-navy-700 dark:text-gold-300" onClick={() => navigate("/patrimonio")}>
        ← Patrimônio
      </button>
      <Card>
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-xs text-slate-500">{ASSET_CATEGORY_LABEL[asset.category]}</p>
            <h1 className="text-xl font-bold">
              {asset.quantity > 1 && `${asset.quantity}× `}
              {asset.name}
            </h1>
          </div>
          <StatusPill status={asset.status} />
        </div>
        <p className="mt-2 font-semibold">{holderLabel(asset.holderId === null ? null : holder)}</p>
        <dl className="mt-2 grid grid-cols-2 gap-2 text-sm">
          <div>
            <dt className="text-xs text-slate-500">Comprado em</dt>
            <dd>{asset.purchasedAt ? `${fmtDate(asset.purchasedAt)}/${asset.purchasedAt.slice(0, 4)}` : "—"}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Valor</dt>
            <dd>{asset.priceCents != null ? brl(asset.priceCents) : "—"}</dd>
          </div>
        </dl>
        {asset.notes && <p className="mt-2 text-sm">{asset.notes}</p>}
      </Card>

      {asset.status !== "baixado" && (
        <Card>
          <Title>Passar adiante</Title>
          <div className="grid gap-2">
            {asset.holderId !== me.id && (
              <Button onClick={() => move(me.id, "Peguei")}>Está comigo agora</Button>
            )}
            <Select label="Passar para" value={to} onChange={(e) => setTo(e.target.value)}>
              <option value="">Escolha…</option>
              <option value="deposito">Devolver ao depósito</option>
              {people.data
                ?.filter((p) => p.active && p.id !== asset.holderId)
                .map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
            </Select>
            <Input label="Observação (opcional)" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ex.: levou para o jogo de sábado" />
            <Button variant="secondary" disabled={!to} onClick={() => move(to === "deposito" ? null : Number(to))}>
              Registrar
            </Button>
          </div>
          <ErrorText>{error}</ErrorText>
        </Card>
      )}

      {canEdit && (
        <Card>
          <Title>Estado do material</Title>
          <div className="grid grid-cols-2 gap-2">
            {ASSET_STATUS.filter((s) => admin || s !== "baixado").map((s) => (
              <Button key={s} variant={asset.status === s ? "primary" : "secondary"} onClick={() => setStatus(s)}>
                {ASSET_STATUS_LABEL[s]}
              </Button>
            ))}
          </div>
        </Card>
      )}

      <Card>
        <Title>Histórico</Title>
        <ol className="space-y-3 border-l-2 border-slate-200 pl-4 dark:border-white/10">
          {moves.map((m) => (
            <li key={m.id} className="text-sm">
              <p className="font-medium">{m.toName ? `→ ${m.toName}` : "→ Depósito"}</p>
              <p className="text-xs text-slate-500">
                {new Date(m.movedAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" })}
                {m.byName && ` · registrado por ${m.byName}`}
                {m.note && ` · ${m.note}`}
              </p>
            </li>
          ))}
        </ol>
      </Card>
    </>
  );
}
