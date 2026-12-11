"use client";

import Script from "next/script";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Alert, Button, Form } from "react-bootstrap";
import { FeedbackState } from "@/components/ui/FeedbackState";
import { FormInput } from "@/components/ui/FormInput";
import { Loading } from "@/components/ui/Loading";
import { apiRequest } from "@/util/apiRequest";
import { getTokenCookie } from "@/util/getTokenCookie";
import styles from "../pagamentos.module.css";

const campos = [
  { nome: "cardNumber", rotulo: "Número do cartão", placeholder: "Número do cartão" },
  { nome: "expirationDate", rotulo: "Validade", placeholder: "MM/AA" },
  { nome: "securityCode", rotulo: "Código de segurança", placeholder: "CVV" },
] as const;

type CamposMercadoPago = {
  create: (campo: typeof campos[number]["nome"], opcoes: { placeholder: string; srLabel: string; ariaRequired: boolean }) => {
    mount: (id: string) => { unmount: () => void; on: (evento: "binChange", callback: (dados: { bin?: string }) => void) => void };
  };
  createCardToken: (dados: {
    cardholderName: string;
    identificationType: string;
    identificationNumber: string;
  }) => Promise<{ id: string; first_six_digits?: string } | undefined>;
};

type MercadoPagoSdk = {
  fields: CamposMercadoPago;
  getPaymentMethods: (dados: { bin: string }) => Promise<{ results: { id: string; payment_type_id: string }[] }>;
};

type JanelaMercadoPago = Window & {
  MercadoPago?: new (chave: string, opcoes: { locale: string }) => MercadoPagoSdk;
};

const chave = process.env.NEXT_PUBLIC_MERCADO_PAGO_PUBLIC_KEY;

export function AutorizarCartao({ valor, atualizar, mensalidadeId }: {
  valor: string;
  atualizar: () => void;
  mensalidadeId?: string;
}) {
  const id = `cartao-${useId().replace(/[^a-z0-9-]/gi, "")}-`;
  const sdk = useRef<MercadoPagoSdk | null>(null);
  const binCartao = useRef<string | undefined>(undefined);
  const emEnvio = useRef(false);
  const [scriptPronto, setScriptPronto] = useState(false);
  const [nome, setNome] = useState("");
  const [cpf, setCpf] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState("");

  useEffect(() => {
    const MercadoPago = (window as JanelaMercadoPago).MercadoPago;
    if (!scriptPronto || !chave || !MercadoPago) return;
    const mercadoPago = new MercadoPago(chave, { locale: "pt-BR" });
    const { fields } = mercadoPago;
    const montados = campos.map(({ nome, placeholder, rotulo }) => {
      const campo = fields.create(nome, { placeholder, srLabel: rotulo, ariaRequired: true }).mount(id + nome);
      if (nome === "cardNumber" && mensalidadeId) {
        campo.on("binChange", ({ bin }) => { binCartao.current = bin; });
      }
      return campo;
    });
    sdk.current = mercadoPago;
    return () => {
      sdk.current = null;
      binCartao.current = undefined;
      montados.forEach((campo) => campo.unmount());
    };
  }, [id, mensalidadeId, scriptPronto]);

  async function autorizar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (!sdk.current || emEnvio.current) return;
    emEnvio.current = true;
    setEnviando(true);
    setErro("");
    try {
      const sessao = getTokenCookie();
      if (!sessao) throw new Error("Sua sessão expirou. Entre novamente.");
      const documento = cpf.replace(/\D/g, "");
      if (!nome.trim() || documento.length !== 11) throw new Error("Informe o nome e o CPF do titular.");
      const mercadoPago = sdk.current;
      const token = await mercadoPago.fields.createCardToken({
        cardholderName: nome.trim(),
        identificationType: "CPF",
        identificationNumber: documento,
      }).catch(() => { throw new Error("Confira os dados do cartão e do titular."); });
      if (!token?.id) throw new Error("Confira os dados do cartão e do titular.");
      let bandeira: string | undefined;
      if (mensalidadeId) {
        const bin = binCartao.current || token.first_six_digits;
        if (!bin) throw new Error("Não foi possível identificar a bandeira do cartão.");
        const { results } = await mercadoPago.getPaymentMethods({ bin });
        bandeira = results.find((metodo) => metodo.payment_type_id === "credit_card")?.id;
        if (!bandeira) throw new Error("Informe um cartão de crédito aceito pelo Mercado Pago.");
      }
      const resposta = await apiRequest({
        path: mensalidadeId ? `/pagamentos/${mensalidadeId}/credito` : "/pagamentos/ativacao/credito",
        method: "POST",
        body: { token: token.id, ...(bandeira && { bandeira }) },
        headers: { Authorization: `Bearer ${sessao}` },
      });
      const corpo = await resposta.json().catch(() => null) as { message?: string } | null;
      if (!resposta.ok) throw new Error(corpo?.message || "Não foi possível autorizar a assinatura.");
      atualizar();
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : "Não foi possível autorizar a assinatura.");
    } finally {
      emEnvio.current = false;
      setEnviando(false);
    }
  }

  if (!chave) return <Alert variant="warning">A autorização do cartão está indisponível no momento.</Alert>;

  const mensalidade = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(valor));
  return (
    <>
      <Script src="https://sdk.mercadopago.com/js/v2" onReady={() => setScriptPronto(true)}
        onError={() => setErro("Não foi possível carregar os campos do Mercado Pago.")} />
      <Form onSubmit={autorizar} className={styles.formularioCredito}>
        <div className={styles.layoutCredito}>
          <div className={styles.camposCredito}>
            {campos.map(({ nome, rotulo }) => (
              <div key={nome} className={nome === "cardNumber" ? styles.numeroCartao : undefined}>
                <span id={id + nome + "label"} className="form-label d-block">{rotulo}</span>
                <div id={id + nome} className={`form-control ${styles.campoSeguro}`}
                  role="group" aria-labelledby={id + nome + "label"} />
              </div>
            ))}
            <FormInput id={id + "titular"} label="Nome do titular" value={nome} required autoComplete="cc-name"
              onChange={(evento) => setNome(evento.target.value)} />
            <FormInput id={id + "cpf"} label="CPF do titular" value={cpf} required inputMode="numeric"
              onChange={(evento) => setCpf(evento.target.value)} />
          </div>
          <div className={styles.resumoCredito}>
            <div>
              <span className="text-body-secondary small">Mensalidade</span>
              <p className="mb-0"><strong className="fs-4">{mensalidade}</strong> {!mensalidadeId && <span className="small">por mês</span>}</p>
            </div>
            <Button className="starter-button w-100" type="submit" disabled={!scriptPronto || enviando}>
              {enviando ? <Loading mode="inline" label="Enviando autorização" /> : mensalidadeId ? "Pagar mensalidade" : "Autorizar cobrança"}
            </Button>
          </div>
        </div>
      </Form>
      {erro && <FeedbackState variant="error" title="Falha na autorização" description={erro} show onClose={() => setErro("")} />}
    </>
  );
}
