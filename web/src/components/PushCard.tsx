import { useState } from "react";
import { usePush } from "../push.ts";
import { Button, Card, ErrorText, Title } from "./ui.tsx";

const WHAT = "treino ou jogo marcado, cancelamento, coletes, pós-treino e mensalidade";

/** No Perfil: liga/desliga as notificações deste aparelho e explica o que fazer quando não dá. */
export function PushCard() {
  const { state, error, enable, disable } = usePush();
  if (state === "loading") return null;
  return (
    <Card>
      <Title>Notificações</Title>
      <PushBody state={state} enable={enable} disable={disable} />
      <ErrorText>{error}</ErrorText>
    </Card>
  );
}

function PushBody({ state, enable, disable }: Pick<ReturnType<typeof usePush>, "state" | "enable" | "disable">) {
  switch (state) {
    case "on":
      return (
        <div className="space-y-3">
          <p className="text-sm">✅ Ativadas neste aparelho. Você recebe aviso de {WHAT}.</p>
          <Button variant="secondary" onClick={disable}>
            Desativar neste aparelho
          </Button>
        </div>
      );
    case "off":
      return (
        <div className="space-y-3">
          <p className="text-sm text-slate-600 dark:text-slate-300">Receba no celular aviso de {WHAT}.</p>
          <Button onClick={enable}>🔔 Ativar notificações</Button>
        </div>
      );
    case "ios-install":
      return <IosSteps />;
    case "denied":
      return (
        <p className="text-sm text-slate-600 dark:text-slate-300">
          As notificações estão bloqueadas para este site. Libere nas configurações do navegador (ícone de cadeado ao lado do endereço →
          Notificações → Permitir) e volte aqui.
        </p>
      );
    default:
      return <p className="text-sm text-slate-600 dark:text-slate-300">Este navegador não recebe notificações. No Android, use o Chrome.</p>;
  }
}

function IosSteps() {
  return (
    <div className="space-y-2 text-sm text-slate-600 dark:text-slate-300">
      <p>No iPhone, as notificações só chegam com o app instalado na Tela de Início:</p>
      <ol className="list-decimal space-y-1 pl-5">
        <li>Abra este site no <b>Safari</b>.</li>
        <li>
          Toque em <b>Compartilhar</b> (o quadrado com a seta para cima).
        </li>
        <li>
          Escolha <b>Adicionar à Tela de Início</b>.
        </li>
        <li>Abra o app pelo ícone novo e volte aqui em Perfil.</li>
      </ol>
      <p className="text-xs">Precisa do iOS 16.4 ou mais novo.</p>
    </div>
  );
}

/** Na Início: um lembrete discreto enquanto as notificações estiverem desligadas. */
export function PushBanner() {
  const { state, error, enable } = usePush();
  const [hidden, setHidden] = useState(() => localStorage.getItem("push-banner-hidden") === "1");
  if (hidden || (state !== "off" && state !== "ios-install")) return null;
  const hide = () => {
    localStorage.setItem("push-banner-hidden", "1");
    setHidden(true);
  };
  return (
    <Card className="border-l-4 border-gold-400">
      <div className="flex items-start gap-3">
        <span className="text-2xl">🔔</span>
        <div className="flex-1 space-y-2">
          <p className="text-sm font-semibold">Ative as notificações</p>
          {state === "off" ? (
            <>
              <p className="text-sm text-slate-600 dark:text-slate-300">Fique sabendo de treino novo, cancelamento, coletes e mensalidade.</p>
              <Button onClick={enable}>Ativar</Button>
            </>
          ) : (
            <p className="text-sm text-slate-600 dark:text-slate-300">
              No iPhone: Safari → Compartilhar → <b>Adicionar à Tela de Início</b>, depois abra pelo ícone e ative em Perfil.
            </p>
          )}
          <ErrorText>{error}</ErrorText>
        </div>
        <button onClick={hide} className="text-slate-400" aria-label="Fechar">
          ✕
        </button>
      </div>
    </Card>
  );
}
