import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { loadIndicatorProjectContext } from "@/lib/sprintart.functions";
import { isProjectFrameMessage, projectUrl, type IndicatorProjectTarget, type LinkedProject } from "@/lib/sprintart-contract";
import { signInWithSprintart } from "@/lib/sprintart-auth";
import { reportError, errorMessage } from "@/lib/errors";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

export function IndicatorProjectsDialog({ target, onClose, onCreated }: {
  target: IndicatorProjectTarget;
  onClose: () => void;
  onCreated: (project: LinkedProject, sprintartUrl: string) => void;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [channel, setChannel] = useState(() => crypto.randomUUID());
  const [ready, setReady] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [frameError, setFrameError] = useState<string | null>(null);
  const [loginError, setLoginError] = useState<string | null>(null);
  const query = useQuery({
    queryKey: ["indicator-project-context", target.indicatorId, target.month],
    queryFn: () => loadIndicatorProjectContext({ data: target }),
    gcTime: 0, staleTime: 0, retry: false,
    refetchOnWindowFocus: false, refetchOnReconnect: false,
  });
  const data = query.data;
  useEffect(() => {
    if (query.error) reportError("Erro ao conectar projetos", query.error, target);
  }, [query.error, target]);
  useEffect(() => {
    if (!data) return;
    const expectedOrigin = new URL(data.sprintartUrl).origin;
    const receive = (event: MessageEvent) => {
      if (!isProjectFrameMessage(event, frame.current?.contentWindow ?? null, expectedOrigin, channel)) return;
      switch (event.data.type) {
        case "ready": setReady(true); break;
        case "loaded": setLoaded(true); setFrameError(null); break;
        case "busy": if (typeof event.data.busy === "boolean") setBusy(event.data.busy); break;
        case "cancel": if (!busy) onClose(); break;
        case "refresh": if (!busy) void query.refetch(); break;
        case "error": if (typeof event.data.message === "string") setFrameError(event.data.message); break;
        case "created": {
          const parsed = z.object({ id: z.string().uuid(), titulo: z.string(), status: z.string(), created_at: z.string() }).safeParse(event.data.project);
          if (!parsed.success) {
            setFrameError(reportError("Resposta de criação inválida", parsed.error, target));
            return;
          }
          onCreated(parsed.data, data.sprintartUrl);
          break;
        }
      }
    };
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [data, channel, busy, onClose, onCreated, query.refetch, target]);
  useEffect(() => {
    if (!data || !ready) return;
    if (query.isFetching || query.error) {
      frame.current?.contentWindow?.postMessage({ version: 1, channel, type: "context-state", state: query.isFetching ? "loading" : "error", message: query.error ? errorMessage(query.error) : "Validando dados do indicador..." }, new URL(data.sprintartUrl).origin);
      return;
    }
    frame.current?.contentWindow?.postMessage({ version: 1, channel, type: "context", token: data.token }, new URL(data.sprintartUrl).origin);
  }, [data, ready, channel, query.isFetching, query.error]);
  useEffect(() => {
    if (!data || loaded) return;
    const timer = setTimeout(() => setFrameError("O Sprint Art não confirmou o carregamento do formulário. Verifique a conexão e tente novamente."), 15_000);
    return () => clearTimeout(timer);
  }, [data, loaded, channel]);
  const frameUrl = data ? new URL("/integracoes/indicadores", data.sprintartUrl) : null;
  if (frameUrl) {
    frameUrl.searchParams.set("parentOrigin", window.location.origin);
    frameUrl.searchParams.set("channel", channel);
  }
  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
    <DialogContent className="flex h-[96dvh] max-h-[96dvh] w-[96vw] max-w-[1600px] flex-col gap-3 overflow-hidden p-3 sm:p-4">
      <DialogHeader className="shrink-0 pr-8">
        <DialogTitle>Projetos do indicador</DialogTitle>
        <DialogDescription>{data ? `${data.origin.indicatorName} · ${data.origin.displayValue} | ${data.origin.periodLabel}` : "Conectando ao Sprint Art..."}</DialogDescription>
      </DialogHeader>
      {query.isFetching && <p role="status" className="text-sm">Validando o indicador e consultando projetos...</p>}
      {query.error && <div className="space-y-2">
        <p role="alert" className="text-sm text-destructive">{errorMessage(query.error)}</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => void query.refetch()}>Tentar novamente</Button>
          <Button onClick={async () => {
            setLoginError(null);
            try { await signInWithSprintart(); }
            catch (error) { setLoginError(reportError("Erro no login compartilhado", error)); }
          }}>Entrar com Sprint Art</Button>
        </div>
      </div>}
      {loginError && <p role="alert" className="text-sm text-destructive">{loginError}</p>}
      {data && !query.error && !query.isFetching && <section aria-label="Projetos vinculados" className="max-h-28 shrink-0 overflow-auto text-sm">
        {data.projects.length ? <ul className="space-y-1">{data.projects.map((project) => <li key={project.id}>
          <a className="text-primary underline" href={projectUrl(data.sprintartUrl, project.id)} target="_blank" rel="noopener noreferrer">{project.titulo}</a>
          <span className="ml-2 text-muted-foreground">{project.status}</span>
        </li>)}</ul> : <p className="text-muted-foreground">Nenhum projeto acessível está vinculado a este indicador e período.</p>}
      </section>}
      {frameError && <div className="space-y-2">
        <p role="alert" className="text-sm text-destructive">{frameError}</p>
        {!loaded && <Button variant="outline" onClick={() => { setChannel(crypto.randomUUID()); setReady(false); setFrameError(null); }}>Carregar formulário novamente</Button>}
      </div>}
      {frameUrl && <iframe key={channel} ref={frame} src={frameUrl.href} title="Criar projeto no Sprint Art" className="min-h-0 w-full flex-1 rounded border bg-background" referrerPolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-forms" />}
    </DialogContent>
  </Dialog>;
}
