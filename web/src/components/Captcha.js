'use client';

import { useEffect, useRef, useState } from 'react';

// Cloudflare Turnstile. Sem NEXT_PUBLIC_TURNSTILE_SITE_KEY nada é carregado nem exigido.
const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

export const captchaEnabled = Boolean(SITE_KEY);

let loading = null;

function loadTurnstile() {
  loading ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT;
    script.onload = () => resolve(window.turnstile);
    script.onerror = () => {
      loading = null;
      script.remove();
      reject(new Error('Turnstile não carregou.'));
    };
    document.head.append(script);
  });
  return loading;
}

// Cada token vale um envio: troque a `key` do componente para pedir outro.
export function Captcha({ onToken }) {
  const boxRef = useRef(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!SITE_KEY) return;
    let active = true;
    let widgetId;

    loadTurnstile()
      .then((turnstile) => {
        if (!active) return;
        widgetId = turnstile.render(boxRef.current, {
          sitekey: SITE_KEY,
          language: 'pt-br',
          appearance: 'interaction-only',
          callback: (token) => {
            setFailed(false);
            onToken(token);
          },
          'expired-callback': () => onToken(null),
          'error-callback': () => {
            onToken(null);
            setFailed(true);
          },
        });
      })
      .catch(() => active && setFailed(true));

    return () => {
      active = false;
      if (widgetId) window.turnstile.remove(widgetId);
    };
  }, [onToken]);

  if (!SITE_KEY) return null;

  return (
    <div>
      <div ref={boxRef} />
      {failed && (
        <p role="alert" className="text-sm text-amber-950">
          A verificação de segurança não carregou. Desative bloqueadores nesta página e recarregue.
        </p>
      )}
    </div>
  );
}
