"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Alert, Button, Card, Col, Form, Row } from "react-bootstrap";
import { FeedbackState } from "@/components/ui/FeedbackState";
import { FormInput } from "@/components/ui/FormInput";
import { Loading } from "@/components/ui/Loading";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { apiRequest } from "@/util/apiRequest";
import { getTokenCookie } from "@/util/getTokenCookie";
import styles from "./configuracoes-globais.module.css";

interface Settings {
  nome_aplicacao: string;
  email_suporte: string | null;
  smtp_servidor: string | null;
  smtp_porta: number | null;
  smtp_usuario: string | null;
  smtp_remetente_nome: string | null;
  smtp_remetente_email: string | null;
  intervalo_faturamento_pix_segundos: number | null;
  intervalo_atualizacao_pix_segundos: number | null;
  intervalo_conciliacao_credito_segundos: number | null;
}
interface ApiResponse<T> {
  message?: string;
  data?: T;
}
function camposEditaveis(dados: Settings): Settings {
  return {
    nome_aplicacao: dados.nome_aplicacao,
    email_suporte: dados.email_suporte,
    smtp_servidor: dados.smtp_servidor,
    smtp_porta: dados.smtp_porta,
    smtp_usuario: dados.smtp_usuario,
    smtp_remetente_nome: dados.smtp_remetente_nome,
    smtp_remetente_email: dados.smtp_remetente_email,
    intervalo_faturamento_pix_segundos:
      dados.intervalo_faturamento_pix_segundos,
    intervalo_atualizacao_pix_segundos:
      dados.intervalo_atualizacao_pix_segundos,
    intervalo_conciliacao_credito_segundos:
      dados.intervalo_conciliacao_credito_segundos,
  };
}

