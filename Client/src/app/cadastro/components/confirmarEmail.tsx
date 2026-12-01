"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Alert, Button, Form, Modal } from "react-bootstrap";
import { FormInput } from "@/components/ui/FormInput";
import styles from "./confirmarEmail.module.css";

interface ConfirmarEmailProps {
  show: boolean;
  email: string;
  isSubmitting: boolean;
  error?: string;
  onHide: () => void;
  onConfirm: (codigo: string) => void;
  onResend: () => void;
}

export function ConfirmarEmail({
  show,
  email,
  isSubmitting,
  error,
  onHide,
  onConfirm,
  onResend
}: ConfirmarEmailProps) {
  const [codigo, setCodigo] = useState("");

  useEffect(() => {
    if (!show) setCodigo("");
  }, [show]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (codigo.length === 6 && !isSubmitting) onConfirm(codigo);
  }

  return (
    <Modal
      show={show}
      onHide={onHide}
      centered
      backdrop={isSubmitting ? "static" : true}
      keyboard={!isSubmitting}
      aria-labelledby="confirmar-email-title"
      dialogClassName={styles.dialogo}
      contentClassName={styles.superficie}
    >
      <Form onSubmit={submit}>
        <Modal.Header closeButton={!isSubmitting} closeLabel="Fechar" className={styles.cabecalho}>
          <Modal.Title id="confirmar-email-title">Confirmar e-mail</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <p className={styles.instrucao}>
            Enviamos um código de 6 dígitos para <strong>{email}</strong>. Digite-o abaixo
            para concluir a criação da conta.
          </p>
          {error ? <Alert variant="danger">{error}</Alert> : null}
          <div className={styles.codigo}>
            <FormInput
              id="signupEmailCode"
              label="Código de confirmação"
              placeholder="000000"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={codigo}
              onChange={(event) => setCodigo(event.target.value.replace(/\D/g, ""))}
              required
              disabled={isSubmitting}
            />
          </div>
        </Modal.Body>
        <Modal.Footer className={styles.acoes}>
          <Button
            className="starter-button-form"
            type="submit"
            disabled={isSubmitting || codigo.length !== 6}
          >
            {isSubmitting ? "Confirmando…" : "Confirmar e criar conta"}
          </Button>
          <Button className={styles.reenviar} variant="link" type="button" onClick={onResend} disabled={isSubmitting}>
            Reenviar código
          </Button>
        </Modal.Footer>
      </Form>
    </Modal>
  );
}
