import { Form, type FormCheckProps as BootstrapCheckProps } from "react-bootstrap";
import { FormFieldLabel } from "./FormFieldLabel";

export interface FormCheckboxProps extends Omit<BootstrapCheckProps, "id" | "label"> {
  id: string;
  label: string;
  description?: string;
  tooltip?: string;
}

export function FormCheckbox({
  id,
  label,
  description,
  tooltip,
  type = "checkbox",
  className = "",
  ...checkProps
}: FormCheckboxProps) {
  return (
    <div className={`ui-checkbox-field ${className}`.trim()}>
      <div>
        <FormFieldLabel
          id={id}
          label={label}
          required={checkProps.required}
          tooltip={tooltip}
          className="mb-0"
        />
        {description ? <span>{description}</span> : null}
      </div>
      <Form.Check id={id} type={type} aria-label={label} {...checkProps} />
    </div>
  );
}
