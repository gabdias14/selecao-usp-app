import { useCallback, useEffect, useState } from "react";
import { api } from "./api.ts";

/**
 * Estado das notificações neste aparelho:
 * - unsupported: navegador sem Web Push;
 * - ios-install: iPhone/iPad fora do app instalado (o iOS só entrega push para app na Tela de Início);
 * - denied: a pessoa bloqueou nas configurações;
 * - on / off.
 */
export type PushState = "loading" | "unsupported" | "ios-install" | "denied" | "on" | "off";

const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isStandalone = () =>
  window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

export function registerServiceWorker() {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch((e) => console.warn("service worker não registrou", e));
  }
}

const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

/** Converte a chave VAPID (base64url) no formato que o navegador quer. */
function keyBytes(base64url: string) {
  const b64 = (base64url + "=".repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function currentState(): Promise<PushState> {
  if (!supported()) return isIos() && !isStandalone() ? "ios-install" : "unsupported";
  if (Notification.permission === "denied") return "denied";
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  if (sub && Notification.permission === "granted") {
    // Reenvia ao servidor: garante que a inscrição está ligada a quem está logado agora.
    await api("/push/subscribe", { body: sub.toJSON() }).catch(() => {});
    return "on";
  }
  return "off";
}

export function usePush() {
  const [state, setState] = useState<PushState>("loading");
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    currentState()
      .then((s) => alive && setState(s))
      .catch(() => alive && setState("unsupported"));
    return () => {
      alive = false;
    };
  }, []);

  const enable = useCallback(async () => {
    setError("");
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setState(permission === "denied" ? "denied" : "off");
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const { publicKey } = await api<{ publicKey: string }>("/push/key");
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
      await api("/push/subscribe", { body: sub.toJSON() });
      setState("on");
      await api("/push/test", { method: "POST" });
    } catch (e) {
      setError((e as Error).message || "Não deu para ativar");
    }
  }, []);

  const disable = useCallback(async () => {
    setError("");
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      await api("/push/unsubscribe", { body: { endpoint: sub.endpoint } }).catch(() => {});
      await sub.unsubscribe();
    }
    setState("off");
  }, []);

  return { state, error, enable, disable };
}
