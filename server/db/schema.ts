import {
  boolean,
  date,
  integer,
  pgTable,
  primaryKey,
  serial,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  nickname: text("nickname"),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: text("role", { enum: ["atleta", "tesoureiro", "tecnico"] }).notNull().default("atleta"),
  /** null = usa a mensalidade padrão do time. 0 = isento. */
  monthlyFeeCents: integer("monthly_fee_cents"),
  /** Nome como aparece no extrato do banco, para casar o Pix recebido com o atleta. */
  bankName: text("bank_name"),
  phone: text("phone"),
  /** Identificador da conta Google ("sub"), para quem entra com o Google. */
  googleSub: text("google_sub").unique(),
  active: boolean("active").notNull().default(true),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const sessions = pgTable("sessions", {
  id: text("id").primaryKey(), // sha256 do token do cookie
  userId: integer("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expiresAt: ts("expires_at").notNull(),
});

export const settings = pgTable("settings", {
  id: smallint("id").primaryKey().default(1),
  teamName: text("team_name").notNull().default("Seleção USP"),
  pixKey: text("pix_key").notNull().default(""),
  pixName: text("pix_name").notNull().default(""),
  pixCity: text("pix_city").notNull().default("SAO PAULO"),
  defaultFeeCents: integer("default_fee_cents").notNull().default(4000),
  dueDay: smallint("due_day").notNull().default(10),
});

export const trainings = pgTable(
  "trainings",
  {
    id: serial("id").primaryKey(),
    /** treino, jogo ou outro compromisso do time (reunião, confraternização...). */
    kind: text("kind", { enum: ["treino", "jogo", "outro"] }).notNull().default("treino"),
    /** Ex.: "x Mackenzie — LigaUSP" num jogo, ou "Reunião de planejamento". */
    title: text("title"),
    startsAt: ts("starts_at").notNull(),
    location: text("location").notNull().default("CEPEUSP"),
    notes: text("notes"),
    cancelled: boolean("cancelled").notNull().default(false),
    createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
    /** Quem leva os coletes para lavar depois deste treino. */
    vestWasherId: integer("vest_washer_id").references(() => users.id, { onDelete: "set null" }),
    /** Quando o lembrete de pós-treino foi enviado (para não mandar duas vezes). */
    postReminderSentAt: ts("post_reminder_sent_at"),
  },
  (t) => [index("trainings_starts_at_idx").on(t.startsAt)],
);

/** Patrimônio do time: bolas, coletes, uniformes, equipamentos. */
export const assets = pgTable("assets", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  category: text("category", { enum: ["bola", "colete", "uniforme", "equipamento", "outro"] }).notNull(),
  quantity: integer("quantity").notNull().default(1),
  purchasedAt: date("purchased_at", { mode: "string" }),
  priceCents: integer("price_cents"),
  /** null = guardado no depósito / CEPEUSP. */
  holderId: integer("holder_id").references(() => users.id, { onDelete: "set null" }),
  status: text("status", { enum: ["em_uso", "desgastado", "perdido", "baixado"] }).notNull().default("em_uso"),
  notes: text("notes"),
  createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: ts("created_at").notNull().defaultNow(),
});

/** Histórico de "com quem está": cada troca de mãos vira uma linha. */
export const assetMoves = pgTable(
  "asset_moves",
  {
    id: serial("id").primaryKey(),
    assetId: integer("asset_id")
      .notNull()
      .references(() => assets.id, { onDelete: "cascade" }),
    toUserId: integer("to_user_id").references(() => users.id, { onDelete: "set null" }),
    note: text("note"),
    movedBy: integer("moved_by").references(() => users.id, { onDelete: "set null" }),
    movedAt: ts("moved_at").notNull().defaultNow(),
  },
  (t) => [index("asset_moves_asset_idx").on(t.assetId)],
);

export const attendance = pgTable(
  "attendance",
  {
    trainingId: integer("training_id")
      .notNull()
      .references(() => trainings.id, { onDelete: "cascade" }),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: text("status", { enum: ["vou", "talvez", "nao_vou"] }).notNull(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.trainingId, t.userId] })],
);

export const checkins = pgTable(
  "checkins",
  {
    trainingId: integer("training_id")
      .notNull()
      .references(() => trainings.id, { onDelete: "cascade" }),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    feeling: text("feeling", {
      enum: ["otimo", "tranquilo", "cansado", "exausto", "dolorido"],
    }).notNull(),
    /** Percepção de esforço (escala de Borg CR-10). */
    effort: smallint("effort").notNull(),
    comment: text("comment"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.trainingId, t.userId] })],
);

export const charges = pgTable(
  "charges",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["mensalidade", "avulso"] }).notNull(),
    /** YYYY-MM para mensalidades; null para cobranças avulsas. */
    competence: text("competence"),
    description: text("description").notNull(),
    amountCents: integer("amount_cents").notNull(),
    dueDate: date("due_date", { mode: "string" }).notNull(),
    informedAt: ts("informed_at"),
    cancelled: boolean("cancelled").notNull().default(false),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("charges_user_competence_uq").on(t.userId, t.kind, t.competence)],
);

export const ledger = pgTable(
  "ledger",
  {
    id: serial("id").primaryKey(),
    date: date("date", { mode: "string" }).notNull(),
    kind: text("kind", { enum: ["entrada", "saida"] }).notNull(),
    category: text("category").notNull(),
    description: text("description").notNull(),
    amountCents: integer("amount_cents").notNull(),
    /** Atleta a quem o lançamento se refere (pagamento de mensalidade, empréstimo...). */
    userId: integer("user_id").references(() => users.id, { onDelete: "set null" }),
    source: text("source", { enum: ["manual", "picpay", "planilha"] }).notNull().default("manual"),
    /** Impressão digital da linha do extrato, para não importar duas vezes. */
    externalId: text("external_id").unique(),
    createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("ledger_date_idx").on(t.date), index("ledger_user_idx").on(t.userId)],
);

export const remindersSent = pgTable(
  "reminders_sent",
  {
    chargeId: integer("charge_id")
      .notNull()
      .references(() => charges.id, { onDelete: "cascade" }),
    stage: text("stage").notNull(),
    sentAt: ts("sent_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.chargeId, t.stage] })],
);

/** Celulares/navegadores que aceitaram receber notificação push. Um atleta pode ter vários. */
export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull().unique(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("push_subscriptions_user_idx").on(t.userId)],
);

/**
 * Chaves VAPID do Web Push, geradas sozinhas no primeiro uso.
 * Ficam fora de `settings` porque `/api/settings` é visível para todo o time.
 */
export const pushKeys = pgTable("push_keys", {
  id: smallint("id").primaryKey().default(1),
  publicKey: text("public_key").notNull(),
  privateKey: text("private_key").notNull(),
});
