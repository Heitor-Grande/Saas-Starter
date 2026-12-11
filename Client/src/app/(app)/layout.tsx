"use client";

import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Sidebar } from "@/components/layout/Sidebar";
import { Loading } from "@/components/ui/Loading";
import { apiRequest } from "@/util/apiRequest";
import { getTokenCookie } from "@/util/getTokenCookie";
import { Alert, Button } from "react-bootstrap";
import styles from "./layout.module.css";

interface DashboardLayoutProps {
  children: ReactNode;
}

export default function DashboardLayout({ children }: DashboardLayoutProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const pathname = usePathname();
  const router = useRouter();
  const [acesso, setAcesso] = useState<{ rota: string; restrito: boolean; podeAcessarPagamentos: boolean }>();
  const [erro, setErro] = useState("");

  useEffect(() => {
    let controle: AbortController | undefined;
    async function verificarAcesso() {
      controle?.abort();
      const consulta = new AbortController();
      controle = consulta;
      setErro("");
      const token = getTokenCookie();
      if (!token) {
        router.replace("/login");
        return;
      }
      try {
        const resposta = await apiRequest({
          path: "/login/acesso",
          method: "GET",
          signal: consulta.signal,
          headers: { Authorization: `Bearer ${token}` },
        });
        if (consulta.signal.aborted) return;
        if (resposta.status === 401) {
          router.replace("/login");
          return;
        }
        if (resposta.status === 403) {
          setAcesso(undefined);
          setErro("Não é possível acessar sua organização. Contate o responsável.");
          return;
        }
        if (!resposta.ok) throw new Error();
        const corpo = (await resposta.json()) as { data?: { restritoAPagamentos?: boolean; podeAcessarPagamentos?: boolean } };
        if (consulta.signal.aborted) return;
        const restrito = corpo.data?.restritoAPagamentos;
        const podeAcessarPagamentos = corpo.data?.podeAcessarPagamentos;
        if (typeof restrito !== "boolean" || typeof podeAcessarPagamentos !== "boolean") throw new Error();
        setAcesso({ rota: pathname, restrito, podeAcessarPagamentos });
        if (restrito && pathname !== "/pagamentos") router.replace("/pagamentos");
        if (!podeAcessarPagamentos && pathname === "/pagamentos") router.replace("/dashboard");
      } catch {
        if (!consulta.signal.aborted) {
          setAcesso(undefined);
          setErro("Não foi possível verificar o acesso. Atualize a página para tentar novamente.");
        }
      }
    }

    void verificarAcesso();
    window.addEventListener("pagamento-atualizado", verificarAcesso);
    return () => {
      controle?.abort();
      window.removeEventListener("pagamento-atualizado", verificarAcesso);
    };
  }, [pathname, router]);

  function handleCloseSidebar() {
    setSidebarOpen(false);
  }

  if (erro) return <main role="alert" className="p-4">{erro}</main>;
  if (acesso?.rota !== pathname || (acesso.restrito && pathname !== "/pagamentos") ||
      (!acesso.podeAcessarPagamentos && pathname === "/pagamentos")) {
    return <Loading label="Verificando acesso" />;
  }
  const restrito = acesso.restrito;

  return (
    <div className={["app-shell", restrito ? styles.restrito : sidebarOpen && "sidebar-mobile-open"].filter(Boolean).join(" ")}>
      {!restrito && <>
      <button
        aria-label="Fechar menu"
        className="sidebar-backdrop"
        onClick={handleCloseSidebar}
        type="button"
      />
      <Sidebar onNavigate={handleCloseSidebar} />
      </>}
      <div className="app-main">
        {!restrito && <button
          aria-expanded={sidebarOpen}
          aria-label={sidebarOpen ? "Fechar menu" : "Abrir menu"}
          className="mobile-menu-button app-shell-menu-button"
          onClick={() => setSidebarOpen((currentValue) => !currentValue)}
          type="button"
        >
          <span aria-hidden="true" />
          <span aria-hidden="true" />
          <span aria-hidden="true" />
        </button>}
        <main className={restrito ? `app-content ${styles.conteudoRestrito}` : "app-content"}>
          {restrito && (
            <Alert variant="warning" role="status" className={`mb-0 ${styles.aviso}`}>
              <span>Regularize o pagamento para acessar as demais áreas.</span>
              <Button type="button" variant="outline-secondary" size="sm" onClick={() => {
              document.cookie = "token=; Max-Age=0; Path=/; SameSite=Lax";
              router.replace("/login");
              }}>Sair</Button>
            </Alert>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}
