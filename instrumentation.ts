export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    console.info("[startup] database bootstrap register begin");
    try {
      const { ensureSchema } = await import("./lib/db");
      await ensureSchema();
      console.info("[startup] database bootstrap register complete");
    } catch (error) {
      console.error("[startup] database bootstrap register failed", error);
    }
  }
}
