/** Salva un file JSON sul dispositivo. */
export function downloadJson(filename: string, data: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  // Non subito: Safari su iPhone comincia a leggerlo dopo il tocco.
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
