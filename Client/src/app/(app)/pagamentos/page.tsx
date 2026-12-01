"use client";

import { useEffect, useRef, useState } from "react";
import { Alert, Badge, Button, Card } from "react-bootstrap";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { Loading } from "@/components/ui/Loading";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { apiRequest } from "@/util/apiRequest";
import { getTokenCookie } from "@/util/getTokenCookie";
import styles from "./pagamentos.module.css";

type Mensalidade = {
  id: string;
  competencia: string;
  vencimento: string;
  valor: string;
  quitado_em: string | null;
  status_reembolso: "REEMBOLSADO" | "PARCIAL" | null;
  tentativa_status: string | null;
  expira_em: string | null;
  qr_code: string | null;
  qr_code_base64: string | null;
};

type Pagamentos = {
  metodo: string;
  status: string;
  geracao_inicial: string | null;
  intervalo: number;
  mensalidades: Mensalidade[];
};

const moeda = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const dataBR = (data: string) => data.split("-").reverse().join("/");
const competenciaBR = (data: string) => dataBR(data.slice(0, 7));
const formatoHoje = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" });

function statusMensalidade(item: Mensalidade) {
  if (item.status_reembolso === "REEMBOLSADO") return <Badge bg="secondary">Reembolsado</Badge>;
  if (item.status_reembolso === "PARCIAL") return <Badge bg="info" text="dark">Reembolso parcial</Badge>;
  if (item.quitado_em) return <Badge bg="success">Pago</Badge>;
  if (item.vencimento < formatoHoje.format(new Date())) return <Badge bg="danger">Atrasado</Badge>;
  return <Badge bg="warning" text="dark">Pendente</Badge>;
}

const colunas: DataTableColumn<Mensalidade>[] = [
  { key: "competencia", header: "Competência", render: (item) => competenciaBR(item.competencia) },
  { key: "vencimento", header: "Vencimento", render: (item) => dataBR(item.vencimento) },
  { key: "valor", header: "Valor", render: (item) => moeda.format(Number(item.valor)) },
  { key: "status", header: "Status", render: statusMensalidade },
];

async function carregar(path: string, signal: AbortSignal, method: "GET" | "POST" = "GET") {
  const token = getTokenCookie();
  if (!token) throw new Error("Sua sessão expirou. Entre novamente.");
  const resposta = await apiRequest({ path, method, signal, headers: { Authorization: `Bearer ${token}` } });
  const corpo = (await resposta.json()) as { message?: string; data?: Pagamentos };
  if (!resposta.ok || !Array.isArray(corpo.data?.mensalidades)) {
    throw new Error(corpo.message || "Não foi possível consultar os pagamentos.");
  }
  return corpo.data;
}

