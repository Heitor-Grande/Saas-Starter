"use client";

import { useId, useState } from "react";
import { OverlayTrigger, Tooltip } from "react-bootstrap";
import styles from "./FormFieldLabel.module.css";

interface FormFieldLabelProps {
  id: string;
  label: string;
  required?: boolean;
  tooltip?: string;
  className?: string;
}

export function FormFieldLabel({ id, label, required, tooltip, className }: FormFieldLabelProps) {
  const tooltipId = useId();
  const [tooltipVisible, setTooltipVisible] = useState(false);

  return (
    <div className={styles.labelRow}>
      <label htmlFor={id} className={className ? `form-label ${className}` : "form-label"}>
        {label}{required && <b className={styles.required} aria-hidden="true"> *</b>}
      </label>
      {tooltip && (
        <OverlayTrigger
          placement="top"
          trigger={["hover", "focus"]}
          show={tooltipVisible}
          onToggle={setTooltipVisible}
          overlay={<Tooltip id={tooltipId}>{tooltip}</Tooltip>}
        >
          <button
            type="button"
            className={styles.info}
            aria-label={`Ajuda sobre ${label}`}
            aria-describedby={tooltipVisible ? tooltipId : undefined}
            onKeyDown={(event) => {
              if (event.key === "Escape" && tooltipVisible) {
                event.stopPropagation();
                setTooltipVisible(false);
              }
            }}
          >
            i
          </button>
        </OverlayTrigger>
      )}
    </div>
  );
}
