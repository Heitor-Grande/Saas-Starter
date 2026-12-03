import { Form, type FormControlProps } from "react-bootstrap";
import { FormFieldLabel } from "./FormFieldLabel";

export interface FormInputProps extends Omit<FormControlProps, "id"> {
  id: string;
  label: string;
  helperText?: string;
  tooltip?: string;
  error?: string;
  rows?: number;
}

export function FormInput({ id, label, helperText, tooltip, error, ...controlProps }: FormInputProps) {
  const inputProps = Object.prototype.hasOwnProperty.call(controlProps, "value")
    ? { ...controlProps, value: controlProps.value ?? "" }
    : controlProps;

  return (
    <Form.Group controlId={id}>
      <FormFieldLabel id={id} label={label} required={controlProps.required} tooltip={tooltip} />
      <Form.Control {...inputProps} isInvalid={Boolean(error)} />
      {helperText && !error ? <Form.Text>{helperText}</Form.Text> : null}
      {error ? <Form.Control.Feedback type="invalid">{error}</Form.Control.Feedback> : null}
    </Form.Group>
  );
}
