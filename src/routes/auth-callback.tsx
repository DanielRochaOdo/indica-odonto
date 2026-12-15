import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/auth-callback")({ ssr: false, component: AuthCallback });

function AuthCallback() {
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const params = new URLSearchParams(window.location.search);
        if (params.has("error")) throw new Error(params.get("error_description") || "O login com Sprint Art não foi autorizado.");
        // Supabase initializes the PKCE exchange before resolving getSession().
        const { data, error } = await supabase.auth.getSession();
        if (error) throw error;
        if (!data.session) throw new Error("O login não gerou uma sessão. Volte e tente novamente.");
        const verified = await supabase.auth.getUser();
        if (verified.error || !verified.data.user) throw new Error("Não foi possível confirmar sua sessão.", { cause: verified.error });
        if (alive) await navigate({ to: "/", replace: true });
      } catch (failure) {
        console.error("[Integração] Falha no login compartilhado", failure);
        if (alive) setError(failure instanceof Error ? failure.message : "Falha inesperada no login compartilhado.");
      }
    })();
    return () => { alive = false; };
  }, [navigate]);
  return <main className="flex min-h-screen items-center justify-center p-6">
    {error ? <div role="alert" className="space-y-3"><p>{error}</p><a href="/auth" className="underline">Voltar ao login</a></div>
      : <p role="status">Concluindo login com Sprint Art...</p>}
  </main>;
}
