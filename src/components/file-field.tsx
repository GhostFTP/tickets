"use client";

import { useId, useState } from "react";
import { checkFiles, CONTENT_TYPES } from "@/modules/attachments/limits";

const accept = Object.keys(CONTENT_TYPES).map((extension) => `.${extension}`).join(",");

export function FileField() {
  const hintId = useId();
  const [problem, setProblem] = useState("");
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label className="flex min-w-0 flex-col gap-1.5">
        <span className="text-sm font-medium">Archivos</span>
        <input
          type="file"
          name="files"
          multiple
          accept={accept}
          aria-describedby={hintId}
          onChange={(event) => {
            const message = checkFiles([...(event.currentTarget.files ?? [])]) ?? "";
            // Impide enviar el formulario hasta corregir la selección.
            event.currentTarget.setCustomValidity(message);
            setProblem(message);
          }}
          className="w-full min-w-0 text-sm file:mr-3 file:min-h-11 file:rounded-md file:border file:border-solid file:border-line file:bg-surface file:px-4 file:font-medium"
        />
      </label>
      <p id={hintId} className={`text-sm ${problem ? "text-danger" : "text-muted"}`}>
        {problem || "Hasta 5 archivos de 10 MB: imágenes, PDF, Word, Excel, TXT o CSV."}
      </p>
    </div>
  );
}
