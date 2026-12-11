"use client";

import { useEffect, useRef, useState } from "react";
import { Alert, Badge, Button, Card, Modal } from "react-bootstrap";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { FeedbackState } from "@/components/ui/FeedbackState";
import { Loading } from "@/components/ui/Loading";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { apiRequest } from "@/util/apiRequest";
import { getTokenCookie } from "@/util/getTokenCookie";
import { AutorizarCartao } from "./components/AutorizarCartao";
import styles from "./pagamentos.module.css";

type Mensalidade = {
  id: string;
  metodo: "CREDITO" | "PIX";
  pix_verificavel?: boolean;
  cartao_avulso?: boolean;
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
  intervalo_atualizacao_pix_segundos: number;
  mensalidades: Mensalidade[];
  assinatura_status?: string | null;
  assinatura_cancelavel?: boolean;
  pode_alterar_pagamento?: boolean;
  inicio_credito_em?: string | null;
  trocando_pagamento_para?: "PIX" | "CREDITO" | null;
  valor_plano?: string;
};

const moeda = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const dataBR = (data: string) => data.split("-").reverse().join("/");
const competenciaBR = (data: string) => dataBR(data.slice(0, 7));
const formatoHoje = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" });

const statusAssinatura: Record<string, string> = {
  authorized: "Ativa",
  pending: "Aguardando autorização",
  enviando: "Em análise",
  recusada: "Autorização recusada",
  paused: "Pausada",
  cancelled: "Cancelada",
};

function statusMensalidade(item: Mensalidade) {
  if (item.tentativa_status === "TRANSFERIDA") return <Badge bg="secondary">Transferida</Badge>;
  if (item.status_reembolso === "REEMBOLSADO") return <Badge bg="secondary">Reembolsado</Badge>;
  if (item.status_reembolso === "PARCIAL") return <Badge bg="info" text="dark">Reembolso parcial</Badge>;
  if (item.quitado_em) return <Badge bg="success">Pago</Badge>;
  if (item.tentativa_status === "RECUSADO") return <Badge bg="danger">Recusado</Badge>;
  if (item.vencimento < formatoHoje.format(new Date())) return <Badge bg="danger">Atrasado</Badge>;
  return <Badge bg="warning" text="dark">Pendente</Badge>;
}

