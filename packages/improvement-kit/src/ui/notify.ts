export type NotifyLevel = "info" | "success" | "warning" | "error";
export type PiNotifyLevel = "info" | "warning" | "error";

function safeObject(value: unknown): Record<string, any> {
  return value && typeof value === "object" ? value as Record<string, any> : {};
}

export function hasUi(ctx: unknown): boolean {
  const c = safeObject(ctx);
  return c.hasUI === true && !!c.ui;
}

export function notify(ctx: unknown, message: string, level: NotifyLevel = "info"): void {
  const ui = safeObject(safeObject(ctx).ui);
  const fn = ui.notify;
  const piLevel = toPiNotifyLevel(level);
  if (hasUi(ctx) && typeof fn === "function") fn.call(ui, message, piLevel);
  else if (piLevel === "error") console.error(message);
  else console.log(message);
}

export function toPiNotifyLevel(level: NotifyLevel): PiNotifyLevel {
  return level === "success" ? "info" : level;
}

export function sendUserMessage(pi: unknown, ctx: unknown, message: string): void {
  const fn = safeObject(pi).sendUserMessage;
  if (typeof fn !== "function") throw new Error("pi.sendUserMessage is not available");
  const isIdle = safeObject(ctx).isIdle;
  const idle = typeof isIdle === "function" ? isIdle.call(ctx) : true;
  if (idle) fn.call(pi, message);
  else fn.call(pi, message, { deliverAs: "followUp" });
}