export default function GlobalSettingsPage() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [smtpPassword, setSmtpPassword] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [formError, setFormError] = useState("");
  const [success, setSuccess] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    async function loadSettings() {
      setIsLoading(true);
      setLoadError("");
      try {
        const token = getTokenCookie();
        if (!token)
          throw new Error(
            "Sua sessão não foi encontrada. Entre novamente na conta.",
          );
        const response = await apiRequest({
          path: "/configuracao-global",
          method: "GET",
          headers: { Authorization: `Bearer ${token}` },
        });
        const result = (await response
          .json()
          .catch(() => null)) as ApiResponse<Settings> | null;
        if (!response.ok || !result?.data)
          throw new Error(
            result?.message ||
              "Não foi possível carregar as configurações globais.",
          );
        if (active) setSettings(camposEditaveis(result.data));
      } catch (error) {
        if (active)
          setLoadError(
            error instanceof Error
              ? error.message
              : "Não foi possível carregar as configurações globais.",
          );
      } finally {
        if (active) setIsLoading(false);
      }
    }
    void loadSettings();
    return () => {
      active = false;
    };
  }, [reloadKey]);

  function update<K extends keyof Settings>(field: K, value: Settings[K]) {
    setSettings((current) =>
      current ? { ...current, [field]: value } : current,
    );
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!settings) return;
    const intervalos = [
      settings.intervalo_faturamento_pix_segundos,
      settings.intervalo_atualizacao_pix_segundos,
    ];
    if (
      intervalos.some(
        (valor) =>
          valor === null ||
          !Number.isInteger(valor) ||
          valor < 1 ||
          valor > 2_147_483,
      )
    ) {
      setFormError(
        "Informe os intervalos do Pix em segundos inteiros entre 1 e 2.147.483.",
      );
      return;
    }
    const intervaloCredito = settings.intervalo_conciliacao_credito_segundos;
    if (intervaloCredito === null || !Number.isInteger(intervaloCredito) || intervaloCredito < 1 || intervaloCredito > 240) {
      setFormError("Informe o intervalo da conciliação de crédito em segundos inteiros entre 1 e 240.");
      return;
    }
    setIsSaving(true);
    setFormError("");
    try {
      const token = getTokenCookie();
      if (!token)
        throw new Error(
          "Sua sessão não foi encontrada. Entre novamente na conta.",
        );
      const response = await apiRequest({
        path: "/configuracao-global",
        method: "PUT",
        headers: { Authorization: `Bearer ${token}` },
        body: { ...settings, smtp_senha: smtpPassword || null },
      });
      const result = (await response
        .json()
        .catch(() => null)) as ApiResponse<Settings> | null;
      if (!response.ok || !result?.data)
        throw new Error(
          result?.message ||
            "Não foi possível salvar as configurações globais.",
        );
      setSettings(camposEditaveis(result.data));
      setSmtpPassword("");
      setSuccess("Configurações globais atualizadas com sucesso.");
    } catch (error) {
      setFormError(
        error instanceof Error
          ? error.message
          : "Não foi possível salvar as configurações globais.",
      );
    } finally {
      setIsSaving(false);
    }
  }

  if (isLoading)
    return (
      <div className="audit-page">
        <Loading
          label="Carregando configurações"
          description="Consultando os parâmetros globais."
        />
      </div>
    );
  if (loadError || !settings)
    return (
      <div className="audit-page">
        <Alert variant="danger">
          <p>{loadError || "Configuração global indisponível."}</p>
          <Button
            variant="outline-danger"
            onClick={() => setReloadKey((value) => value + 1)}
          >
            Tentar novamente
          </Button>
        </Alert>
      </div>
    );

  return (
    <div className={`audit-page ${styles.page}`}>
      <SectionHeader
        eyebrow="Sistema"
        title="Configurações Globais"
        description="Defina parâmetros compartilhados por toda a aplicação e suas organizações."
      />
      <Card className={`app-card global-settings-card ${styles.card}`}>
        <Form onSubmit={handleSave}>
          <Card.Body className={styles.body}>
            <section aria-labelledby="global-settings-general">
              <div className="global-settings-section-heading">
                <h2 id="global-settings-general">Informações da aplicação</h2>
                <p>Parâmetros usados como padrão em todas as organizações.</p>
              </div>
              <Row className="g-3">
                <Col md={6}>
                  <FormInput
                    id="applicationName"
                    label="Nome da aplicação"
                    value={settings.nome_aplicacao}
                    maxLength={100}
                    onChange={(event) =>
                      update("nome_aplicacao", event.target.value)
                    }
                    required
                  />
                </Col>
                <Col md={6}>
                  <FormInput
                    id="supportEmail"
                    label="E-mail de suporte"
                    type="email"
                    value={settings.email_suporte ?? ""}
                    maxLength={255}
                    onChange={(event) =>
                      update("email_suporte", event.target.value || null)
                    }
                  />
                </Col>
              </Row>
            </section>
            <div className="global-settings-divider" aria-hidden="true" />
            <section aria-labelledby="global-settings-smtp">
              <div className="global-settings-section-heading">
                <h2 id="global-settings-smtp">Servidor de e-mail</h2>
                <p>
                  Configure o servidor usado pela aplicação para enviar
                  mensagens.
                </p>
              </div>
              <Row className="g-3">
                <Col md={8}>
                  <FormInput
                    id="smtpServer"
                    label="Servidor SMTP"
                    value={settings.smtp_servidor ?? ""}
                    maxLength={255}
                    onChange={(event) =>
                      update("smtp_servidor", event.target.value || null)
                    }
                  />
                </Col>
                <Col md={4}>
                  <FormInput
                    id="smtpPort"
                    label="Porta"
                    type="number"
                    min={1}
                    max={65535}
                    value={settings.smtp_porta ?? ""}
                    onChange={(event) =>
                      update(
                        "smtp_porta",
                        event.target.value ? Number(event.target.value) : null,
                      )
                    }
                  />
                </Col>
                <Col md={6}>
                  <FormInput
                    id="smtpUsername"
                    label="Usuário"
                    maxLength={255}
                    value={settings.smtp_usuario ?? ""}
                    autoComplete="off"
                    onChange={(event) =>
                      update("smtp_usuario", event.target.value || null)
                    }
                  />
                </Col>
                <Col md={6}>
                  <FormInput
                    id="smtpPassword"
                    label="Senha SMTP"
                    type="password"
                    value={smtpPassword}
                    helperText="Preencha apenas para definir uma nova senha."
                    autoComplete="new-password"
                    onChange={(event) => setSmtpPassword(event.target.value)}
                  />
                </Col>
                <Col md={6}>
                  <FormInput
                    id="senderName"
                    label="Nome do remetente"
                    value={settings.smtp_remetente_nome ?? ""}
                    maxLength={100}
                    onChange={(event) =>
                      update("smtp_remetente_nome", event.target.value || null)
                    }
                  />
                </Col>
                <Col md={6}>
                  <FormInput
                    id="senderEmail"
                    label="E-mail do remetente"
                    type="email"
                    value={settings.smtp_remetente_email ?? ""}
                    maxLength={255}
                    onChange={(event) =>
                      update("smtp_remetente_email", event.target.value || null)
                    }
                  />
                </Col>
              </Row>
            </section>
            <div className="global-settings-divider" aria-hidden="true" />
            <section aria-labelledby="global-settings-pix">
              <div className="global-settings-section-heading">
                <h2 id="global-settings-pix">Pix</h2>
              </div>
              <Row className="g-3">
                <Col md={6}>
                  <FormInput
                    id="intervaloFaturamentoPix"
                    label="Intervalo do faturamento (segundos)"
                    tooltip="Espera após cada ciclo de geração de mensalidades e envio de avisos."
                    type="number"
                    min={1}
                    max={2_147_483}
                    required
                    value={settings.intervalo_faturamento_pix_segundos ?? ""}
                    onChange={(event) =>
                      update(
                        "intervalo_faturamento_pix_segundos",
                        event.target.value === ""
                          ? null
                          : Number(event.target.value),
                      )
                    }
                  />
                </Col>
                <Col md={6}>
                  <FormInput
                    id="intervaloAtualizacaoPix"
                    label="Intervalo de atualização da tela (segundos)"
                    tooltip="Espera entre consultas ao backend enquanto há um Pix válido aguardando pagamento."
                    type="number"
                    min={1}
                    max={2_147_483}
                    required
                    value={settings.intervalo_atualizacao_pix_segundos ?? ""}
                    onChange={(event) =>
                      update(
                        "intervalo_atualizacao_pix_segundos",
                        event.target.value === ""
                          ? null
                          : Number(event.target.value),
                      )
                    }
                  />
                </Col>
              </Row>
            </section>
            <div className="global-settings-divider" aria-hidden="true" />
            <section aria-labelledby="global-settings-credito">
              <div className="global-settings-section-heading">
                <h2 id="global-settings-credito">Crédito</h2>
              </div>
              <Row className="g-3">
                <Col md={6}>
                  <FormInput
                    id="intervaloConciliacaoCredito"
                    label="Intervalo da conciliação da ativação (segundos)"
                    tooltip="Espera entre consultas do backend ao Mercado Pago. O limite é de 4 minutos."
                    type="number"
                    min={1}
                    max={240}
                    required
                    value={settings.intervalo_conciliacao_credito_segundos ?? ""}
                    onChange={(event) =>
                      update(
                        "intervalo_conciliacao_credito_segundos",
                        event.target.value === "" ? null : Number(event.target.value),
                      )
                    }
                  />
                </Col>
              </Row>
            </section>
          </Card.Body>
          <div className={`global-settings-actions ${styles.actions}`}>
            <Button
              type="submit"
              className="starter-button"
              disabled={isSaving}
            >
              {isSaving ? "Salvando..." : "Salvar configurações"}
            </Button>
          </div>
        </Form>
      </Card>
      <FeedbackState
        show={Boolean(formError)}
        variant="error"
        title="Não foi possível salvar"
        description={formError}
        onClose={() => setFormError("")}
      />
      <FeedbackState
        show={Boolean(success)}
        variant="success"
        title="Configurações salvas"
        description={success}
        onClose={() => setSuccess("")}
      />
    </div>
  );
}
