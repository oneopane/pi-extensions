import type { ServiceContext } from "../services";
import type { PamDoctorItem } from "./types";

const item = (id: string, severity: PamDoctorItem["severity"], title: string, detail: string, extra: Partial<PamDoctorItem> = {}): PamDoctorItem => ({ id, severity, title, detail, ...extra });

export async function uiDoctor(_ctx: ServiceContext): Promise<PamDoctorItem[]> {
  return [
    item("ui.renderers", "ok", "PAM UI renderers", "PAM status/object message renderers and toolbox renderers are registered by the extension UI layer."),
    item("ui.context", "info", "Live UI context", "Doctor runs from service context only; no live Pi UI capabilities are attached for interactive checks.")
  ];
}