export default function PagamentosPage() {
  const [pagamentos, setPagamentos] = useState<Pagamentos>();
  const [pagina, setPagina] = useState(1);
  const [recarregar, setRecarregar] = useState(0);
  const [carregando, setCarregando] = useState(true);
  const [ocupado, setOcupado] = useState<string>();
  const [erro, setErro] = useState("");
  const [mensagem, setMensagem] = useState("");
  const [agora, setAgora] = useState(Date.now);
  const envio = useRef<AbortController | null>(null);
  const consulta = useRef<AbortController | null>(null);
  const anteriores = useRef<Mensalidade[]>([]);
  const mensalidades = pagamentos?.mensalidades ?? [];
  const abertas = mensalidades.filter((item) => !item.quitado_em);
  const temPix = abertas.some((item) => item.qr_code);
  const podeAtivar = pagamentos?.metodo === "PIX" && pagamentos.status === "PENDENTE" && mensalidades.length === 0;

  useEffect(() => {
    if (!temPix) return;
    const relogio = window.setInterval(() => setAgora(Date.now()), 1000);
    return () => window.clearInterval(relogio);
  }, [temPix]);

  useEffect(() => {
    if (ocupado) return;
    const controle = new AbortController();
    consulta.current = controle;
    let timer: number | undefined;
    let intervalo: number | undefined;

    async function atualizar() {
      try {
        const dados = await carregar("/pagamentos", controle.signal);
        if (controle.signal.aborted) return;
        if (dados.mensalidades.some((item) => item.quitado_em && anteriores.current.some((anterior) =>
          anterior.id === item.id && !anterior.quitado_em))) {
          setMensagem("Pagamento realizado com sucesso.");
          window.dispatchEvent(new Event("pix-confirmado"));
        }
        anteriores.current = dados.mensalidades;
        setPagamentos(dados);
        setAgora(Date.now());
        setErro("");
        intervalo = dados.metodo === "PIX" && dados.mensalidades.some((item) => !item.quitado_em)
          ? Math.max(60, dados.intervalo) : undefined;
      } catch (falha) {
        if (!controle.signal.aborted) {
          setErro(falha instanceof Error ? falha.message : "Falha ao consultar os pagamentos.");
        }
      } finally {
        if (!controle.signal.aborted) {
          setCarregando(false);
          if (intervalo) timer = window.setTimeout(atualizar, intervalo * 1000);
        }
      }
    }

    void atualizar();
    return () => {
      controle.abort();
      window.clearTimeout(timer);
    };
  }, [ocupado, recarregar]);

  useEffect(() => () => envio.current?.abort(), []);

  async function solicitar(id: string) {
    if (envio.current) return;
    consulta.current?.abort();
    const controle = new AbortController();
    envio.current = controle;
    setOcupado(id);
    setErro("");
    try {
      const dados = await carregar(`/pagamentos/${id}/pix`, controle.signal, "POST");
      if (!controle.signal.aborted) {
        anteriores.current = dados.mensalidades;
        setPagamentos(dados);
        setAgora(Date.now());
        if (dados.mensalidades.some((item) => (item.id === id || id === "ativacao") && item.quitado_em)) {
          setMensagem("Pagamento realizado com sucesso.");
          window.dispatchEvent(new Event("pix-confirmado"));
        }
      }
    } catch (falha) {
      if (!controle.signal.aborted) setErro(falha instanceof Error ? falha.message : "Falha ao solicitar o Pix.");
    } finally {
      envio.current = null;
      if (!controle.signal.aborted) setOcupado(undefined);
    }
  }

  return (
    <div className={`audit-page ${styles.pagina}`}>
      <SectionHeader eyebrow="Minha Organização" title="Pagamentos" description="Consulte suas mensalidades e pague via Pix." />
      <div className={styles.conteudo}>
        {erro && <Alert variant="danger" className="mb-0">{erro}</Alert>}
        {mensagem && <Alert variant="success" className="mb-0" onClose={() => setMensagem("")} dismissible>{mensagem}</Alert>}
        {carregando && <Card className="app-card"><Card.Body><Loading label="Carregando pagamentos" /></Card.Body></Card>}
        {pagamentos && abertas.length === 0 && (
          <Card className="app-card">
            <Card.Body>
              <div className="card-heading">
                <h2>{podeAtivar ? "Ative sua conta via Pix" : "Nenhuma mensalidade em aberto"}</h2>
                {pagamentos.metodo === "PIX" && pagamentos.status === "PENDENTE" && (
                  <Badge bg="warning" text="dark">Organização pendente</Badge>
                )}
                {pagamentos.metodo === "PIX" && pagamentos.status === "ATRASADO" && (
                  <Badge bg="danger">Organização em atraso</Badge>
                )}
              </div>
              {podeAtivar ? (
                <>
                  <p>Gere o Pix da sua primeira mensalidade. O acesso será liberado após a confirmação do pagamento.</p>
                  <Button className="starter-button" disabled={!!ocupado} onClick={() => void solicitar("ativacao")}>
                    {ocupado ? "Gerando Pix…" : "Gerar Pix"}
                  </Button>
                </>
              ) : pagamentos.metodo === "PIX" && mensalidades.length === 0 && pagamentos.geracao_inicial && (
                <p className="mb-0">
                  {pagamentos.geracao_inicial > formatoHoje.format(new Date())
                    ? `A primeira mensalidade está prevista para ${dataBR(pagamentos.geracao_inicial)}. O botão Gerar Pix estará disponível quando ela for gerada.`
                    : "O botão Gerar Pix estará disponível assim que a primeira mensalidade for gerada."}
                </p>
              )}
            </Card.Body>
          </Card>
        )}
        {abertas.map((item) => {
          const restante = item.expira_em ? Math.max(0, Math.ceil((Date.parse(item.expira_em) - agora) / 1000)) : 0;
          const pixAtivo = !item.quitado_em && restante > 0 && !!item.qr_code;
          const verificando = item.tentativa_status === "CRIANDO" || item.tentativa_status === "PENDENTE";
          return (
            <Card key={item.id} className="app-card">
              <Card.Body>
                <div className="card-heading">
                  <h2>Mensalidade de {competenciaBR(item.competencia)}</h2>
                  {statusMensalidade(item)}
                </div>
                <p className="mb-1 fs-4 fw-semibold">{moeda.format(Number(item.valor))}</p>
                <p className="text-body-secondary">Vencimento em {dataBR(item.vencimento)}</p>
                {pixAtivo ? (
                  <div className={styles.pix}>
                    {item.qr_code_base64 && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={`data:image/png;base64,${item.qr_code_base64}`} width={200} height={200} alt="QR Code para pagamento via Pix" className="d-block mb-2" />
                    )}
                    <div className={styles.codigo}>
                    <p>Escaneie o QR Code no aplicativo do seu banco ou use o código Pix copia e cola.</p>
                    <p className="text-body-secondary">Expira em {Math.floor(restante / 60)}:{String(restante % 60).padStart(2, "0")}</p>
                    <Button className="starter-button" onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(item.qr_code ?? "");
                        setMensagem("Código Pix copiado.");
                      } catch {
                        setErro("Não foi possível copiar o código Pix.");
                      }
                    }}>Copiar código Pix</Button>
                    <input className="form-control mt-2" aria-label="Código Pix copia e cola" readOnly value={item.qr_code ?? ""} />
                    </div>
                  </div>
                ) : pagamentos?.metodo === "PIX" ? (
                  verificando ? <p role="status" className="mb-0">
                    {item.tentativa_status === "CRIANDO" ? "Preparando seu Pix…" : "Aguardando atualização do Mercado Pago."}
                  </p> :
                    <Button className="starter-button" disabled={!!ocupado} onClick={() => void solicitar(item.id)}>
                      {ocupado === item.id ? "Gerando Pix…" : item.tentativa_status ? "Gerar novo Pix" : "Gerar Pix"}
                    </Button>
                ) : <p className="mb-0">O método de pagamento da sua organização não é Pix.</p>}
              </Card.Body>
            </Card>
          );
        })}
        {pagamentos && (
          <Card className="app-card">
            <Card.Body>
              <DataTable header={<div className="card-heading d-flex flex-wrap gap-2 w-100">
                <h2>Histórico de mensalidades</h2>
                <Button size="sm" variant="outline-secondary" disabled={!!ocupado}
                  onClick={() => setRecarregar((valor) => valor + 1)}>Atualizar histórico</Button>
              </div>}
                columns={colunas} data={mensalidades} getRowKey={(item) => item.id}
                page={pagina} onPageChange={setPagina} emptyMessage="Nenhuma mensalidade no histórico." />
            </Card.Body>
          </Card>
        )}
      </div>
    </div>
  );
}
