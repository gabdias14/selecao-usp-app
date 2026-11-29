import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Button } from "./ui.tsx";

export function PixBox({ code }: { code: string }) {
  const [qr, setQr] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    QRCode.toDataURL(code, { margin: 1, width: 240 }).then(setQr);
  }, [code]);

  return (
    <div className="space-y-3 text-center">
      {qr && <img src={qr} alt="QR Code Pix" className="mx-auto size-48 rounded-lg bg-white p-1" />}
      <Button
        className="w-full"
        onClick={async () => {
          await navigator.clipboard.writeText(code);
          setCopied(true);
          setTimeout(() => setCopied(false), 2500);
        }}
      >
        {copied ? "Copiado ✓" : "Copiar Pix copia e cola"}
      </Button>
    </div>
  );
}