const colunas: DataTableColumn<Mensalidade>[] = [
  { key: "competencia", header: "Competência", render: (item) => competenciaBR(item.competencia) },
  { key: "vencimento", header: "Vencimento", render: (item) => dataBR(item.vencimento) },
  { key: "valor", header: "Valor", render: (item) => moeda.format(Number(item.valor)) },
  { key: "metodo", header: "Método", render: (item) => item.metodo === "CREDITO" ? "Crédito" : "Pix" },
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
  const [carregando, setCarregando] = useState(true);
  const [ocupado, setOcupado] = useState<string>();
  const [erro, setErro] = useState("");
  const [mensagem, setMensagem] = useState("");
  const [confirmarCancelamento, setConfirmarCancelamento] = useState(false);
  const [mensalidadeCartao, setMensalidadeCartao] = useState<string>();
  const [confirmarTroca, setConfirmarTroca] = useState(false);
  const [erroTroca, setErroTroca] = useState("");
  const [feedbackVerificacaoPix, setFeedbackVerificacaoPix] = useState<{
    variant: "success" | "error";
    title: string;
    description: string;
  }>();
  const [feedbackCancelamento, setFeedbackCancelamento] = useState<{
    variant: "success" | "error";
    description: string;
  }>();
  const [agora, setAgora] = useState(Date.now);
  const envio = useRef<AbortController | null>(null);
  const consulta = useRef<AbortController | null>(null);
  const [versaoConsulta, setVersaoConsulta] = useState(0);
  const statusAnterior = useRef<string | undefined>(undefined);
  const anteriores = useRef<Mensalidade[]>([]);
  const mensalidades = pagamentos?.mensalidades ?? [];
  const abertas = mensalidades.filter((item) => item.metodo === "PIX" && !item.quitado_em);
  const temPix = abertas.some((item) => item.qr_code);
  const temMensalidadesPix = mensalidades.some((item) => item.metodo === "PIX");
  const podeAtivar = pagamentos?.metodo === "PIX" && pagamentos.status === "PENDENTE" && !temMensalidadesPix;
  const rotuloAssinatura = carregando ? "Carregando…" : !pagamentos ? "Indisponível" :
    statusAssinatura[pagamentos.assinatura_status ?? ""] ?? "Sem assinatura";

  useEffect(() => {
    if (!temPix) return;
    const relogio = window.setInterval(() => setAgora(Date.now()), 1000);
    return () => window.clearInterval(relogio);
  }, [temPix]);

  useEffect(() => {
    if (ocupado) return;
    const controle = new AbortController();
    consulta.current = controle;
    let proximaAtualizacao: number | undefined;
    let acompanharCredito = false;
    let intervaloAtualizacaoMs = 5_000;

    async function atualizar() {
      try {
        const dados = await carregar("/pagamentos", controle.signal);
        if (controle.signal.aborted) return;
        acompanharCredito = dados.metodo === "CREDITO";
        intervaloAtualizacaoMs = (dados.intervalo_atualizacao_pix_segundos ?? 5) * 1_000;
        const pagamentoConfirmado = dados.mensalidades.some((item) => item.quitado_em && anteriores.current.some((anterior) =>
          anterior.id === item.id && !anterior.quitado_em));
        if (pagamentoConfirmado || (dados.status === "PAGO" && !!statusAnterior.current && statusAnterior.current !== "PAGO")) {
          setMensagem("Pagamento realizado com sucesso.");
        }
        if (pagamentoConfirmado || dados.status !== statusAnterior.current) {
          window.dispatchEvent(new Event("pagamento-atualizado"));
        }
        statusAnterior.current = dados.status;
        anteriores.current = dados.mensalidades;
        setPagamentos(dados);
        setAgora(Date.now());
        setErro("");
      } catch (falha) {
        if (!controle.signal.aborted) {
          setErro(falha instanceof Error ? falha.message : "Falha ao consultar os pagamentos.");
        }
      } finally {
        if (!controle.signal.aborted) {
          setCarregando(false);
          const agora = Date.now();
          const temPixPendente = anteriores.current.some((item) =>
            !item.quitado_em &&
            item.tentativa_status === "PENDENTE" &&
            item.expira_em &&
            Date.parse(item.expira_em) > agora
          );
          if (temPixPendente || acompanharCredito) {
            proximaAtualizacao = window.setTimeout(atualizar, intervaloAtualizacaoMs);
          }
        }
      }
    }

    void atualizar();
    return () => {
      controle.abort();
      window.clearTimeout(proximaAtualizacao);
    };
  }, [ocupado, versaoConsulta]);

  useEffect(() => () => envio.current?.abort(), []);

  async function solicitar(id: string, verificar = false) {
    if (envio.current) return;
    consulta.current?.abort();
    const controle = new AbortController();
    envio.current = controle;
    setOcupado(verificar ? `verificar-${id}` : id);
    setErro("");
    const troca = id === "reativacao" || id === "trocar-credito";
    try {
      const path = id === "trocar-credito" ? "/pagamentos/troca/credito" :
        id === "reativacao" ? "/pagamentos/reativacao/pix" :
        `/pagamentos/${id}/pix${verificar ? "/verificar" : ""}`;
      const dados = await carregar(path, controle.signal, "POST");
      if (!controle.signal.aborted) {
        anteriores.current = dados.mensalidades;
        setPagamentos(dados);
        setAgora(Date.now());
        if (troca) {
          setConfirmarTroca(false);
          setMensagem("Forma de pagamento alterada.");
        }
        const quitada = dados.mensalidades.some((item) =>
          item.metodo === "PIX" && (item.id === id || id === "ativacao") && item.quitado_em);
        if (quitada) {
          if (verificar) setFeedbackVerificacaoPix({
            variant: "success", title: "Pagamento confirmado",
            description: "O Mercado Pago confirmou o Pix desta mensalidade.",
          });
          else setMensagem("Pagamento realizado com sucesso.");
          window.dispatchEvent(new Event("pagamento-atualizado"));
        } else if (verificar) {
          setMensagem("");
          setErro("");
          setFeedbackVerificacaoPix({
            variant: "error", title: "Pagamento ainda não confirmado",
            description: "O Mercado Pago ainda não confirmou o crédito deste Pix.",
          });
        }
      }
    } catch (falha) {
      if (!controle.signal.aborted) {
        const mensagem = falha instanceof Error ? falha.message : troca ? "Falha ao trocar a forma de pagamento." : "Falha ao solicitar o Pix.";
        if (verificar) setFeedbackVerificacaoPix({
          variant: "error", title: "Falha ao verificar o Pix", description: mensagem,
        });
        else if (troca) {
          setConfirmarTroca(false);
          setErroTroca(mensagem);
        }
        else setErro(mensagem);
      }
    } finally {
      envio.current = null;
      if (!controle.signal.aborted) setOcupado(undefined);
    }
  }

  async function abrirCheckoutCredito() {
    if (ocupado) return;
    setOcupado("checkout");
    setErro("");
    try {
      const token = getTokenCookie();
      if (!token) throw new Error("Sua sessão expirou. Entre novamente.");
      const resposta = await apiRequest({
        path: "/pagamentos/ativacao/credito/checkout",
        method: "GET",
        headers: { Authorization: `Bearer ${token}` },
      });
      const corpo = await resposta.json() as { message?: string; data?: { url?: string } };
      if (!resposta.ok || !corpo.data?.url) throw new Error(corpo.message || "Não foi possível abrir a autorização.");
      window.location.assign(corpo.data.url);
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : "Não foi possível abrir a autorização.");
    } finally {
      setOcupado(undefined);
    }
  }

  async function cancelarAssinatura() {
    if (envio.current || ocupado || !pagamentos?.assinatura_cancelavel) return;
    consulta.current?.abort();
    const controle = new AbortController();
    envio.current = controle;
    setOcupado("cancelamento");
    try {
      const token = getTokenCookie();
      if (!token) throw new Error("Sua sessão expirou. Entre novamente.");
      const resposta = await apiRequest({
        path: "/pagamentos/credito/cancelar",
        method: "POST",
        signal: controle.signal,
        headers: { Authorization: `Bearer ${token}` },
      });
      const corpo = await resposta.json() as { message?: string };
      if (!resposta.ok) throw new Error(corpo.message || "Não foi possível cancelar a assinatura.");
      if (controle.signal.aborted) return;
      setPagamentos({ ...pagamentos, assinatura_status: "cancelled", assinatura_cancelavel: false });
      window.dispatchEvent(new Event("pagamento-atualizado"));
      setFeedbackCancelamento({ variant: "success", description: "As cobranças recorrentes foram encerradas." });
    } catch (falha) {
      if (!controle.signal.aborted) {
        setFeedbackCancelamento({
          variant: "error",
          description: falha instanceof Error ? falha.message : "Não foi possível cancelar a assinatura.",
        });
      }
    } finally {
      envio.current = null;
      if (!controle.signal.aborted) {
        setConfirmarCancelamento(false);
        setOcupado(undefined);
      }
    }
  }

  return (
    <div className={`audit-page ${styles.pagina}`}>
      <SectionHeader eyebrow="Minha Organização" title="Pagamentos" description="Acompanhe suas mensalidades." />
      <div className={styles.conteudo}>
        <Card className="app-card">
          <Card.Body className="d-flex flex-wrap align-items-center gap-2">
            <span className="fw-semibold">Status da assinatura</span>
            <Badge bg={pagamentos?.assinatura_status === "authorized" ? "success" : "secondary"} role="status">
              {rotuloAssinatura}
            </Badge>
          </Card.Body>
        </Card>
        {erro && <Alert variant="danger" className="mb-0">{erro}</Alert>}
        {mensagem && <Alert variant="success" className="mb-0" onClose={() => setMensagem("")} dismissible>{mensagem}</Alert>}
        {carregando && <Card className="app-card"><Card.Body><Loading label="Carregando pagamentos" /></Card.Body></Card>}
        {pagamentos?.metodo === "CREDITO" && (
          <Card className="app-card">
            <Card.Body>
              <div className="card-heading"><h2>Cartão de crédito recorrente</h2></div>
              {pagamentos.inicio_credito_em && <p>Primeiro vencimento da recorrência em {dataBR(pagamentos.inicio_credito_em)}.</p>}
              {pagamentos.pode_alterar_pagamento && !pagamentos.trocando_pagamento_para &&
                (!pagamentos.assinatura_status || ["recusada", "cancelled"].includes(pagamentos.assinatura_status)) && pagamentos.valor_plano && (
                <AutorizarCartao valor={pagamentos.valor_plano}
                  atualizar={() => {
                    setVersaoConsulta((versao) => versao + 1);
                  }} />
              )}
              {pagamentos.assinatura_status === "enviando" && <p role="status">Aguardando a confirmação da solicitação pelo Mercado Pago.</p>}
              {pagamentos.assinatura_status === "paused" && <Alert variant="warning">Sua assinatura está pausada.</Alert>}
              {pagamentos.assinatura_status !== "cancelled" && pagamentos.status === "ATRASADO" && (
                <Alert variant="danger">Há uma mensalidade em atraso ou com pagamento recusado. Consulte o histórico abaixo.</Alert>
              )}
              {pagamentos.assinatura_status === "pending" && (
                <Button type="button" className="starter-button" disabled={!!ocupado} onClick={() => void abrirCheckoutCredito()}>
                  {ocupado === "checkout" ? "Abrindo Mercado Pago…" : "Concluir autorização no Mercado Pago"}
                </Button>
              )}
              {pagamentos.assinatura_status === "authorized" && pagamentos.status === "PENDENTE" && (
                <p role="status">Aguardando a aprovação da primeira mensalidade.</p>
              )}
              {pagamentos.assinatura_status === "authorized" && pagamentos.status === "PAGO" && (
                <p className="mb-0">Assinatura ativa. As próximas mensalidades serão cobradas automaticamente.</p>
              )}
              {pagamentos.assinatura_cancelavel && (
                <Button variant="outline-danger" className="mt-3" disabled={!!ocupado}
                  onClick={() => setConfirmarCancelamento(true)}>
                  Cancelar assinatura
                </Button>
              )}
            </Card.Body>
          </Card>
        )}
        {pagamentos?.pode_alterar_pagamento && (
          <Card className="app-card">
            <Card.Body className="d-flex flex-wrap align-items-center justify-content-between gap-2">
              <div>
                <h2 className="h6 mb-1">Forma de pagamento</h2>
                <span>{pagamentos.metodo === "PIX" ? "Pix" : "Cartão de crédito"}</span>
              </div>
              <Button variant="outline-primary" disabled={!!ocupado} onClick={() => setConfirmarTroca(true)}>
                {pagamentos.trocando_pagamento_para ? "Concluir troca para Pix" : "Trocar forma de pagamento"}
              </Button>
            </Card.Body>
          </Card>
        )}
        {pagamentos?.metodo === "CREDITO" && mensalidades.filter((item) => item.cartao_avulso).map((item) => (
          <Card key={item.id} className="app-card">
            <Card.Body>
              <h2 className="h6">Mensalidade de {competenciaBR(item.competencia)}</h2>
              <p>Vencimento em {dataBR(item.vencimento)} · {moeda.format(Number(item.valor))}</p>
              {mensalidadeCartao === item.id ? (
                <AutorizarCartao valor={item.valor} mensalidadeId={item.id} atualizar={() => {
                  setMensalidadeCartao(undefined);
                  setVersaoConsulta((versao) => versao + 1);
                }} />
              ) : (
                <Button variant="outline-primary" disabled={!!ocupado || !!pagamentos.trocando_pagamento_para ||
                  item.tentativa_status === "CRIANDO" || item.tentativa_status === "PENDENTE"}
                  onClick={() => setMensalidadeCartao(item.id)}>
                  {item.tentativa_status === "CRIANDO" || item.tentativa_status === "PENDENTE" ? "Pagamento em processamento" : "Pagar no cartão"}
                </Button>
              )}
            </Card.Body>
          </Card>
        ))}
        {pagamentos?.metodo === "PIX" && abertas.length === 0 && (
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
              ) : pagamentos.metodo === "PIX" && !temMensalidadesPix && pagamentos.geracao_inicial && (
                <p className="mb-0">
                  {pagamentos.geracao_inicial > formatoHoje.format(new Date())
                    ? `A primeira mensalidade está prevista para ${dataBR(pagamentos.geracao_inicial)}. O botão Gerar Pix estará disponível quando ela for gerada.`
                    : "O botão Gerar Pix estará disponível assim que a primeira mensalidade for gerada."}
                </p>
              )}
            </Card.Body>
          </Card>
        )}
        {pagamentos?.metodo === "PIX" && abertas.map((item) => {
          const restante = item.expira_em ? Math.max(0, Math.ceil((Date.parse(item.expira_em) - agora) / 1000)) : 0;
          const pixAtivo = !item.quitado_em && restante > 0 && !!item.qr_code;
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
                    <Button className="starter-button" disabled={!!ocupado} onClick={() => void solicitar(item.id)}>
                      {ocupado === item.id ? "Gerando Pix…" : item.tentativa_status ? "Gerar novo Pix" : "Gerar Pix"}
                    </Button>
                ) : <p className="mb-0">O método de pagamento da sua organização não é Pix.</p>}
                {item.pix_verificavel && (
                  <Button type="button" variant="outline-primary" className="mt-3" disabled={!!ocupado}
                    onClick={() => void solicitar(item.id, true)}>
                    {ocupado === `verificar-${item.id}` ? <Loading mode="inline" label="Verificando Pix" /> : "Verificar pagamento"}
                  </Button>
                )}
              </Card.Body>
            </Card>
          );
        })}
        {pagamentos && (
          <Card className="app-card">
            <Card.Body>
              <DataTable header={<div className="card-heading d-flex flex-wrap gap-2 w-100">
                <h2>Histórico de mensalidades</h2>
              </div>}
                columns={colunas} data={mensalidades} getRowKey={(item) => `${item.metodo}-${item.id}`}
                page={pagina} onPageChange={setPagina} emptyMessage="Nenhuma mensalidade no histórico." />
            </Card.Body>
          </Card>
        )}
      </div>
      <Modal show={confirmarTroca} onHide={() => setConfirmarTroca(false)} centered
        backdrop={ocupado ? "static" : true} keyboard={!ocupado} aria-labelledby="confirmar-troca-titulo">
        <Modal.Header closeButton={!ocupado}>
          <Modal.Title id="confirmar-troca-titulo">Trocar forma de pagamento</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <p>Deseja mudar para {pagamentos?.metodo === "PIX" ? "cartão de crédito" : "Pix"}?</p>
          <p>As mensalidades em aberto passam para o novo meio com o mesmo valor e vencimento. Mensalidades pagas continuam quitadas.</p>
          {ocupado && <Loading mode="inline" label="Trocando forma de pagamento" />}
        </Modal.Body>
        <Modal.Footer>
          <Button variant="light" disabled={!!ocupado} onClick={() => setConfirmarTroca(false)}>Voltar</Button>
          <Button className="starter-button" disabled={!!ocupado}
            onClick={() => void solicitar(pagamentos?.metodo === "PIX" ? "trocar-credito" : "reativacao")}>
            Confirmar troca
          </Button>
        </Modal.Footer>
      </Modal>
      <Modal show={confirmarCancelamento && !feedbackCancelamento}
        onHide={() => setConfirmarCancelamento(false)} centered
        backdrop={ocupado === "cancelamento" ? "static" : true}
        keyboard={ocupado !== "cancelamento"} aria-labelledby="cancelar-assinatura-titulo">
        <Modal.Header closeButton={ocupado !== "cancelamento"}>
          <Modal.Title id="cancelar-assinatura-titulo">Cancelar assinatura?</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <p>O cancelamento é definitivo, encerra as cobranças recorrentes e restringe o acesso da organização à área de Pagamentos.</p>
          {ocupado === "cancelamento" && <Loading mode="inline" label="Cancelando assinatura" />}
        </Modal.Body>
        <Modal.Footer>
          <Button variant="light" disabled={!!ocupado} onClick={() => setConfirmarCancelamento(false)}>Voltar</Button>
          <Button variant="danger" disabled={!!ocupado || !pagamentos?.assinatura_cancelavel}
            onClick={() => void cancelarAssinatura()}>
            Confirmar cancelamento
          </Button>
        </Modal.Footer>
      </Modal>
      {feedbackCancelamento && (
        <FeedbackState {...feedbackCancelamento}
          title={feedbackCancelamento.variant === "success" ? "Assinatura cancelada" : "Cancelamento não confirmado"}
          onClose={() => setFeedbackCancelamento(undefined)} />
      )}
      {erroTroca && (
        <FeedbackState variant="error" title="Troca de pagamento não concluída" description={erroTroca}
          onClose={() => setErroTroca("")} />
      )}
      {feedbackVerificacaoPix && (
        <FeedbackState {...feedbackVerificacaoPix} onClose={() => setFeedbackVerificacaoPix(undefined)} />
      )}
    </div>
  );
}
